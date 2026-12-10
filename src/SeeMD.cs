// SeeMD - a small, fast Markdown reader for Windows.
// Native shell: one process, many borderless windows, each hosting a WebView2 that renders the document.
// Build with build.ps1 (uses the C# compiler that ships with the .NET Framework 4.x).

using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace SeeMD
{
    static class Program
    {
        static Mutex mutex;

        [STAThread]
        static void Main(string[] args)
        {
            if (args.Length > 0 && (args[0] == "--register" || args[0] == "--unregister")) { Associate(args[0] == "--register"); return; }
            bool primary, background;
            var files = HandOver(args, out primary, out background);
            if (files == null) return; // the running instance took it
            RunApp(files, primary, background);
        }

        // Kept free of window/browser types: when SeeMD is already running this is all a launch has to load and run.
        [MethodImpl(MethodImplOptions.NoInlining)]
        static List<string> HandOver(string[] args, out bool primary, out bool background)
        {
            var files = new List<string>();
            background = false;
            foreach (var a in args)
            {
                if (a.StartsWith("--snapshot-dir=")) { Environment.SetEnvironmentVariable("SEEMD_SNAPSHOT_DIR", a.Substring(15)); continue; }
                if (a == "--background") { background = true; continue; }
                if (a.StartsWith("--")) continue;
                try { files.Add(Path.GetFullPath(a)); } catch { }
            }
            mutex = new Mutex(true, @"Local\" + Ipc.Name, out primary);
            if (!primary && Ipc.Send(files, background)) return null;
            return files;
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Associate(bool on) { if (on) Assoc.Register(); else Assoc.Unregister(); }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void RunApp(List<string> files, bool primary, bool background)
        {
            try { Native.SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            // A reader must not disappear because of one unexpected error: note it and carry on.
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (s, e) => App.Log("unhandled: " + e.Exception);
            if (!App.Start(files, primary, background)) return;
            Application.Run(App.Context);
            GC.KeepAlive(mutex);
        }
    }

    // Where settings live when it is not the per-user profile (%LOCALAPPDATA%SeeMD).
    static class DataPath
    {
        static bool done;
        static string custom;

        // SEEMD_DATA (tests), else a writable "data" folder next to the program: that is what makes a copy portable
        // (the portable package ships with the folder; remove it and the copy uses the per-user profile). null = per-user profile.
        public static string Custom()
        {
            if (done) return custom;
            done = true;
            var d = Environment.GetEnvironmentVariable("SEEMD_DATA");
            if (!string.IsNullOrEmpty(d)) return custom = d;
            try
            {
                var p = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
                if (!Directory.Exists(p)) return null;
                // a copy unpacked where the user cannot write (Program Files, a read-only share) falls back to the profile
                var probe = Path.Combine(p, "write-" + Process.GetCurrentProcess().Id + ".tmp");
                File.WriteAllBytes(probe, new byte[0]);
                File.Delete(probe);
                return custom = p;
            }
            catch { return null; }
        }
    }

    // Single instance: later launches hand their files to the running process through a named pipe.
    static class Ipc
    {
        public static readonly string Name = "SeeMD-" + Environment.UserName + "-" + Process.GetCurrentProcess().SessionId + Profile();

        // A test profile (SEEMD_DATA) or a portable copy is a separate application: it never talks to the user's running SeeMD.
        static string Profile()
        {
            var d = DataPath.Custom();
            return string.IsNullOrEmpty(d) ? "" : "-" + (d.ToLowerInvariant().GetHashCode() & 0xFFFFFF).ToString("x");
        }

        public static bool Send(List<string> files, bool background)
        {
            try
            {
                Native.AllowSetForegroundWindow(-1);
                using (var c = new NamedPipeClientStream(".", Name, PipeDirection.Out))
                {
                    c.Connect(4000);
                    long started = DateTime.UtcNow.Ticks;
                    try { started = Process.GetCurrentProcess().StartTime.ToUniversalTime().Ticks; } catch { }
                    var data = Encoding.UTF8.GetBytes("@t=" + started + "\n" + (background ? "@bg\n" : "") + string.Join("\n", files) + "\n");
                    c.Write(data, 0, data.Length);
                    c.Flush();
                }
                return true;
            }
            catch { return false; }
        }

        public static void Serve(Action<List<string>> onFiles)
        {
            var t = new Thread(() =>
            {
                while (true)
                {
                    try
                    {
                        using (var s = new NamedPipeServerStream(Name, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.None))
                        {
                            s.WaitForConnection();
                            string all;
                            using (var r = new StreamReader(s, Encoding.UTF8)) all = r.ReadToEnd();
                            onFiles(all.Split('\n').Select(x => x.Trim('\r', ' ')).Where(x => x.Length > 0).ToList());
                        }
                    }
                    catch { Thread.Sleep(150); }
                }
            });
            t.IsBackground = true;
            t.Start();
        }
    }

    static class App
    {
        public static readonly List<MainWindow> Windows = new List<MainWindow>();
        public static MainWindow LastActive;
        public static readonly ApplicationContext Context = new ApplicationContext();
        public static Task<CoreWebView2Environment> Env;
        public static string WebDir, DataDir;
        public static Icon AppIcon;
        public static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        public static readonly string Version = VersionText(); // from the VERSION file, through the build
        static string VersionText() { var v = typeof(App).Assembly.GetName().Version; return v.Major + "." + v.Minor + "." + v.Build; }
        static Control invoker;

        // Instant opening: SeeMD stays in the background after its last window closes, with one window already
        // created and its page loaded ("spare"). Opening a file then only has to show that window and hand it the text.
        public static MainWindow Spare;
        public static bool Quitting;
        static DateTime quitAsked;
        public static long ClickTicks;
        static bool serving;
        static System.Windows.Forms.Timer spareTimer, trimTimer;
        static NotifyIcon tray;

        public static void Log(string line)
        {
            if (TraceFile == null) return;
            try { File.AppendAllText(TraceFile, line + "\n"); } catch { }
        }

        public static void EnsureSpare()
        {
            if (!Prefs.Resident || !serving || Quitting || (Spare != null && !Spare.IsDisposed)) return;
            try
            {
                Spare = new MainWindow(new Rectangle(0, 0, 900, 700), true);
                var h = Spare.Handle; // creates the window (hidden) and starts loading its page
            }
            catch { Spare = null; }
        }

        static void ShowTray(bool on)
        {
            if (on && tray == null)
            {
                tray = new NotifyIcon { Icon = AppIcon ?? SystemIcons.Application, Text = L.T("SeeMD è pronto: i file si aprono all’istante") };
                var m = new ContextMenuStrip();
                m.Items.Add(L.T("Apri file…"), null, (s, e) => { var w = NewWindow(null, null, false); w.BringUp(); w.BeginInvoke(new Action(() => w.AskOpen())); });
                m.Items.Add(L.T("Nuova finestra"), null, (s, e) => NewWindow(null, null, false).BringUp());
                m.Items.Add(new ToolStripSeparator());
                m.Items.Add(L.T("Esci da SeeMD"), null, (s, e) => Quit());
                tray.ContextMenuStrip = m;
                tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) NewWindow(null, null, false).BringUp(); };
            }
            if (tray != null) tray.Visible = on;
        }

        public static void Quit()
        {
            Quitting = true;
            foreach (var w in Windows.ToList()) w.Close(); // each one saves or asks first
            if (Windows.Count > 0) { Quitting = false; quitAsked = DateTime.UtcNow; return; } // a window is asking about unsaved changes first
            if (tray != null) { tray.Visible = false; tray.Dispose(); tray = null; }
            if (Spare != null && !Spare.IsDisposed) { var sp = Spare; Spare = null; sp.Close(); }
            Context.ExitThread();
        }

        public static object State() { return new { t = "app", resident = Prefs.Resident, autostart = Prefs.Autostart, windows = Windows.Count, version = Version }; }

        public static void SetOption(string key, bool on)
        {
            if (key == "resident")
            {
                Prefs.Resident = on;
                Prefs.Save();
                if (on) EnsureSpare();
                else
                {
                    if (Spare != null && !Spare.IsDisposed) { var sp = Spare; Spare = null; sp.Close(); }
                    if (Prefs.Autostart) Prefs.Autostart = false; // starting with Windows only makes sense while staying ready
                }
            }
            else if (key == "autostart")
            {
                Prefs.Autostart = on;
                if (on && !Prefs.Resident) { Prefs.Resident = true; Prefs.Save(); EnsureSpare(); }
            }
            foreach (var w in Windows) w.Post(State());
        }

        // Start-up timeline, written only when SEEMD_TRACE names a file. Times are since process creation.
        static readonly string TraceFile = Environment.GetEnvironmentVariable("SEEMD_TRACE");
        static readonly HashSet<string> traced = new HashSet<string>();
        public static void Trace(string what)
        {
            if (TraceFile == null || !traced.Add(what)) return;
            try { File.AppendAllText(TraceFile, string.Format("{0,6:0} ms  {1}\n", (DateTime.Now - Process.GetCurrentProcess().StartTime).TotalMilliseconds, what)); } catch { }
        }

        static Task<CoreWebView2Environment> CreateEnv()
        {
            var opts = new CoreWebView2EnvironmentOptions("--disable-features=msSmartScreenProtection,msEdgeTranslate,msWebOOUI,msPdfOOUI --disable-background-networking");
            return CoreWebView2Environment.CreateAsync(null, Path.Combine(DataDir, "WebView2"), opts);
        }

        // The browser engine itself went away (it crashed, or the graphics driver was reset): start it again and give
        // every window its documents back. At most three times a minute, so a broken engine cannot loop for ever.
        static bool restarting;
        static readonly List<DateTime> restarts = new List<DateTime>();
        public static void RestartBrowser()
        {
            if (restarting || Quitting) return;
            restarts.RemoveAll(t => (DateTime.UtcNow - t).TotalSeconds > 60);
            if (restarts.Count >= 3) return;
            restarts.Add(DateTime.UtcNow);
            restarting = true;
            invoker.BeginInvoke(new Action(() =>
            {
                try
                {
                    Log("browser engine restarted");
                    Env = CreateEnv();
                    if (Spare != null && !Spare.IsDisposed) { var sp = Spare; Spare = null; try { sp.Close(); } catch { } }
                    foreach (var w in Windows.ToList()) w.Reinit();
                    EnsureSpare();
                }
                finally { restarting = false; }
            }));
        }

        public static void SetLang(string pref)
        {
            Prefs.Lang = pref ?? "";
            Prefs.Save();
            L.Load();
            foreach (var w in Windows) w.ApplyLang();
            if (Spare != null && !Spare.IsDisposed) Spare.ApplyLang();
            if (tray != null) { bool on = tray.Visible; tray.Visible = false; tray.Dispose(); tray = null; ShowTray(on); }
        }

        public static bool Start(List<string> files, bool serve, bool background)
        {
            serving = serve;
            WebDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
            // SEEMD_DATA points tests at a throw-away profile, so they never touch the user's settings; a portable copy keeps its own.
            var custom = DataPath.Custom();
            DataDir = !string.IsNullOrEmpty(custom) ? custom : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SeeMD");
            Directory.CreateDirectory(DataDir);
            invoker = new Control();
            invoker.CreateControl();

            // The browser engine is the slowest thing to start: it goes first, everything else happens while it loads.
            // Measured: extra browser switches (in-process GPU, fewer services) do not make the first paint earlier, some make it later.
            Env = CreateEnv();
            Trace("browser start requested");

            Prefs.Load();
            L.Load();
            try { AppIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            if (serve) Ipc.Serve(list => invoker.BeginInvoke(new Action(() => Incoming(list))));

            spareTimer = new System.Windows.Forms.Timer { Interval = 1200 };
            spareTimer.Tick += (s, e) => { spareTimer.Stop(); EnsureSpare(); };
            trimTimer = new System.Windows.Forms.Timer { Interval = 4000 };
            trimTimer.Tick += (s, e) => { trimTimer.Stop(); if (Windows.Count == 0) { try { Native.EmptyWorkingSet(Process.GetCurrentProcess().Handle); } catch { } } };

            if (background && files.Count == 0)
            {
                // Started with Windows: no window, just get ready.
                if (!Prefs.Resident || !serve) return false;
                EnsureSpare();
                ShowTray(true);
                trimTimer.Start();
                return true;
            }
            var w = NewWindow(null, null, true);
            for (int i = 0; i < files.Count; i++) w.OpenFile(files[i], i == 0 ? "replace" : "split", null, null, null);
            return true;
        }

        static MainWindow Target()
        {
            if (LastActive != null && !LastActive.IsDisposed && Windows.Contains(LastActive)) return LastActive;
            return Windows.Count > 0 ? Windows[Windows.Count - 1] : null;
        }

        static void Incoming(List<string> lines)
        {
            var files = new List<string>();
            bool bg = false;
            long t = 0;
            foreach (var l in lines)
            {
                if (l == "@bg") bg = true;
                else if (l.StartsWith("@t=")) long.TryParse(l.Substring(3), out t);
                else files.Add(l);
            }
            if (bg && files.Count == 0) return;
            ClickTicks = t;
            var target = Target();
            if (files.Count == 0)
            {
                if (target != null) target.BringUp(); else NewWindow(null, null, false);
                return;
            }
            foreach (var f in files)
            {
                var owner = Windows.FirstOrDefault(x => x.Holds(f));
                if (owner != null) { owner.Post(new { t = "focusDoc", path = f }); owner.BringUp(); continue; }
                target = Target();
                if (target == null) { NewWindow(f, null, false); continue; }
                if (!target.HasDocs) { target.OpenFile(f, "replace", null, null, null); target.BringUp(); continue; }
                target.Post(new { t = "ask", path = f, name = Path.GetFileName(f) });
                target.BringUp();
            }
        }

        public static MainWindow NewWindow(string path, MainWindow near, bool first)
        {
            var bounds = NextBounds(near, first);
            MainWindow w;
            if (Spare != null && !Spare.IsDisposed) { w = Spare; Spare = null; w.Adopt(bounds); } // already loaded: just show it
            else w = new MainWindow(bounds, false);
            bool wasSpare = w.PageReady;
            Windows.Add(w);
            foreach (var x in Windows) x.Post(State()); // how many windows there are decides what the menu offers
            if (path != null) w.OpenFile(path, "replace", null, null, null);
            w.MaximizeOnShow = Windows.Count == 1 && Prefs.Max;
            if (wasSpare) w.ShowNow(); else w.ShowWhenReady();
            ShowTray(false);
            if (spareTimer != null) { spareTimer.Stop(); spareTimer.Start(); } // prepare the next one once things are quiet
            return w;
        }

        static Rectangle NextBounds(MainWindow near, bool first)
        {
            var anchor = near ?? Target();
            if (anchor != null && !anchor.IsDisposed)
            {
                var b = anchor.NormalBounds;
                b.Offset(36, 36);
                var wa = Screen.FromRectangle(b).WorkingArea;
                if (b.Right > wa.Right || b.Bottom > wa.Bottom) b.Location = new Point(wa.Left + 48, wa.Top + 48);
                return b;
            }
            if (Prefs.Bounds != Rectangle.Empty && Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(Prefs.Bounds))) return Prefs.Bounds;
            var area = Screen.PrimaryScreen.WorkingArea;
            int h = (int)(area.Height * 0.86), w = Math.Min((int)(area.Width * 0.9), (int)(h * 0.92));
            return new Rectangle(area.Left + (area.Width - w) / 2, area.Top + (area.Height - h) / 2, w, h);
        }

        public static void MergeInto(MainWindow target)
        {
            foreach (var w in Windows.ToList())
            {
                if (w == target) continue;
                foreach (var p in w.Paths.ToList()) target.OpenFile(p, "split", null, null, null);
                w.Close();
            }
        }

        public static void Closed(MainWindow w)
        {
            if (w.IsSpare) return;
            Windows.Remove(w);
            foreach (var x in Windows) x.Post(State());
            if (LastActive == w) LastActive = null;
            if (Windows.Count > 0 || Quitting) return;
            // "Quit" was chosen and the last window has now finished saving: quit, do not stay in the tray.
            if ((DateTime.UtcNow - quitAsked).TotalMinutes < 2) { Quit(); return; }
            if (Prefs.Resident && serving) { EnsureSpare(); ShowTray(true); trimTimer.Stop(); trimTimer.Start(); }
            else Quit();
        }
    }

    // Languages. The interface is written in Italian in the source; web\i18n\<code>.json maps each Italian text to another language.
    static class L
    {
        public static readonly string[] Codes = { "it", "en", "es", "fr", "de", "pt", "nl", "pl", "tr", "ru", "ar", "hi", "zh-Hans", "zh-Hant", "ja", "ko" };
        public static string Code = "it";
        public static Dictionary<string, string> Dict;

        public static void Load()
        {
            Code = Resolve(Prefs.Lang);
            Dict = null;
            if (Code == "it") return;
            try
            {
                var file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web", "i18n", Code + ".json");
                Dict = App.Json.Deserialize<Dictionary<string, string>>(File.ReadAllText(file, Encoding.UTF8));
            }
            catch { Dict = null; Code = "it"; }
        }

        // The language chosen in the menu, otherwise the one Windows is shown in; English when that one is not available.
        static string Resolve(string pref)
        {
            foreach (var c in Codes) if (string.Equals(c, pref, StringComparison.OrdinalIgnoreCase)) return c;
            try
            {
                var forced = Environment.GetEnvironmentVariable("SEEMD_UI_CULTURE"); // tests only
                var ui = string.IsNullOrEmpty(forced) ? System.Globalization.CultureInfo.CurrentUICulture : new System.Globalization.CultureInfo(forced);
                for (var c = ui; c != null && c.Name.Length > 0; c = c.Parent)
                {
                    foreach (var x in Codes) if (string.Equals(x, c.Name, StringComparison.OrdinalIgnoreCase)) return x;
                    if (c.Name == "zh") return "zh-Hans";
                }
            }
            catch { }
            return "en";
        }

        public static string T(string s) { string r; return Dict != null && Dict.TryGetValue(s, out r) && !string.IsNullOrEmpty(r) ? r : s; }
        public static string T(string s, params object[] a) { try { return string.Format(T(s), a); } catch { return string.Format(s, a); } }
        public static object Message() { return new { t = "lang", code = Code, pref = Prefs.Lang, dict = Dict }; }
        public static string PageScript() { return "window.__seemdLang=" + App.Json.Serialize(Message()) + ";"; }
    }

    static class Prefs
    {
        public static string Lang = ""; // "" = the language of Windows
        public static Rectangle Bounds = Rectangle.Empty;
        public static bool Max;
        public static bool Dark = SystemDark();
        public static Color Bg = Color.Empty;
        public static bool Resident = false; // opt-in: nothing runs in the background unless the user asks for it

        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        public static bool Autostart
        {
            get
            {
                try { using (var k = Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue("SeeMD") != null; }
                catch { return false; }
            }
            set
            {
                try
                {
                    using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
                    {
                        if (value) k.SetValue("SeeMD", "\"" + Application.ExecutablePath + "\" --background");
                        else k.DeleteValue("SeeMD", false);
                    }
                }
                catch { }
            }
        }

        static string FilePath { get { return Path.Combine(App.DataDir, "window.ini"); } }

        public static Color Background
        {
            get { return !Bg.IsEmpty ? Bg : (Dark ? Color.FromArgb(22, 22, 23) : Color.FromArgb(251, 251, 253)); }
        }

        public static void Load()
        {
            try
            {
                if (!File.Exists(FilePath)) return;
                foreach (var line in File.ReadAllLines(FilePath))
                {
                    int i = line.IndexOf('=');
                    if (i < 0) continue;
                    string k = line.Substring(0, i), v = line.Substring(i + 1).Trim();
                    if (k == "bounds")
                    {
                        var p = v.Split(',').Select(int.Parse).ToArray();
                        if (p.Length == 4 && p[2] > 200 && p[3] > 150) Bounds = new Rectangle(p[0], p[1], p[2], p[3]);
                    }
                    else if (k == "max") Max = v == "1";
                    else if (k == "dark") Dark = v == "1";
                    else if (k == "bg" && v.Length == 7) Bg = ColorTranslator.FromHtml(v);
                    else if (k == "resident") Resident = v == "1";
                    else if (k == "lang") Lang = v;
                }
            }
            catch { }
        }

        public static void Save()
        {
            try
            {
                File.WriteAllText(FilePath, string.Format("bounds={0},{1},{2},{3}\nmax={4}\ndark={5}\nbg={6}\nresident={7}\nlang={8}\n",
                    Bounds.X, Bounds.Y, Bounds.Width, Bounds.Height, Max ? 1 : 0, Dark ? 1 : 0,
                    Bg.IsEmpty ? "" : string.Format("#{0:X2}{1:X2}{2:X2}", Bg.R, Bg.G, Bg.B), Resident ? 1 : 0, Lang));
            }
            catch { }
        }

        static bool SystemDark()
        {
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    var v = k == null ? null : k.GetValue("AppsUseLightTheme");
                    return v is int && (int)v == 0;
                }
            }
            catch { return false; }
        }
    }

    // Local files are served to the page under https://doc.seemd/<encoded absolute path>.
    static class DocUrl
    {
        public const string Root = "https://doc.seemd/";

        public static string Dir(string file) { return To(Path.GetDirectoryName(file) ?? file) + "/"; }

        public static string To(string path)
        {
            var p = path.Replace('\\', '/');
            var prefix = "";
            if (p.StartsWith("//")) { prefix = "~unc/"; p = p.Substring(2); }
            return Root + prefix + string.Join("/", p.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries).Select(Uri.EscapeDataString));
        }

        public static string From(string url)
        {
            if (url == null || !url.StartsWith(Root, StringComparison.OrdinalIgnoreCase)) return null;
            var rest = url.Substring(Root.Length);
            int cut = rest.IndexOfAny(new[] { '?', '#' });
            if (cut >= 0) rest = rest.Substring(0, cut);
            var segs = rest.Split(new[] { '/' }, StringSplitOptions.RemoveEmptyEntries).Select(Uri.UnescapeDataString).ToList();
            if (segs.Count == 0 || segs.Any(s => s == ".." || s.IndexOfAny(new[] { '/', '\\' }) >= 0)) return null;
            string path = segs[0] == "~unc" ? @"\\" + string.Join(@"\", segs.Skip(1)) : string.Join(@"\", segs);
            if (path.Length == 2 && path[1] == ':') path += @"\";
            return path;
        }

        public static string Hash(string url)
        {
            int i = url.IndexOf('#');
            return i >= 0 ? url.Substring(i) : null;
        }
    }

    sealed class MainWindow : Form
    {
        CoreWebView2Controller ctl;
        CoreWebView2 wv;
        bool ready, fullscreen, dark, pageDirty, forceClose;
        Rectangle fsRestore;
        FormWindowState fsPrevState;
        string lastState;
        readonly List<string> pending = new List<string>();
        public List<string> Paths = new List<string>();
        readonly Dictionary<string, FileSystemWatcher> watchers = new Dictionary<string, FileSystemWatcher>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, int> dirty = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        readonly System.Windows.Forms.Timer debounce = new System.Windows.Forms.Timer { Interval = 160 };

        static readonly string[] MdExt = { ".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".mdwn", ".mdtxt", ".mdtext", ".rmd" };
        // A link in a document opens another program only for these plain document and media types; anything else is shown in Explorer.
        static readonly HashSet<string> SafeOpen = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            ".pdf", ".txt", ".log", ".csv", ".tsv", ".json", ".xml", ".yaml", ".yml", ".toml", ".ini", ".tex", ".bib", ".rtf", ".epub",
            ".png", ".jpg", ".jpeg", ".jfif", ".gif", ".webp", ".avif", ".svg", ".bmp", ".ico", ".tif", ".tiff", ".heic",
            ".mp3", ".wav", ".ogg", ".flac", ".m4a", ".mp4", ".m4v", ".mov", ".mkv", ".webm", ".avi",
            ".docx", ".xlsx", ".pptx", ".doc", ".xls", ".ppt", ".odt", ".ods", ".odp", ".html", ".htm", ".zip", ".7z" };
        // Network servers this window was asked to open a document from. A document elsewhere cannot make the app contact a server
        // (an image or link pointing to \\server\share would send the Windows sign-in to it).
        readonly HashSet<string> netHosts = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        static string NetHost(string path)
        {
            if (path == null || !(path.StartsWith(@"\\") || path.StartsWith("//"))) return null;
            var rest = path.Substring(2);
            int i = rest.IndexOfAny(new[] { '\\', '/' });
            return i < 0 ? rest : rest.Substring(0, i);
        }
        bool NetOk(string path) { var h = NetHost(path); return h == null || netHosts.Contains(h); }

        public bool IsSpare;
        public bool MaximizeOnShow;
        public bool PageReady { get { return ready; } }
        bool wantFront;
        System.Windows.Forms.Timer showTimer;

        // No empty window, ever: it stays hidden while the page loads and appears with the text already in place.
        public void ShowWhenReady()
        {
            if (Visible) return;
            var h = Handle; // creates the window and starts the page
            showTimer = new System.Windows.Forms.Timer { Interval = 1600 }; // safety net: never stay invisible
            showTimer.Tick += (s, e) => ShowNow();
            showTimer.Start();
        }

        public void ShowNow()
        {
            if (showTimer != null) { showTimer.Stop(); showTimer.Dispose(); showTimer = null; }
            if (Visible || IsDisposed || IsSpare) return;
            if (MaximizeOnShow) WindowState = FormWindowState.Maximized;
            Show();
            App.Trace("window shown");
            if (wantFront) { wantFront = false; BringUp(); }
            // Windows hands the keyboard to the (empty) form while it appears; give it to the page once that has settled.
            int tries = 0;
            var ft = new System.Windows.Forms.Timer { Interval = 70 };
            ft.Tick += (s, e) =>
            {
                if (++tries >= 4 || IsDisposed) { ft.Stop(); ft.Dispose(); }
                if (!IsDisposed && Form.ActiveForm == this) FocusPage();
            };
            ft.Start();
        }
        double minCssW = 340, minCssH = 250;

        public MainWindow(Rectangle bounds, bool spare)
        {
            IsSpare = spare;
            Text = "SeeMD";
            if (App.AppIcon != null) Icon = App.AppIcon;
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.Sizable;
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(380, 260);
            Bounds = bounds;
            dark = Prefs.Dark;
            BackColor = Prefs.Background;
            debounce.Tick += (s, e) => FlushReloads();
        }

        // A spare window becomes a real one: place it, colour it for the current theme, wake its page.
        public void Adopt(Rectangle bounds)
        {
            IsSpare = false;
            dark = Prefs.Dark;
            BackColor = Prefs.Background;
            Bounds = bounds;
            ApplyDwm();
            if (ctl != null)
            {
                try
                {
                    wv.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
                    ctl.DefaultBackgroundColor = BackColor;
                    ctl.Bounds = new Rectangle(Point.Empty, ClientSize);
                    ctl.IsVisible = true;
                }
                catch { }
            }
        }

        protected override void OnVisibleChanged(EventArgs e)
        {
            base.OnVisibleChanged(e);
            if (!Visible || ctl == null) return;
            try { ctl.IsVisible = true; ctl.Bounds = new Rectangle(Point.Empty, ClientSize); } catch { }
        }

        public void AskOpen() { OpenDialog("replace"); }

        public bool HasDocs { get { return Paths.Count > 0; } }
        public bool Holds(string p) { return Paths.Any(x => string.Equals(x, p, StringComparison.OrdinalIgnoreCase)); }
        public Rectangle NormalBounds { get { return fullscreen ? fsRestore : (WindowState == FormWindowState.Normal ? Bounds : RestoreBounds); } }

        // ---------- native frame ----------

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyDwm();
            ApplyMinSize();
            Native.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0027); // NOSIZE|NOMOVE|NOZORDER|FRAMECHANGED
            InitWebView();
        }

        // The smallest window is defined in layout pixels, so it is the same usable size at every display scale.
        void ApplyMinSize()
        {
            int dpi = 96;
            try { dpi = (int)Native.GetDpiForWindow(Handle); } catch { }
            if (dpi < 96) dpi = 96;
            // What the layout needs (one readable column per side-by-side document), but never more than the screen offers.
            var wa = Screen.FromHandle(Handle).WorkingArea;
            MinimumSize = new Size(Math.Min(wa.Width, (int)(minCssW * dpi / 96)), Math.Min(wa.Height, (int)(minCssH * dpi / 96)));
        }

        void ApplyDwm()
        {
            if (!IsHandleCreated) return;
            int v = dark ? 1 : 0;
            if (Native.DwmSetWindowAttribute(Handle, 20, ref v, 4) != 0) Native.DwmSetWindowAttribute(Handle, 19, ref v, 4); // dark frame; 19 is the same attribute on Windows 10 before 2004
            int corner = fullscreen ? 1 : 2;
            Native.DwmSetWindowAttribute(Handle, 33, ref corner, 4);       // rounded corners
            int border = fullscreen ? unchecked((int)0xFFFFFFFE) : (dark ? 0x003C3A3A : 0x00D7D2D2);
            Native.DwmSetWindowAttribute(Handle, 34, ref border, 4);       // hairline border colour
        }

        protected override void WndProc(ref Message m)
        {
            const int WM_NCCALCSIZE = 0x0083, WM_NCACTIVATE = 0x0086, WM_DPICHANGED = 0x02E0;
            if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                // The whole window is client area. When maximized, clamp to the monitor work area.
                if (WindowState == FormWindowState.Maximized && !fullscreen)
                {
                    var mi = new Native.MONITORINFO();
                    mi.cbSize = Marshal.SizeOf(typeof(Native.MONITORINFO));
                    if (Native.GetMonitorInfo(Native.MonitorFromWindow(Handle, 2), ref mi))
                        Marshal.StructureToPtr(mi.rcWork, m.LParam, false);
                }
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == WM_NCACTIVATE)
            {
                m.LParam = new IntPtr(-1); // keep DWM from repainting a caption we do not have
                base.WndProc(ref m);
                return;
            }
            // The window still has the caption style (it gives snapping, the system menu and the taskbar animations), but no
            // caption is shown. Windows nevertheless repaints the classic title bar - icon first, in the top-left corner - when
            // the title or the icon changes, and on two undocumented theme messages: a fragment of it flashes over the page.
            const int WM_SETTEXT = 0x000C, WM_SETICON = 0x0080, WM_NCUAHDRAWCAPTION = 0x00AE, WM_NCUAHDRAWFRAME = 0x00AF, WS_VISIBLE = 0x10000000;
            if (m.Msg == WM_NCUAHDRAWCAPTION || m.Msg == WM_NCUAHDRAWFRAME) { m.Result = IntPtr.Zero; return; }
            if (m.Msg == WM_SETTEXT || m.Msg == WM_SETICON)
            {
                // the default handler paints only a visible window: hide the style bit (not the window) while it runs
                long style = Native.GetWindowLongPtr(Handle, -16).ToInt64();
                if ((style & WS_VISIBLE) != 0)
                {
                    Native.SetWindowLongPtr(Handle, -16, new IntPtr(style & ~(long)WS_VISIBLE));
                    try { base.WndProc(ref m); }
                    finally { Native.SetWindowLongPtr(Handle, -16, new IntPtr(style)); }
                    return;
                }
            }
            if (m.Msg == WM_DPICHANGED)
            {
                var r = (Native.RECT)Marshal.PtrToStructure(m.LParam, typeof(Native.RECT));
                Native.SetWindowPos(Handle, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, 0x0014);
                ApplyMinSize();
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        // ---------- WebView2 ----------

        async void InitWebView()
        {
            try
            {
                var env = await App.Env;
                if (IsDisposed) return;
                var c = await env.CreateCoreWebView2ControllerAsync(Handle);
                if (IsDisposed) { c.Close(); return; }
                ctl = c;
                App.Trace("webview created");
                ctl.DefaultBackgroundColor = BackColor;
                ctl.Bounds = new Rectangle(Point.Empty, ClientSize);
                wv = ctl.CoreWebView2;
                if (IsSpare) { ctl.IsVisible = false; try { wv.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low; } catch { } }

                var s = wv.Settings;
                s.AreDevToolsEnabled = Environment.GetEnvironmentVariable("SEEMD_DEVTOOLS") == "1";
                s.AreBrowserAcceleratorKeysEnabled = false;
                s.IsZoomControlEnabled = false;
                s.IsStatusBarEnabled = false;
                s.IsSwipeNavigationEnabled = false;
                s.IsGeneralAutofillEnabled = false;
                s.IsPasswordAutosaveEnabled = false;
                s.IsBuiltInErrorPageEnabled = false;
                s.AreHostObjectsAllowed = false;
                s.IsWebMessageEnabled = true;
                s.IsPinchZoomEnabled = true; // needed for the touchpad pinch to reach the page, which turns it into document zoom
                wv.ContextMenuRequested += OnContextMenu;

                wv.SetVirtualHostNameToFolderMapping("app.seemd", App.WebDir, CoreWebView2HostResourceAccessKind.Allow);
                wv.AddWebResourceRequestedFilter(DocUrl.Root + "*", CoreWebView2WebResourceContext.All);
                wv.WebResourceRequested += OnResource;
                // The window shows one page only. Any other address (a link the page did not intercept) would replace the app with a blank page.
                wv.NavigationStarting += (o, a) => { if (!IsAppPage(a.Uri)) a.Cancel = true; };
                wv.ProcessFailed += OnProcessFailed;
                wv.NewWindowRequested += (o, a) => { a.Handled = true; Link(a.Uri, "replace", null); };
                wv.WebMessageReceived += OnMessage;
                // The page is written in Italian: any other language (or an explicit choice) is handed over before it starts.
                if (L.Code != "it" || Prefs.Lang != "") { langScript = await wv.AddScriptToExecuteOnDocumentCreatedAsync(L.PageScript()); if (IsDisposed) return; }
                wv.Navigate("https://app.seemd/index.html" + (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SEEMD_SNAPSHOT_DIR")) ? "" : "?debug"));
                if (ContainsFocus || Form.ActiveForm == this) ctl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
            }
            catch (Exception ex)
            {
                if (!IsSpare) ShowNow();
                if (ex is WebView2RuntimeNotFoundException)
                {
                    // Windows 11 always has it; on Windows 10 it normally arrives with Edge, but an old or stripped system may lack it.
                    var go = MessageBox.Show(this, L.T("SeeMD ha bisogno di Microsoft Edge WebView2 Runtime.") + "\n\n" + L.T("Vuoi aprire la pagina da cui scaricarlo?"), "SeeMD", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                    if (go == DialogResult.Yes) Shell("https://developer.microsoft.com/microsoft-edge/webview2/", null);
                }
                else MessageBox.Show(this, L.T("SeeMD ha bisogno di Microsoft Edge WebView2 Runtime.") + "\n\n" + ex.Message, "SeeMD", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        string langScript;
        public async void ApplyLang()
        {
            if (wv == null || IsDisposed) return;
            try
            {
                if (langScript != null) wv.RemoveScriptToExecuteOnDocumentCreated(langScript);
                langScript = await wv.AddScriptToExecuteOnDocumentCreatedAsync(L.PageScript());
            }
            catch { }
            Post(L.Message());
        }

        // A new browser engine for this window, with the documents it was showing.
        public void Reinit()
        {
            if (IsDisposed) return;
            var docs = Paths.ToList();
            Paths.Clear();
            ready = false; pageDirty = false; hasDocQueued = false; langScript = null;
            pending.Clear();
            try { if (ctl != null) ctl.Close(); } catch { }
            ctl = null; wv = null;
            InitWebView();
            for (int i = 0; i < docs.Count; i++) OpenFile(docs[i], i == 0 ? "replace" : "split", null, null, null);
        }

        static bool IsAppPage(string uri)
        {
            const string page = "https://app.seemd/index.html";
            return uri != null && uri.StartsWith(page, StringComparison.OrdinalIgnoreCase) && (uri.Length == page.Length || uri[page.Length] == '?' || uri[page.Length] == '#');
        }

        // The page's process died (crash, out of memory). Never leave a window that cannot be closed; if only the page went, load it again with its documents.
        void OnProcessFailed(object sender, CoreWebView2ProcessFailedEventArgs e)
        {
            if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited && e.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) return;
            pageDirty = false;
            App.Log("page process failed: " + e.ProcessFailedKind);
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) { App.RestartBrowser(); return; }
            if (IsDisposed) return;
            var docs = Paths.ToList();
            Paths.Clear();
            ready = false;
            try
            {
                wv.Reload();
                for (int i = 0; i < docs.Count; i++) OpenFile(docs[i], i == 0 ? "replace" : "split", null, null, null);
            }
            catch { }
        }

        void OnResource(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            try
            {
                var path = DocUrl.From(e.Request.Uri);
                if (!NetOk(path)) path = null;
                if (path != null && !File.Exists(path) && e.Request.Uri.Contains("?wiki")) path = Nearby(path);
                if (path != null && File.Exists(path))
                {
                    var info = new FileInfo(path);
                    Stream data = info.Length < 48L * 1024 * 1024
                        ? (Stream)new MemoryStream(File.ReadAllBytes(path))
                        : new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                    e.Response = wv.Environment.CreateWebResourceResponse(data, 200, "OK",
                        "Content-Type: " + Mime(path) + "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: sandbox");
                    return;
                }
            }
            catch { }
            e.Response = wv.Environment.CreateWebResourceResponse(null, 404, "Not Found", "Content-Type: text/plain");
        }

        static string Mime(string path)
        {
            switch (Path.GetExtension(path).ToLowerInvariant())
            {
                case ".png": return "image/png";
                case ".jpg": case ".jpeg": case ".jfif": return "image/jpeg";
                case ".gif": return "image/gif";
                case ".webp": return "image/webp";
                case ".avif": return "image/avif";
                case ".svg": return "image/svg+xml";
                case ".bmp": return "image/bmp";
                case ".ico": return "image/x-icon";
                case ".mp4": case ".m4v": return "video/mp4";
                case ".webm": return "video/webm";
                case ".mp3": return "audio/mpeg";
                case ".wav": return "audio/wav";
                case ".ogg": return "audio/ogg";
                default: return "application/octet-stream";
            }
        }

        // ---------- messages from the page ----------

        static string Str(Dictionary<string, object> m, string k) { object v; return m.TryGetValue(k, out v) ? v as string : null; }
        static double Num(Dictionary<string, object> m, string k) { object v; try { return m.TryGetValue(k, out v) && v != null ? Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture) : 0; } catch { return 0; } }
        static bool Bool(Dictionary<string, object> m, string k) { object v; return m.TryGetValue(k, out v) && v is bool && (bool)v; }
        static List<string> Strings(Dictionary<string, object> m, string k)
        {
            object v;
            var list = new List<string>();
            if (m.TryGetValue(k, out v) && v is IEnumerable && !(v is string))
                foreach (var x in (IEnumerable)v) { var s = x as string; if (!string.IsNullOrEmpty(s)) list.Add(s); }
            return list;
        }

        void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> m;
            try { m = App.Json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); } catch { return; }
            if (m == null) return;
            switch (Str(m, "t"))
            {
                case "ready":
                    ready = true;
                    foreach (var p in pending) wv.PostWebMessageAsJson(p);
                    pending.Clear();
                    lastState = null;
                    SendState();
                    Post(App.State());
                    App.Trace("page ready");
                    if (!hasDocQueued) ShowNow(); // nothing to wait for (welcome screen)
                    StartDebugSnapshots();
                    break;
                case "drag":
                    if (!fullscreen) BeginInvoke(new Action(() => { Native.ReleaseCapture(); Native.SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero); }));
                    break;
                case "resize":
                    if (!fullscreen && WindowState == FormWindowState.Normal)
                    {
                        int ht = HitCode(Str(m, "edge"));
                        if (ht != 0) BeginInvoke(new Action(() => { Native.ReleaseCapture(); Native.SendMessage(Handle, 0xA1, new IntPtr(ht), IntPtr.Zero); }));
                    }
                    break;
                case "min": WindowState = FormWindowState.Minimized; break;
                case "max": ToggleMax(); break;
                case "fs": ToggleFullscreen(); break;
                case "close": BeginInvoke(new Action(Close)); break;
                case "newWindow": App.NewWindow(null, this, false); break;
                case "open": OpenFile(Str(m, "path"), Str(m, "mode"), Str(m, "pane"), Str(m, "hash"), Str(m, "tag")); break;
                case "link": Link(Str(m, "url"), Str(m, "mode"), Str(m, "pane")); break;
                case "dialog": BeginInvoke(new Action(() => OpenDialog(Str(m, "mode")))); break;
                case "watch": SetWatched(Strings(m, "paths")); break;
                case "detach":
                    {
                        var p = Str(m, "path");
                        if (p != null) App.NewWindow(p, this, false);
                        break;
                    }
                case "mergeAll": App.MergeInto(this); break;
                case "reveal": Reveal(Str(m, "path")); break;
                case "title": Text = Str(m, "text") ?? "SeeMD"; break;
                case "theme": ApplyTheme(Bool(m, "dark"), Str(m, "bg")); break;
                case "drop": OnDrop(e, Str(m, "mode")); break;
                case "save": SaveFile(Str(m, "path"), Str(m, "text"), Str(m, "id")); break;
                case "saveImage": SaveImage(Str(m, "doc"), Str(m, "ext"), Str(m, "data"), Str(m, "pane")); break;
                case "pickFile": { var doc = Str(m, "doc"); var pane = Str(m, "pane"); BeginInvoke(new Action(() => PickFile(doc, pane))); break; }
                case "dropInsert":
                    {
                        var list = new List<string>();
                        var objs = e.AdditionalObjects;
                        if (objs != null) for (int i = 0; i < objs.Count; i++) { var f = objs[i] as CoreWebView2File; if (f != null) list.Add(f.Path); }
                        InsertFiles(Str(m, "doc"), list, Str(m, "pane"));
                        break;
                    }
                case "dirty": pageDirty = Bool(m, "v"); break;
                case "closeNow": forceClose = true; BeginInvoke(new Action(Close)); break;
                case "pdf": { var doc = Str(m, "path"); BeginInvoke(new Action(() => ExportPdf(doc))); break; }
                case "newFile": { var near = Str(m, "near"); BeginInvoke(new Action(() => NewFile(near))); break; }
                case "listDir": ListDir(Str(m, "dir")); break;
                case "clip": { var txt = Str(m, "text"); if (!string.IsNullOrEmpty(txt)) { try { Clipboard.SetText(txt); } catch { } } break; }
                case "rendered":
                    if (Str(m, "stage") == "dom") { App.Trace("text laid out"); ShowNow(); }
                    else if (Str(m, "stage") == "text")
                    {
                        App.Trace("text on screen");
                        if (App.ClickTicks != 0) { App.Log(string.Format("{0,6:0} ms  from launch to text (already running)", (DateTime.UtcNow.Ticks - App.ClickTicks) / 10000.0)); App.ClickTicks = 0; }
                    }
                    else App.Trace("formulas, code colours, diagrams done");
                    break;
                case "minSize": minCssW = Math.Max(340, Num(m, "w")); minCssH = Math.Max(250, Num(m, "h")); ApplyMinSize(); break;
                case "setApp": App.SetOption(Str(m, "key"), Bool(m, "v")); break;
                case "quit": BeginInvoke(new Action(App.Quit)); break;
                case "lang": App.SetLang(Str(m, "v")); break;
                case "dbg":
                    {
                        var dir = Environment.GetEnvironmentVariable("SEEMD_SNAPSHOT_DIR");
                        if (!string.IsNullOrEmpty(dir)) File.AppendAllText(Path.Combine(dir, "debug.log"), DateTime.Now.ToString("HH:mm:ss.fff ") + e.WebMessageAsJson + "\n");
                        if (!string.IsNullOrEmpty(dir) && Str(m, "burst") != null)
                        {
                            int count;
                            if (!int.TryParse(Str(m, "n") ?? "", out count) || count < 1) count = 14;
                            Burst(dir, Str(m, "burst"), Math.Min(count, 40));
                        }
                        break;
                    }
            }
        }

        static int HitCode(string edge)
        {
            switch (edge)
            {
                case "l": return 10;
                case "r": return 11;
                case "t": return 12;
                case "tl": return 13;
                case "tr": return 14;
                case "b": return 15;
                case "bl": return 16;
                case "br": return 17;
                default: return 0;
            }
        }

        void OnDrop(CoreWebView2WebMessageReceivedEventArgs e, string mode)
        {
            var objs = e.AdditionalObjects;
            if (objs == null) return;
            bool first = true;
            var skipped = new List<string>();
            for (int i = 0; i < objs.Count; i++)
            {
                var f = objs[i] as CoreWebView2File;
                if (f == null || string.IsNullOrEmpty(f.Path) || Directory.Exists(f.Path)) continue;
                if (!IsMarkdown(f.Path) && !f.Path.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)) { skipped.Add(Path.GetFileName(f.Path)); continue; }
                OpenFile(f.Path, first ? (mode ?? "replace") : (mode == "window" ? "window" : "split"), null, null, null);
                first = false;
            }
            if (skipped.Count > 0) Toast(L.T("Non è un file Markdown: {0}", string.Join(", ", skipped)));
        }

        // ---------- documents ----------

        public void OpenFile(string path, string mode, string pane, string hash, string tag)
        {
            if (string.IsNullOrEmpty(path)) return;
            if (mode == "window")
            {
                var w = App.NewWindow(null, this, false);
                w.OpenFile(path, "replace", null, hash, null);
                return;
            }
            string text;
            try { text = ReadText(path); }
            catch (Exception ex) { Toast(L.T("Impossibile aprire {0}: {1}", Path.GetFileName(path), ex.Message)); return; }
            if (!Holds(path)) Paths.Add(path);
            var net = NetHost(path);
            if (net != null) netHosts.Add(net);
            Post(new { t = "doc", path = path, name = Path.GetFileName(path), @base = DocUrl.Dir(path), text = text, mode = mode ?? "replace", pane = pane, hash = hash, tag = tag });
        }

        // How each file was stored, so saving writes it back the same way (encoding, BOM, line endings).
        sealed class FileFmt { public int Kind; public bool Crlf; } // Kind: 0 UTF-8, 1 UTF-8 BOM, 2 UTF-16 LE, 3 UTF-16 BE
        static readonly Dictionary<string, FileFmt> Formats = new Dictionary<string, FileFmt>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, string> selfWrites = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        static string ReadText(string path)
        {
            var info = new FileInfo(path);
            if (!info.Exists) throw new FileNotFoundException(L.T("file non trovato"));
            if (info.Length > 64L * 1024 * 1024) throw new IOException(L.T("il file supera 64 MB"));
            byte[] b;
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                b = new byte[fs.Length];
                int n = 0;
                while (n < b.Length) { int r = fs.Read(b, n, b.Length - n); if (r <= 0) break; n += r; }
            }
            var fmt = new FileFmt();
            string text;
            if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) { fmt.Kind = 1; text = Encoding.UTF8.GetString(b, 3, b.Length - 3); }
            else if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) { fmt.Kind = 2; text = Encoding.Unicode.GetString(b, 2, b.Length - 2); }
            else if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) { fmt.Kind = 3; text = Encoding.BigEndianUnicode.GetString(b, 2, b.Length - 2); }
            else
            {
                try { text = new UTF8Encoding(false, true).GetString(b); fmt.Kind = 0; }
                catch (DecoderFallbackException) { text = Encoding.Default.GetString(b); fmt.Kind = 1; } // legacy ANSI is saved back as UTF-8 with BOM
            }
            fmt.Crlf = text.Contains("\r\n");
            Formats[path] = fmt;
            return text;
        }

        void SaveFile(string path, string text, string id)
        {
            string err = null;
            string tmp = null;
            try
            {
                if (string.IsNullOrEmpty(path) || text == null) throw new IOException(L.T("percorso non valido"));
                FileFmt fmt;
                if (!Formats.TryGetValue(path, out fmt)) fmt = new FileFmt { Kind = 0, Crlf = true };
                var norm = text.Replace("\r\n", "\n");
                var outText = fmt.Crlf ? norm.Replace("\n", "\r\n") : norm;
                byte[] bom, data;
                switch (fmt.Kind)
                {
                    case 1: bom = new byte[] { 0xEF, 0xBB, 0xBF }; data = new UTF8Encoding(false).GetBytes(outText); break;
                    case 2: bom = new byte[] { 0xFF, 0xFE }; data = Encoding.Unicode.GetBytes(outText); break;
                    case 3: bom = new byte[] { 0xFE, 0xFF }; data = Encoding.BigEndianUnicode.GetBytes(outText); break;
                    default: bom = new byte[0]; data = new UTF8Encoding(false).GetBytes(outText); break;
                }
                var all = new byte[bom.Length + data.Length];
                Buffer.BlockCopy(bom, 0, all, 0, bom.Length);
                Buffer.BlockCopy(data, 0, all, bom.Length, data.Length);
                selfWrites[path] = norm;
                tmp = Path.Combine(Path.GetDirectoryName(path), "." + Path.GetFileName(path) + ".seemd~");
                File.WriteAllBytes(tmp, all);
                File.SetAttributes(tmp, FileAttributes.Hidden);
                try
                {
                    if (File.Exists(path)) File.Replace(tmp, path, null, true);
                    else File.Move(tmp, path);
                }
                catch (IOException)
                {
                    File.WriteAllBytes(path, all); // some file systems do not support Replace
                }
                catch (UnauthorizedAccessException)
                {
                    if ((File.GetAttributes(path) & FileAttributes.ReadOnly) != 0) throw new IOException(L.T("il file è di sola lettura"));
                    File.WriteAllBytes(path, all);
                }
            }
            catch (Exception ex) { err = ex.Message; }
            finally { try { if (tmp != null && File.Exists(tmp)) File.Delete(tmp); } catch { } }
            Post(new { t = "saved", path = path, id = id, ok = err == null, error = err });
        }

        static readonly string[] ImageExt = { ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".avif" };

        static string Relative(string fromDir, string path)
        {
            if (!string.Equals(Path.GetPathRoot(fromDir), Path.GetPathRoot(path), StringComparison.OrdinalIgnoreCase)) return null;
            var a = Path.GetFullPath(fromDir).TrimEnd('\\').Split('\\');
            var b = Path.GetFullPath(path).Split('\\');
            int i = 0;
            while (i < a.Length && i < b.Length - 1 && string.Equals(a[i], b[i], StringComparison.OrdinalIgnoreCase)) i++;
            var parts = new List<string>();
            for (int k = i; k < a.Length; k++) parts.Add("..");
            for (int k = i; k < b.Length; k++) parts.Add(b[k]);
            return string.Join("/", parts);
        }

        static string UniqueName(string dir, string name)
        {
            var stem = Path.GetFileNameWithoutExtension(name);
            var ext = Path.GetExtension(name);
            var cand = name;
            for (int n = 2; File.Exists(Path.Combine(dir, cand)); n++) cand = stem + "-" + n + ext;
            return cand;
        }

        void InsertFiles(string doc, IEnumerable<string> files, string pane)
        {
            if (string.IsNullOrEmpty(doc)) return;
            var docDir = Path.GetDirectoryName(doc);
            var items = new List<object>();
            foreach (var f in files)
            {
                try
                {
                    if (string.IsNullOrEmpty(f) || Directory.Exists(f) || !File.Exists(f)) continue;
                    var rel = Relative(docDir, f);
                    if (rel == null)
                    {
                        // Different drive: copy next to the document so the link keeps working.
                        var assets = Path.Combine(docDir, "assets");
                        Directory.CreateDirectory(assets);
                        var name = UniqueName(assets, Path.GetFileName(f));
                        File.Copy(f, Path.Combine(assets, name));
                        rel = "assets/" + name;
                    }
                    var ext = Path.GetExtension(f).ToLowerInvariant();
                    items.Add(new { rel = rel, name = Path.GetFileNameWithoutExtension(f), kind = ImageExt.Contains(ext) ? "image" : IsMarkdown(f) ? "md" : "file" });
                }
                catch (Exception ex) { Toast(L.T("Impossibile inserire {0}: {1}", Path.GetFileName(f), ex.Message)); }
            }
            if (items.Count > 0) Post(new { t = "insertFiles", pane = pane, items = items });
        }

        void SaveImage(string doc, string ext, string data, string pane)
        {
            try
            {
                if (string.IsNullOrEmpty(doc) || string.IsNullOrEmpty(data)) return;
                ext = (ext ?? "png").ToLowerInvariant();
                if (!new[] { "png", "jpg", "gif", "webp", "bmp" }.Contains(ext)) ext = "png";
                var dir = Path.Combine(Path.GetDirectoryName(doc), "assets");
                Directory.CreateDirectory(dir);
                var name = UniqueName(dir, "immagine-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "." + ext);
                File.WriteAllBytes(Path.Combine(dir, name), Convert.FromBase64String(data));
                Post(new { t = "insertFiles", pane = pane, items = new[] { new { rel = "assets/" + name, name = "immagine", kind = "image" } } });
            }
            catch (Exception ex) { Toast(L.T("Impossibile salvare l’immagine: {0}", ex.Message)); }
        }

        void PickFile(string doc, string pane)
        {
            using (var d = new OpenFileDialog())
            {
                d.Title = L.T("Inserisci immagine o file");
                d.Filter = L.T("Immagini") + "|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.svg;*.bmp;*.avif|" + L.T("Tutti i file") + "|*.*";
                d.Multiselect = true;
                if (!string.IsNullOrEmpty(doc)) d.InitialDirectory = Path.GetDirectoryName(doc);
                if (d.ShowDialog(this) == DialogResult.OK) InsertFiles(doc, d.FileNames, pane);
            }
        }

        static bool IsMarkdown(string path) { var x = Path.GetExtension(path).ToLowerInvariant(); return MdExt.Contains(x); }

        void Link(string url, string mode, string pane)
        {
            if (string.IsNullOrEmpty(url)) return;
            var path = DocUrl.From(url);
            if (path != null)
            {
                if (!NetOk(path)) { Toast(L.T("Per sicurezza un documento non può aprire percorsi di rete: {0}", path)); return; }
                if (Directory.Exists(path)) { Shell("explorer.exe", "\"" + path + "\""); return; }
                if (!File.Exists(path))
                {
                    // [[wiki links]] name a note, not a path: look for it in the folders around the document.
                    var found = url.Contains("?wiki") ? Nearby(path) : null;
                    if (found == null) { Toast(url.Contains("?wiki") ? L.T("Nota non trovata: {0}", Path.GetFileNameWithoutExtension(path)) : L.T("File non trovato: {0}", path)); return; }
                    path = found;
                }
                if (IsMarkdown(path)) { OpenFile(path, mode ?? "replace", mode == "replace" || mode == null ? pane : null, DocUrl.Hash(url), "nav"); return; }
                if (!SafeOpen.Contains(Path.GetExtension(path))) { Reveal(path); Toast(L.T("Per sicurezza il file viene mostrato in Esplora file invece di essere aperto")); return; }
                Shell(path, null);
                return;
            }
            Uri u;
            if (Uri.TryCreate(url, UriKind.Absolute, out u) && (u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "mailto" || u.Scheme == "tel"))
                Shell(u.AbsoluteUri, null);
        }

        static void Shell(string file, string args)
        {
            try
            {
                var psi = new ProcessStartInfo(file) { UseShellExecute = true };
                if (args != null) psi.Arguments = args;
                Process.Start(psi);
            }
            catch { }
        }

        // ---------- context menu: keep only what makes sense in a reader, add our own actions ----------

        static readonly HashSet<string> MenuKeep = new HashSet<string> { "cut", "copy", "paste", "pasteAsPlainText", "pasteAndMatchStyle", "selectAll", "undo", "redo", "copyImage", "spellCheck", "emoji" };

        CoreWebView2ContextMenuItem CtxItem(string label, string cmd)
        {
            var it = wv.Environment.CreateContextMenuItem(label, null, CoreWebView2ContextMenuItemKind.Command);
            it.CustomItemSelected += (s, a) => Post(new { t = "ctx", cmd = cmd });
            return it;
        }

        void OnContextMenu(object sender, CoreWebView2ContextMenuRequestedEventArgs e)
        {
            try
            {
                var items = e.MenuItems;
                // "Reload", "Back", "Save as"… would throw away the open documents or make no sense here.
                for (int i = items.Count - 1; i >= 0; i--)
                {
                    if (items[i].Kind == CoreWebView2ContextMenuItemKind.Separator) continue;
                    if (!MenuKeep.Contains(items[i].Name)) items.RemoveAt(i);
                }
                var t = e.ContextMenuTarget;
                var mine = new List<CoreWebView2ContextMenuItem>();
                if (t.HasLinkUri)
                {
                    mine.Add(CtxItem(L.T("Apri affiancato"), "linkSplit"));
                    mine.Add(CtxItem(L.T("Apri in una nuova finestra"), "linkWindow"));
                    mine.Add(CtxItem(L.T("Copia collegamento"), "linkCopy"));
                }
                else if (t.Kind == CoreWebView2ContextMenuTargetKind.Image) mine.Add(CtxItem(L.T("Ingrandisci"), "zoom"));
                else if (!t.IsEditable && HasDocs)
                {
                    mine.Add(CtxItem(L.T("Modifica"), "edit"));
                    mine.Add(CtxItem(L.T("Mostra in Esplora file"), "reveal"));
                }
                if (mine.Count > 0)
                {
                    if (items.Count > 0) mine.Add(wv.Environment.CreateContextMenuItem("", null, CoreWebView2ContextMenuItemKind.Separator));
                    for (int i = mine.Count - 1; i >= 0; i--) items.Insert(0, mine[i]);
                }
                for (int i = items.Count - 1; i >= 0; i--)
                {
                    if (items[i].Kind != CoreWebView2ContextMenuItemKind.Separator) continue;
                    if (i == items.Count - 1 || i == 0 || items[i - 1].Kind == CoreWebView2ContextMenuItemKind.Separator) items.RemoveAt(i);
                }
                if (items.Count == 0) e.Handled = true;
                var dbg = Environment.GetEnvironmentVariable("SEEMD_SNAPSHOT_DIR");
                if (!string.IsNullOrEmpty(dbg))
                    File.AppendAllText(Path.Combine(dbg, "debug.log"), "menu: " + string.Join(" | ", items.Select(x => x.Kind == CoreWebView2ContextMenuItemKind.Separator ? "---" : (x.Name == "custom" || string.IsNullOrEmpty(x.Name) ? x.Label : x.Name))) + "\n");
            }
            catch { }
        }

        // ---------- export, new file, folder listing ----------

        async void ExportPdf(string doc)
        {
            string outPath = null, err = null;
            bool cancelled = false;
            try
            {
                using (var d = new SaveFileDialog())
                {
                    d.Title = L.T("Esporta come PDF");
                    d.Filter = "PDF|*.pdf";
                    d.DefaultExt = "pdf";
                    d.AddExtension = true;
                    if (!string.IsNullOrEmpty(doc) && Path.IsPathRooted(doc))
                    {
                        d.FileName = Path.GetFileNameWithoutExtension(doc) + ".pdf";
                        d.InitialDirectory = Path.GetDirectoryName(doc);
                    }
                    if (d.ShowDialog(this) == DialogResult.OK) outPath = d.FileName; else cancelled = true;
                }
                if (!cancelled)
                {
                    var ps = wv.Environment.CreatePrintSettings();
                    ps.ShouldPrintBackgrounds = true;
                    ps.ShouldPrintHeaderAndFooter = false;
                    ps.PageWidth = 8.27; ps.PageHeight = 11.69; // A4, inches
                    ps.MarginTop = ps.MarginBottom = 0.65;
                    ps.MarginLeft = ps.MarginRight = 0.7;
                    if (!await wv.PrintToPdfAsync(outPath, ps)) err = L.T("il PDF non è stato creato");
                }
            }
            catch (Exception ex) { err = ex.Message; }
            Post(new { t = "pdfDone", ok = err == null && !cancelled, cancelled = cancelled, error = err, path = outPath });
            if (err == null && !cancelled && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SEEMD_SNAPSHOT_DIR"))) Shell(outPath, null);
        }

        void NewFile(string near)
        {
            using (var d = new SaveFileDialog())
            {
                d.Title = L.T("Nuovo documento Markdown");
                d.Filter = "Markdown|*.md";
                d.DefaultExt = "md";
                d.AddExtension = true;
                d.OverwritePrompt = false;
                d.FileName = L.T("Senza titolo") + ".md";
                try
                {
                    d.InitialDirectory = !string.IsNullOrEmpty(near) && Path.IsPathRooted(near)
                        ? Path.GetDirectoryName(near) : Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                }
                catch { }
                if (d.ShowDialog(this) != DialogResult.OK) return;
                var path = d.FileName;
                try
                {
                    // An existing file is opened as it is, never overwritten.
                    if (!File.Exists(path)) File.WriteAllText(path, "# " + Path.GetFileNameWithoutExtension(path) + "\r\n\r\n", new UTF8Encoding(false));
                }
                catch (Exception ex) { Toast(L.T("Impossibile creare il file: {0}", ex.Message)); return; }
                OpenFile(path, HasDocs ? "split" : "replace", null, null, "new");
            }
        }

        void ListDir(string dir)
        {
            try
            {
                if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
                var di = new DirectoryInfo(dir);
                const FileAttributes hidden = FileAttributes.Hidden | FileAttributes.System;
                var folders = di.EnumerateDirectories()
                    .Where(x => (x.Attributes & hidden) == 0 && !x.Name.StartsWith("."))
                    .OrderBy(x => x.Name, StringComparer.CurrentCultureIgnoreCase).Take(300)
                    .Select(x => new { name = x.Name, path = x.FullName }).ToList();
                var files = di.EnumerateFiles()
                    .Where(x => IsMarkdown(x.Name) && (x.Attributes & hidden) == 0)
                    .OrderBy(x => x.Name, StringComparer.CurrentCultureIgnoreCase).Take(600)
                    .Select(x => new { name = x.Name, path = x.FullName }).ToList();
                Post(new { t = "dir", dir = di.FullName, name = di.Name, parent = di.Parent != null ? di.Parent.FullName : null, folders = folders, files = files });
            }
            catch (Exception ex) { Post(new { t = "dir", dir = dir, error = ex.Message }); }
        }

        // ---------- [[wiki link]] resolution: search the folders around the document, bounded in time ----------

        static readonly Dictionary<string, string> nearbyHits = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        static readonly Dictionary<string, DateTime> nearbyMiss = new Dictionary<string, DateTime>(StringComparer.OrdinalIgnoreCase);

        static string Nearby(string missing)
        {
            string hit;
            if (nearbyHits.TryGetValue(missing, out hit) && File.Exists(hit)) return hit;
            DateTime until;
            if (nearbyMiss.TryGetValue(missing, out until) && DateTime.Now < until) return null;
            var name = Path.GetFileName(missing);
            var sw = Stopwatch.StartNew();
            var root = Path.GetDirectoryName(missing);
            for (int up = 0; up < 3 && root != null && sw.ElapsedMilliseconds < 350; up++)
            {
                var q = new Queue<string>();
                q.Enqueue(root);
                int n = 0;
                while (q.Count > 0 && n++ < 2500 && sw.ElapsedMilliseconds < 350)
                {
                    var d = q.Dequeue();
                    try
                    {
                        var f = Path.Combine(d, name);
                        if (File.Exists(f)) { nearbyHits[missing] = f; return f; }
                        foreach (var sub in Directory.EnumerateDirectories(d))
                        {
                            var sn = Path.GetFileName(sub);
                            if (sn.StartsWith(".") || sn == "node_modules") continue;
                            q.Enqueue(sub);
                        }
                    }
                    catch { }
                }
                root = Path.GetDirectoryName(root);
            }
            nearbyMiss[missing] = DateTime.Now.AddSeconds(8);
            return null;
        }

        static void Reveal(string path)
        {
            if (!string.IsNullOrEmpty(path)) Shell("explorer.exe", "/select,\"" + path + "\"");
        }

        void OpenDialog(string mode)
        {
            using (var d = new OpenFileDialog())
            {
                d.Title = L.T("Apri file Markdown");
                d.Filter = "Markdown|*.md;*.markdown;*.mdown;*.mkd;*.mkdn;*.mdwn;*.mdtxt;*.mdtext;*.rmd|" + L.T("Testo") + "|*.txt|" + L.T("Tutti i file") + "|*.*";
                d.Multiselect = true;
                if (d.ShowDialog(this) != DialogResult.OK) return;
                bool first = true;
                foreach (var f in d.FileNames)
                {
                    OpenFile(f, first ? (mode ?? "replace") : "split", null, null, null);
                    first = false;
                }
            }
        }

        // ---------- live reload ----------

        void SetWatched(List<string> list)
        {
            Paths = list;
            foreach (var key in watchers.Keys.ToList())
            {
                if (list.Any(x => string.Equals(x, key, StringComparison.OrdinalIgnoreCase))) continue;
                watchers[key].Dispose();
                watchers.Remove(key);
            }
            foreach (var p in list)
            {
                if (watchers.ContainsKey(p)) continue;
                try
                {
                    var path = p;
                    var fsw = new FileSystemWatcher(Path.GetDirectoryName(p), Path.GetFileName(p))
                    {
                        NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.Size,
                        SynchronizingObject = this
                    };
                    fsw.Changed += (s, e) => Dirty(path);
                    fsw.Created += (s, e) => Dirty(path);
                    fsw.Renamed += (s, e) => { if (string.Equals(e.FullPath, path, StringComparison.OrdinalIgnoreCase)) Dirty(path); };
                    fsw.EnableRaisingEvents = true;
                    watchers[p] = fsw;
                }
                catch { }
            }
        }

        void Dirty(string p)
        {
            if (!dirty.ContainsKey(p)) dirty[p] = 0;
            debounce.Stop();
            debounce.Start();
        }

        void FlushReloads()
        {
            debounce.Stop();
            foreach (var p in dirty.Keys.ToList())
            {
                try
                {
                    var text = ReadText(p);
                    dirty.Remove(p);
                    string mine;
                    if (selfWrites.TryGetValue(p, out mine) && mine == text.Replace("\r\n", "\n")) continue; // our own save
                    Post(new { t = "reload", path = p, text = text });
                }
                catch (FileNotFoundException) { dirty.Remove(p); }
                catch (IOException) { if (++dirty[p] > 10) dirty.Remove(p); }
                catch { dirty.Remove(p); }
            }
            if (dirty.Count > 0) debounce.Start();
        }

        // ---------- window state ----------

        void ToggleMax()
        {
            if (fullscreen) { ToggleFullscreen(); return; }
            WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        }

        // ---------- animated full screen ----------

        System.Windows.Forms.Timer anim;
        Action animDone;

        Native.MONITORINFO Monitor()
        {
            var mi = new Native.MONITORINFO();
            mi.cbSize = Marshal.SizeOf(typeof(Native.MONITORINFO));
            Native.GetMonitorInfo(Native.MonitorFromWindow(Handle, 2), ref mi);
            return mi;
        }

        static Rectangle Rect(Native.RECT r) { return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom); }

        // Changes the normal/maximized state without any visible jump (placement uses work-area coordinates).
        void SetPlacement(Rectangle normal, int showCmd)
        {
            var wp = new Native.WINDOWPLACEMENT();
            wp.length = Marshal.SizeOf(typeof(Native.WINDOWPLACEMENT));
            Native.GetWindowPlacement(Handle, ref wp);
            var mi = Monitor();
            int dx = mi.rcWork.Left - mi.rcMonitor.Left, dy = mi.rcWork.Top - mi.rcMonitor.Top;
            wp.rcNormal = new Native.RECT { Left = normal.Left - dx, Top = normal.Top - dy, Right = normal.Right - dx, Bottom = normal.Bottom - dy };
            wp.showCmd = showCmd;
            wp.flags = 0;
            Native.SetWindowPlacement(Handle, ref wp);
        }

        void AnimateBounds(Rectangle to, int ms, Action done)
        {
            if (anim != null) FinishAnim();
            var from = Bounds;
            if (!SystemInformation.UIEffectsEnabled || from == to)
            {
                Bounds = to;
                if (done != null) done();
                return;
            }
            Native.timeBeginPeriod(1);
            // The page fades its text out first (about 90 ms), so the window can resize without re-flowing text on every frame.
            const double fadeOut = 95;
            Post(new { t = "anim", v = true, w = to.Width * 96.0 / Math.Max(96, DeviceDpi) });
            animDone = () => { if (done != null) done(); Post(new { t = "anim", v = false }); };
            var sw = Stopwatch.StartNew();
            anim = new System.Windows.Forms.Timer { Interval = 1 };
            anim.Tick += (s, e) =>
            {
                double el = sw.Elapsed.TotalMilliseconds - fadeOut;
                if (el < 0) return;
                double t = Math.Min(1.0, el / ms);
                double k = 1 - Math.Pow(1 - t, 3.4); // ease-out: fast start, soft landing
                Native.SetWindowPos(Handle, IntPtr.Zero,
                    (int)Math.Round(from.X + (to.X - from.X) * k), (int)Math.Round(from.Y + (to.Y - from.Y) * k),
                    (int)Math.Round(from.Width + (to.Width - from.Width) * k), (int)Math.Round(from.Height + (to.Height - from.Height) * k),
                    0x0014); // NOZORDER | NOACTIVATE
                if (t >= 1) FinishAnim();
            };
            anim.Start();
        }

        void FinishAnim()
        {
            if (anim == null) return;
            anim.Stop();
            anim.Dispose();
            anim = null;
            Native.timeEndPeriod(1);
            var d = animDone;
            animDone = null;
            if (d != null) d();
        }

        void ToggleFullscreen()
        {
            if (anim != null) FinishAnim();
            var screen = Screen.FromHandle(Handle).Bounds;
            if (!fullscreen)
            {
                fsPrevState = WindowState == FormWindowState.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
                fsRestore = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                if (WindowState == FormWindowState.Maximized) SetPlacement(Rect(Monitor().rcWork), 1); // SW_SHOWNORMAL at the same spot
                else if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                fullscreen = true;
                SendState();
                AnimateBounds(screen, 280, () =>
                {
                    FormBorderStyle = FormBorderStyle.None;
                    ApplyDwm();
                    Bounds = screen;
                    lastState = null;
                    SendState();
                });
            }
            else
            {
                fullscreen = false;
                FormBorderStyle = FormBorderStyle.Sizable;
                Native.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0027);
                ApplyDwm();
                Bounds = screen;
                var target = fsPrevState == FormWindowState.Maximized ? Rect(Monitor().rcWork) : fsRestore;
                SendState();
                AnimateBounds(target, 260, () =>
                {
                    if (fsPrevState == FormWindowState.Maximized) SetPlacement(fsRestore, 3); // SW_SHOWMAXIMIZED, no visible change
                    lastState = null;
                    SendState();
                });
            }
        }

        void SendState()
        {
            var max = WindowState == FormWindowState.Maximized;
            var key = max + "|" + fullscreen;
            if (key == lastState) return;
            lastState = key;
            Post(new { t = "state", max = max, fs = fullscreen });
        }

        void ApplyTheme(bool isDark, string bg)
        {
            dark = isDark;
            var c = BackColor;
            try { if (!string.IsNullOrEmpty(bg)) c = ColorTranslator.FromHtml(bg); } catch { }
            BackColor = c;
            if (ctl != null) ctl.DefaultBackgroundColor = c;
            ApplyDwm();
            Prefs.Dark = isDark;
            Prefs.Bg = c;
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            if (ctl == null) return;
            if (WindowState == FormWindowState.Minimized) { ctl.IsVisible = false; return; }
            ctl.IsVisible = true;
            ctl.Bounds = new Rectangle(Point.Empty, ClientSize);
            SendState();
        }

        protected override void OnMove(EventArgs e)
        {
            base.OnMove(e);
            if (ctl != null) ctl.NotifyParentWindowPositionChanged();
        }

        protected override void OnActivated(EventArgs e)
        {
            base.OnActivated(e);
            App.LastActive = this;
            FocusPage();
            BeginInvoke(new Action(FocusPage));
            if (ready) Post(new { t = "active", v = true });
        }

        // Keyboard focus belongs to the page, never to the (empty) form itself.
        protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); FocusPage(); }

        void FocusPage()
        {
            if (ctl == null || IsDisposed || WindowState == FormWindowState.Minimized) return;
            try { ctl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch { }
        }

        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            if (ready) Post(new { t = "active", v = false });
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Unsaved edits: let the page save or ask first, then it sends "closeNow".
            if (pageDirty && !forceClose && ready && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                BringUp();
                Post(new { t = "confirmClose" });
                return;
            }
            base.OnFormClosing(e);
            if (e.Cancel) return;
            if (anim != null) FinishAnim();
            if (!IsSpare && (App.Windows.Count == 1 || App.LastActive == this))
            {
                Prefs.Bounds = NormalBounds;
                Prefs.Max = WindowState == FormWindowState.Maximized && !fullscreen;
                Prefs.Save();
            }
            foreach (var w in watchers.Values) w.Dispose();
            watchers.Clear();
            debounce.Stop();
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            base.OnFormClosed(e);
            if (ctl != null) { try { ctl.Close(); } catch { } ctl = null; }
            debounce.Dispose();
            App.Closed(this);
        }

        bool hasDocQueued;
        public void Post(object o)
        {
            var json = App.Json.Serialize(o);
            if (!ready || wv == null) { pending.Add(json); if (json.StartsWith("{\"t\":\"doc\"")) hasDocQueued = true; return; }
            try { wv.PostWebMessageAsJson(json); } catch { }
        }

        void Toast(string text) { Post(new { t = "toast", text = text }); }

        // Debug aid: with SEEMD_SNAPSHOT_DIR set, the rendered page is saved there as PNG every 2 s.
        System.Windows.Forms.Timer snapTimer;
        // Test hook: pictures of the page taken one after the other, to look at an animation frame by frame.
        async void Burst(string dir, string name, int count)
        {
            var sw = Stopwatch.StartNew();
            for (int i = 0; i < count && wv != null && !IsDisposed; i++)
            {
                try
                {
                    var ms = new MemoryStream();
                    long at = sw.ElapsedMilliseconds;
                    await wv.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, ms);
                    File.WriteAllBytes(Path.Combine(dir, name + "-" + i.ToString("00") + "-" + at + "ms.png"), ms.ToArray());
                }
                catch { }
            }
        }

        void StartDebugSnapshots()
        {
            var dir = Environment.GetEnvironmentVariable("SEEMD_SNAPSHOT_DIR");
            if (string.IsNullOrEmpty(dir) || snapTimer != null) return;
            Directory.CreateDirectory(dir);
            int n = App.Windows.IndexOf(this);
            snapTimer = new System.Windows.Forms.Timer { Interval = 700 };
            snapTimer.Tick += async (s, e) =>
            {
                if (IsDisposed) { snapTimer.Stop(); return; }
                if (wv == null) return;
                try
                {
                    // Test hook: a script dropped as cmd-N.js in the snapshot folder is run in the page, its result saved as cmd-N.out.
                    var cmd = Path.Combine(dir, "cmd-" + n + ".js");
                    if (File.Exists(cmd))
                    {
                        var code = File.ReadAllText(cmd);
                        File.Delete(cmd);
                        var res = await wv.ExecuteScriptAsync(code);
                        File.WriteAllText(Path.Combine(dir, "cmd-" + n + ".out"), res);
                    }
                    var ms = new MemoryStream();
                    await wv.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, ms);
                    File.WriteAllBytes(Path.Combine(dir, "window-" + n + ".png"), ms.ToArray());
                    File.WriteAllText(Path.Combine(dir, "window-" + n + ".txt"), Text + "\n" + Bounds + "\nstate=" + WindowState + " fs=" + fullscreen);
                }
                catch { }
            };
            snapTimer.Start();
        }

        public void BringUp()
        {
            if (!Visible) { wantFront = true; return; } // still loading: come to the front when shown
            if (Native.IsIconic(Handle)) Native.ShowWindow(Handle, 9);
            Activate();
            Native.SetForegroundWindow(Handle);
        }
    }

    // Per-user file association (no admin rights needed).
    static class Assoc
    {
        static readonly string[] Exts = { ".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".mdwn", ".mdtxt", ".mdtext" };
        const string ProgId = "SeeMD.Markdown";

        public static void Register()
        {
            L.Load(); // the names Windows shows for the file type, in the language of Windows
            var exe = Application.ExecutablePath;
            var cmd = "\"" + exe + "\" \"%1\"";
            using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + ProgId))
            {
                k.SetValue("", L.T("Documento Markdown"));
                k.SetValue("FriendlyTypeName", L.T("Documento Markdown"));
                using (var i = k.CreateSubKey("DefaultIcon")) i.SetValue("", "\"" + exe + "\",0");
                using (var c = k.CreateSubKey(@"shell\open\command")) c.SetValue("", cmd);
            }
            using (var a = Registry.CurrentUser.CreateSubKey(@"Software\Classes\Applications\SeeMD.exe"))
            {
                a.SetValue("FriendlyAppName", "SeeMD");
                using (var c = a.CreateSubKey(@"shell\open\command")) c.SetValue("", cmd);
                using (var st = a.CreateSubKey("SupportedTypes")) foreach (var e in Exts) st.SetValue(e, "");
            }
            foreach (var e in Exts)
            {
                using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + e))
                {
                    if (string.IsNullOrEmpty(k.GetValue("") as string)) k.SetValue("", ProgId);
                    using (var o = k.CreateSubKey("OpenWithProgids")) o.SetValue(ProgId, new byte[0], RegistryValueKind.None);
                }
            }
            using (var cap = Registry.CurrentUser.CreateSubKey(@"Software\SeeMD\Capabilities"))
            {
                cap.SetValue("ApplicationName", "SeeMD");
                cap.SetValue("ApplicationDescription", L.T("Lettore Markdown leggero"));
                using (var fa = cap.CreateSubKey("FileAssociations")) foreach (var e in Exts) fa.SetValue(e, ProgId);
            }
            using (var ra = Registry.CurrentUser.CreateSubKey(@"Software\RegisteredApplications")) ra.SetValue("SeeMD", @"Software\SeeMD\Capabilities");
            Native.SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        }

        public static void Unregister()
        {
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\" + ProgId, false); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\Applications\SeeMD.exe", false); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\SeeMD", false); } catch { }
            try { using (var ra = Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications", true)) if (ra != null) ra.DeleteValue("SeeMD", false); } catch { }
            foreach (var e in Exts)
            {
                try
                {
                    using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + e, true))
                    {
                        if (k == null) continue;
                        if ((k.GetValue("") as string) == ProgId) k.DeleteValue("", false);
                        using (var o = k.OpenSubKey("OpenWithProgids", true)) if (o != null) o.DeleteValue(ProgId, false);
                    }
                }
                catch { }
            }
            Native.SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
        }
    }

    static class Native
    {
        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public int dwFlags; }
        [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] public struct WINDOWPLACEMENT { public int length, flags, showCmd; public POINT ptMin, ptMax; public RECT rcNormal; }

        [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT wp);
        [DllImport("user32.dll")] public static extern bool SetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT wp);
        [DllImport("winmm.dll")] public static extern uint timeBeginPeriod(uint ms);
        [DllImport("winmm.dll")] public static extern uint timeEndPeriod(uint ms);

        [DllImport("user32.dll")] public static extern bool ReleaseCapture();
        [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
        [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO mi);
        [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
        [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int index);
        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] public static extern IntPtr SetWindowLongPtr(IntPtr h, int index, IntPtr value);
        [DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr process);
        [DllImport("shell32.dll")] public static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
    }
}
