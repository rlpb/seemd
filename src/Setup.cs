// SeeMD Setup - installs SeeMD for the current user (no administrator rights) and removes it again.
// One source, two programs (see package.ps1):
//   SeeMD-<version>-windows-x64-setup.exe   this file + the program files as an embedded zip (the "payload" resource)
//   Uninstall.exe                           this file alone; it travels inside the payload
// Built with the C# 5 compiler that ships with Windows, like SeeMD itself.
//
// What an installation is: the files of the payload in %LOCALAPPDATA%\Programs\SeeMD (their list in install-files.txt),
// a Start menu shortcut, the entry under "Installed apps", and - if asked - the .md association (SeeMD.exe --register).
// Removal deletes exactly the files of that list, so it never takes anything it did not put there.
//
// Switches:  /S or --silent   no window (exit code 0 = done, 1 = failed, 2 = SeeMD is running with something unsaved)
//            --dir=<folder>   install somewhere else
//            --no-assoc       do not register SeeMD for Markdown files      --desktop   also a desktop shortcut
//            --purge          (removal) delete the settings too
//            --shot=<png> --page=<install|update|done|failed|uninstall|removed>   draw one page into a picture (layout checks)

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace SeeMDSetup
{
    static class Program
    {
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SeeMD";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string OpenCommandKey = @"Software\Classes\SeeMD.Markdown\shell\open\command";
        const string Manifest = "install-files.txt";
        const string Top = "SeeMD/"; // the one folder inside the payload

        public static string Version { get { return Application.ProductVersion; } }
        public static string DefaultDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "SeeMD"); } }

        // Same rule as the program (DataPath in SeeMD.cs), without the portable case: an installed copy has no "data" folder.
        public static string DataDir
        {
            get
            {
                var d = Environment.GetEnvironmentVariable("SEEMD_DATA");
                return !string.IsNullOrEmpty(d) ? d : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SeeMD");
            }
        }

        static Stream Payload() { return Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"); }

        [STAThread]
        static int Main(string[] args)
        {
            bool silent = false, assoc = true, desktop = false, purge = false;
            string dir = null, from = null, shot = null, page = null;
            foreach (var a in args)
            {
                if (a == "/S" || a == "/s" || a == "--silent") silent = true;
                else if (a == "--no-assoc") assoc = false;
                else if (a == "--desktop") desktop = true;
                else if (a == "--purge") purge = true;
                else if (a.StartsWith("--dir=")) dir = a.Substring(6).Trim('"');
                else if (a.StartsWith("--uninstall-from=")) from = a.Substring(17).Trim('"');
                else if (a.StartsWith("--shot=")) shot = a.Substring(7).Trim('"');
                else if (a.StartsWith("--page=")) page = a.Substring(7);
            }
            try { SetProcessDpiAwarenessContext(new IntPtr(-2)); } catch { try { SetProcessDPIAware(); } catch { } } // system aware: plain dialogs
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool installer;
            using (var p = Payload()) installer = p != null;
            var self = Application.ExecutablePath;
            var here = Path.GetDirectoryName(self);

            if (shot != null) return Dialog.Shot(shot, page ?? (installer ? "install" : "uninstall"), installer);

            if (installer)
            {
                L.LoadFromPayload();
                try { dir = Path.GetFullPath(string.IsNullOrEmpty(dir) ? InstalledDir() ?? DefaultDir : dir); }
                catch { dir = DefaultDir; }
                if (silent)
                {
                    string error;
                    return Install(dir, assoc, desktop, true, null, out error);
                }
                using (var d = new Dialog(true)) { d.Dir = dir; d.ShowPage(InstalledVersion() != null ? "update" : "install"); Application.Run(d); return d.Result; }
            }

            // Removal, second half: this is the copy in the temporary folder, free to delete the installation.
            if (from != null)
            {
                L.LoadFromFolder(from);
                string error;
                int code = Uninstall(from, purge, silent, out error);
                if (!silent)
                    using (var d = new Dialog(false)) { d.Error = error; d.ShowPage(code == 0 ? "removed" : "unfailed"); Application.Run(d); }
                DeleteSelfLater(self);
                return code;
            }

            // Removal, first half: ask, then hand over to a copy outside the folder that is about to go.
            L.LoadFromFolder(here);
            if (!silent)
            {
                using (var d = new Dialog(false))
                {
                    d.ShowPage("uninstall");
                    Application.Run(d);
                    if (d.Result != 0) return 2;
                    purge = d.Purge;
                }
            }
            try
            {
                var tmp = Path.Combine(Path.GetTempPath(), "SeeMD-uninstall-" + Process.GetCurrentProcess().Id + ".exe");
                File.Copy(self, tmp, true);
                var psi = new ProcessStartInfo(tmp, "\"--uninstall-from=" + here + "\"" + (purge ? " --purge" : "") + (silent ? " /S" : ""));
                psi.UseShellExecute = false;
                psi.WorkingDirectory = Path.GetTempPath();
                Process.Start(psi);
                return 0;
            }
            catch (Exception e)
            {
                if (!silent) MessageBox.Show(e.Message, L.T("Disinstallazione di SeeMD"), MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        // ---------------------------------------------------------------- what is installed now

        static string UninstallValue(string name)
        {
            try { using (var k = Registry.CurrentUser.OpenSubKey(UninstallKey)) return k == null ? null : k.GetValue(name) as string; }
            catch { return null; }
        }
        public static string InstalledVersion() { return UninstallValue("DisplayVersion"); }
        static string InstalledDir()
        {
            var d = UninstallValue("InstallLocation");
            return !string.IsNullOrEmpty(d) && File.Exists(Path.Combine(d, "SeeMD.exe")) ? d : null;
        }

        static bool Inside(string path, string dir)
        {
            if (string.IsNullOrEmpty(path)) return false;
            var root = dir.TrimEnd('\\') + "\\";
            return path.Trim().Trim('"').StartsWith(root, StringComparison.OrdinalIgnoreCase) || path.IndexOf("\"" + root, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        // ---------------------------------------------------------------- install

        public static int Install(string dir, bool assoc, bool desktop, bool silent, IWin32Window owner, out string error)
        {
            error = null;
            try
            {
                var exe = Path.Combine(dir, "SeeMD.exe");
                bool known = File.Exists(exe) || File.Exists(Path.Combine(dir, Manifest));
                if (Directory.Exists(dir) && !known && Directory.EnumerateFileSystemEntries(dir).Any())
                {
                    error = L.T("La cartella non è vuota: {0}", dir);
                    return 1;
                }
                if (!StopRunning(exe, silent, owner)) { error = L.T("Chiudi SeeMD per continuare."); return 2; }
                Directory.CreateDirectory(dir);
                RemoveFiles(dir); // an older version leaves nothing behind

                var root = dir.TrimEnd('\\') + "\\";
                var files = new List<string>();
                long bytes = 0;
                using (var p = Payload())
                using (var zip = new ZipArchive(p, ZipArchiveMode.Read))
                {
                    foreach (var entry in zip.Entries)
                    {
                        var name = entry.FullName.Replace('\\', '/');
                        if (!name.StartsWith(Top) || name.EndsWith("/")) continue;
                        var rel = name.Substring(Top.Length).Replace('/', '\\');
                        var dest = Path.GetFullPath(Path.Combine(dir, rel));
                        if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue; // never outside the folder
                        Directory.CreateDirectory(Path.GetDirectoryName(dest));
                        Retry(() =>
                        {
                            using (var s = entry.Open())
                            using (var f = File.Create(dest)) s.CopyTo(f);
                        });
                        try { File.SetLastWriteTime(dest, entry.LastWriteTime.DateTime); } catch { }
                        files.Add(rel);
                        bytes += entry.Length;
                    }
                }
                File.WriteAllLines(Path.Combine(dir, Manifest), files.ToArray(), Encoding.UTF8);

                using (var k = Registry.CurrentUser.CreateSubKey(UninstallKey))
                {
                    var un = Path.Combine(dir, "Uninstall.exe");
                    k.SetValue("DisplayName", "SeeMD");
                    k.SetValue("DisplayVersion", Version);
                    k.SetValue("DisplayIcon", exe);
                    k.SetValue("InstallLocation", dir);
                    k.SetValue("UninstallString", "\"" + un + "\"");
                    k.SetValue("QuietUninstallString", "\"" + un + "\" /S");
                    k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                    k.SetValue("EstimatedSize", (int)(bytes / 1024), RegistryValueKind.DWord);
                    k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                }
                Shortcut.Create(StartMenuLink, exe, dir);
                if (desktop) Shortcut.Create(DesktopLink, exe, dir);
                if (assoc) RunAndWait(exe, "--register");
                return 0;
            }
            catch (Exception e) { error = e.Message; return 1; }
        }

        static string StartMenuLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "SeeMD.lnk"); } }
        static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "SeeMD.lnk"); } }

        // ---------------------------------------------------------------- remove

        static int Uninstall(string dir, bool purge, bool silent, out string error)
        {
            error = null;
            try
            {
                var exe = Path.Combine(dir, "SeeMD.exe");
                if (!StopRunning(exe, silent, null)) { error = L.T("Chiudi SeeMD per continuare."); return 2; }
                // only what belongs to this copy: another SeeMD (a portable one, a development build) may own the rest
                string cmd = null, run = null;
                try { using (var k = Registry.CurrentUser.OpenSubKey(OpenCommandKey)) cmd = k == null ? null : k.GetValue("") as string; } catch { }
                if (Inside(cmd, dir) && File.Exists(exe)) RunAndWait(exe, "--unregister");
                try
                {
                    using (var k = Registry.CurrentUser.OpenSubKey(RunKey, true))
                    {
                        run = k == null ? null : k.GetValue("SeeMD") as string;
                        if (Inside(run, dir)) k.DeleteValue("SeeMD", false);
                    }
                }
                catch { }
                foreach (var link in new[] { StartMenuLink, DesktopLink })
                    try { if (File.Exists(link) && Inside(Shortcut.Target(link), dir)) File.Delete(link); } catch { }
                RemoveFiles(dir);
                try { Directory.Delete(dir); } catch { } // only if nothing else is in it
                if (string.Equals(UninstallValue("InstallLocation"), dir, StringComparison.OrdinalIgnoreCase) || InstalledDir() == null)
                    try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
                if (purge)
                {
                    var data = DataDir;
                    // a folder that looks like a SeeMD profile, nothing else
                    if (Directory.Exists(data) && (File.Exists(Path.Combine(data, "window.ini")) || Directory.Exists(Path.Combine(data, "WebView2"))))
                        Retry(() => Directory.Delete(data, true));
                }
                if (File.Exists(exe)) { error = L.T("Chiudi SeeMD per continuare."); return 1; }
                return 0;
            }
            catch (Exception e) { error = e.Message; return 1; }
        }

        // Deletes the files listed at installation time, then the folders they leave empty.
        static void RemoveFiles(string dir)
        {
            var list = Path.Combine(dir, Manifest);
            if (!File.Exists(list)) return;
            var root = dir.TrimEnd('\\') + "\\";
            var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var rel in File.ReadAllLines(list, Encoding.UTF8))
            {
                if (rel.Trim().Length == 0) continue;
                string path;
                try { path = Path.GetFullPath(Path.Combine(dir, rel)); } catch { continue; }
                if (!path.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                if (File.Exists(path)) Retry(() => { File.SetAttributes(path, FileAttributes.Normal); File.Delete(path); });
                for (var f = Path.GetDirectoryName(path); f != null && f.Length > root.Length; f = Path.GetDirectoryName(f)) folders.Add(f);
            }
            File.Delete(list);
            foreach (var f in folders.OrderByDescending(x => x.Length))
                try { Directory.Delete(f); } catch { }
        }

        // ---------------------------------------------------------------- helpers

        static void Retry(Action a)
        {
            for (int i = 0; ; i++)
            {
                try { a(); return; }
                catch (Exception) { if (i >= 9) throw; Thread.Sleep(200); }
            }
        }

        static void RunAndWait(string exe, string arg)
        {
            try
            {
                var psi = new ProcessStartInfo(exe, arg);
                psi.UseShellExecute = false;
                using (var p = Process.Start(psi)) p.WaitForExit(20000);
            }
            catch { }
        }

        static List<Process> Running(string exe)
        {
            var list = new List<Process>();
            foreach (var p in Process.GetProcessesByName("SeeMD"))
            {
                try { if (string.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) { list.Add(p); continue; } }
                catch { }
                p.Dispose();
            }
            return list;
        }

        // A window is asked to close (it saves, or asks about what it cannot save); a copy that only waits in the background is stopped.
        static bool StopRunning(string exe, bool silent, IWin32Window owner)
        {
            for (;;)
            {
                var ps = Running(exe);
                if (ps.Count == 0) return true;
                foreach (var p in ps) try { if (p.MainWindowHandle != IntPtr.Zero) p.CloseMainWindow(); } catch { }
                bool windows = true;
                for (int i = 0; i < 25 && windows; i++)
                {
                    Thread.Sleep(200);
                    windows = false;
                    foreach (var p in ps) try { p.Refresh(); if (!p.HasExited && p.MainWindowHandle != IntPtr.Zero) windows = true; } catch { }
                }
                if (windows)
                {
                    if (silent) return false;
                    if (MessageBox.Show(owner, L.T("Chiudi SeeMD per continuare."), "SeeMD", MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) != DialogResult.Retry) return false;
                    continue;
                }
                foreach (var p in ps) try { if (!p.HasExited) { p.Kill(); p.WaitForExit(5000); } } catch { }
                Thread.Sleep(300);
            }
        }

        // The copy in the temporary folder cannot delete itself while it runs: a hidden command does it a moment later.
        static void DeleteSelfLater(string self)
        {
            try
            {
                var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), "/c ping -n 3 127.0.0.1 >nul & del /f /q \"" + self + "\"");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WorkingDirectory = Environment.SystemDirectory;
                Process.Start(psi);
            }
            catch { }
        }

        [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    }

    // The interface texts: Italian in the source, translated by the same web\i18n\<code>.json files the program uses.
    static class L
    {
        static readonly string[] Codes = { "it", "en", "es", "fr", "de", "pt", "nl", "pl", "tr", "ru", "ar", "hi", "zh-Hans", "zh-Hant", "ja", "ko" };
        public static string Code = "it";
        static Dictionary<string, string> dict;

        // The language chosen in SeeMD if it was used before, otherwise the one Windows is shown in; English when that one is not available.
        static string Resolve()
        {
            try
            {
                var ini = Path.Combine(Program.DataDir, "window.ini");
                if (File.Exists(ini))
                    foreach (var line in File.ReadAllLines(ini))
                        if (line.StartsWith("lang="))
                            foreach (var c in Codes) if (string.Equals(c, line.Substring(5).Trim(), StringComparison.OrdinalIgnoreCase)) return c;
            }
            catch { }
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

        static void Parse(string json)
        {
            var js = new JavaScriptSerializer();
            js.MaxJsonLength = int.MaxValue;
            dict = js.Deserialize<Dictionary<string, string>>(json);
        }

        public static void LoadFromPayload()
        {
            Code = Resolve();
            if (Code == "it") return;
            try
            {
                using (var p = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                using (var zip = new ZipArchive(p, ZipArchiveMode.Read))
                    foreach (var e in zip.Entries)
                        if (e.FullName.Replace('\\', '/') == "SeeMD/web/i18n/" + Code + ".json")
                            using (var r = new StreamReader(e.Open(), Encoding.UTF8)) { Parse(r.ReadToEnd()); return; }
                Code = "it";
            }
            catch { dict = null; Code = "it"; }
        }

        public static void LoadFromFolder(string dir)
        {
            Code = Resolve();
            if (Code == "it") return;
            try { Parse(File.ReadAllText(Path.Combine(dir, "web", "i18n", Code + ".json"), Encoding.UTF8)); }
            catch { dict = null; Code = "it"; }
        }

        public static string T(string s) { string r; return dict != null && dict.TryGetValue(s, out r) && !string.IsNullOrEmpty(r) ? r : s; }
        public static string T(string s, params object[] a) { try { return string.Format(T(s), a); } catch { return string.Format(s, a); } }
    }

    // One small window for every step: a picture, a heading, a sentence, at most two choices, the buttons.
    sealed class Dialog : Form
    {
        public int Result = 2;       // 0 = done, 1 = failed, 2 = closed without doing anything
        public string Dir, Error;
        public bool Purge;
        readonly bool installer;
        readonly float k;            // pixels per layout unit (96 dpi = 1)
        string page;
        readonly Font headFont, textFont;
        readonly Icon icon;
        readonly Image picture; // the application icon, large (the "icon" resource)
        CheckBox first, second;
        Button primary;
        int barTop;

        int S(int n) { return (int)Math.Round(n * k); }

        public Dialog(bool installer)
        {
            this.installer = installer;
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) k = g.DpiX / 96f;
            AutoScaleMode = AutoScaleMode.None;
            textFont = new Font("Segoe UI", 9f);
            headFont = new Font("Segoe UI Semibold", 13f);
            Font = textFont;
            Text = installer ? L.T("Installazione di SeeMD") : L.T("Disinstallazione di SeeMD");
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = SystemColors.Window;
            ForeColor = SystemColors.WindowText;
            try { icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); Icon = icon; } catch { }
            try { using (var st = Assembly.GetExecutingAssembly().GetManifestResourceStream("icon")) if (st != null) picture = Image.FromStream(st); } catch { }
            SetStyle(ControlStyles.ResizeRedraw | ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint, true);
        }

        Label Text_(string text, Font font, Color color, int x, ref int y, int width)
        {
            var l = new Label();
            l.Text = text;
            l.Font = font;
            l.ForeColor = color;
            l.UseMnemonic = false;
            l.BackColor = Color.Transparent;
            if (L.Code == "ar") l.RightToLeft = RightToLeft.Yes;
            var size = TextRenderer.MeasureText(text, font, new Size(width, 10000), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl);
            l.SetBounds(x, y, width, size.Height + S(2));
            y += l.Height;
            Controls.Add(l);
            return l;
        }

        CheckBox Check(string text, bool on, int x, ref int y, int width)
        {
            var c = new CheckBox();
            c.Text = text;
            c.Checked = on;
            c.UseMnemonic = false;
            c.CheckAlign = ContentAlignment.TopLeft;
            c.TextAlign = ContentAlignment.TopLeft;
            c.BackColor = Color.Transparent;
            if (L.Code == "ar") { c.RightToLeft = RightToLeft.Yes; c.CheckAlign = ContentAlignment.TopRight; c.TextAlign = ContentAlignment.TopRight; }
            var size = TextRenderer.MeasureText(text, textFont, new Size(width - S(22), 10000), TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl);
            c.SetBounds(x, y, width, Math.Max(S(20), size.Height + S(4)));
            y += c.Height + S(4);
            Controls.Add(c);
            return c;
        }

        Button Btn(string text, EventHandler click)
        {
            var b = new Button();
            b.Text = text;
            b.UseMnemonic = false;
            b.FlatStyle = FlatStyle.System;
            var w = TextRenderer.MeasureText(text, textFont).Width + S(28);
            b.Size = new Size(Math.Max(S(92), w), S(28));
            b.Click += click;
            Controls.Add(b);
            return b;
        }

        public void ShowPage(string name)
        {
            page = name;
            SuspendLayout();
            foreach (Control c in Controls.Cast<Control>().ToArray()) { Controls.Remove(c); c.Dispose(); }
            first = second = null;
            int width = S(468), left = S(92), right = S(28);
            int text = width - left - right;
            int y = S(26);
            var grey = SystemColors.GrayText;
            Button other = null;
            EventHandler close = (s, e) => Close();

            if (name == "install" || name == "update")
            {
                Text_("SeeMD " + Program.Version, headFont, ForeColor, left, ref y, text);
                y += S(6);
                var old = Program.InstalledVersion();
                Text_(name == "update"
                    ? L.T("È già installata la versione {0}: viene sostituita. Le impostazioni restano.", old ?? Program.Version)
                    : L.T("SeeMD viene installato per l’utente corrente, senza diritti di amministratore."), textFont, grey, left, ref y, text);
                y += S(16);
                first = Check(L.T("Apri i file Markdown con SeeMD"), true, left, ref y, text);
                second = Check(L.T("Aggiungi un collegamento sul desktop"), false, left, ref y, text);
                primary = Btn(name == "update" ? L.T("Aggiorna") : L.T("Installa"), (s, e) => DoInstall());
                other = Btn(L.T("Annulla"), close);
            }
            else if (name == "done")
            {
                Text_(L.T("SeeMD è installato"), headFont, ForeColor, left, ref y, text);
                y += S(6);
                Text_(L.T("Lo trovi nel menu Start."), textFont, grey, left, ref y, text);
                if (assocDone)
                {
                    y += S(8);
                    Text_(L.T("Al primo file .md Windows può chiedere con quale app aprirlo: scegli SeeMD e «Sempre»."), textFont, grey, left, ref y, text);
                }
                y += S(12);
                primary = Btn(L.T("Apri SeeMD"), (s, e) =>
                {
                    try { Process.Start(new ProcessStartInfo(Path.Combine(Dir, "SeeMD.exe")) { UseShellExecute = false, WorkingDirectory = Dir }); } catch { }
                    Close();
                });
                other = Btn(L.T("Chiudi"), close);
            }
            else if (name == "uninstall")
            {
                Text_(L.T("Rimuovere SeeMD?"), headFont, ForeColor, left, ref y, text);
                y += S(6);
                Text_(L.T("Il programma viene rimosso da questo computer. I tuoi documenti non vengono toccati."), textFont, grey, left, ref y, text);
                y += S(16);
                first = Check(L.T("Elimina anche le impostazioni"), false, left, ref y, text);
                primary = Btn(L.T("Disinstalla"), (s, e) => { Purge = first.Checked; Result = 0; Close(); });
                other = Btn(L.T("Annulla"), close);
            }
            else if (name == "removed")
            {
                Text_(L.T("SeeMD è stato rimosso"), headFont, ForeColor, left, ref y, text);
                y += S(12);
                primary = Btn(L.T("Chiudi"), close);
            }
            else // failed (installation) or unfailed (removal)
            {
                Text_(name == "failed" ? L.T("Installazione non riuscita") : L.T("Disinstallazione non riuscita"), headFont, ForeColor, left, ref y, text);
                y += S(6);
                Text_(string.IsNullOrEmpty(Error) ? "" : Error, textFont, grey, left, ref y, text);
                y += S(12);
                primary = Btn(L.T("Chiudi"), close);
            }

            barTop = Math.Max(y + S(14), S(26 + 48 + 26));
            int bar = S(52), by = barTop + (bar - primary.Height) / 2, x = width - S(20);
            if (other != null) { other.Location = new Point(x - other.Width, by); x = other.Left - S(8); }
            primary.Location = new Point(x - primary.Width, by);
            primary.TabIndex = 0;
            if (other != null) { other.TabIndex = 1; CancelButton = other; } else CancelButton = primary;
            AcceptButton = primary;
            ClientSize = new Size(width, barTop + bar);
            ResumeLayout();
            ActiveControl = primary;
            Invalidate();
        }

        bool assocDone;

        void DoInstall()
        {
            Cursor = Cursors.WaitCursor;
            primary.Enabled = false;
            Update();
            string error;
            assocDone = first.Checked;
            int code = Program.Install(Dir, first.Checked, second.Checked, false, this, out error);
            Cursor = Cursors.Default;
            if (code == 2) { primary.Enabled = true; return; } // SeeMD still open: the user said "cancel" to the request to close it
            Result = code;
            Error = error;
            ShowPage(code == 0 ? "done" : "failed");
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var g = e.Graphics;
            using (var b = new SolidBrush(SystemColors.Control)) g.FillRectangle(b, 0, barTop, ClientSize.Width, ClientSize.Height - barTop);
            using (var p = new Pen(SystemColors.ControlLight)) g.DrawLine(p, 0, barTop, ClientSize.Width, barTop);
            var box = new Rectangle(S(26), S(24), S(48), S(48));
            if (picture != null)
            {
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                g.DrawImage(picture, box);
            }
            else if (icon != null) g.DrawIcon(icon, box);
        }

        // Layout check: one page drawn into a picture, nothing installed, nothing shown on screen.
        public static int Shot(string file, string page, bool installer)
        {
            try
            {
                if (installer) L.LoadFromPayload(); else L.LoadFromFolder(Path.GetDirectoryName(Application.ExecutablePath));
                using (var d = new Dialog(installer))
                {
                    d.Dir = Program.DefaultDir;
                    d.assocDone = true;
                    d.Error = "Accesso al percorso negato.";
                    d.ShowPage(page);
                    d.StartPosition = FormStartPosition.Manual;
                    d.Location = new Point(-30000, -30000);
                    d.ShowInTaskbar = false;
                    d.Show();
                    Application.DoEvents();
                    using (var whole = new Bitmap(d.Width, d.Height))
                    {
                        d.DrawToBitmap(whole, new Rectangle(0, 0, d.Width, d.Height));
                        var origin = d.PointToScreen(Point.Empty);
                        var client = new Rectangle(origin.X - d.Left, origin.Y - d.Top, d.ClientSize.Width, d.ClientSize.Height);
                        using (var part = whole.Clone(client, PixelFormat.Format32bppArgb)) part.Save(file, ImageFormat.Png);
                    }
                    d.Close();
                }
                return 0;
            }
            catch (Exception e) { try { File.WriteAllText(file + ".txt", e.ToString()); } catch { } return 1; }
        }
    }

    // Shortcut files, through the shell's own interface.
    static class Shortcut
    {
        [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
        interface IShellLinkW
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, IntPtr data, int flags);
            void GetIDList(out IntPtr pidl);
            void SetIDList(IntPtr pidl);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int max);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
            void GetHotkey(out short hotkey);
            void SetHotkey(short hotkey);
            void GetShowCmd(out int show);
            void SetShowCmd(int show);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int max, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, int reserved);
            void Resolve(IntPtr hwnd, int flags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
        }

        public static void Create(string link, string target, string dir)
        {
            var o = new ShellLink();
            try
            {
                var l = (IShellLinkW)o;
                l.SetPath(target);
                l.SetWorkingDirectory(dir);
                l.SetIconLocation(target, 0);
                l.SetDescription(L.T("Lettore Markdown leggero"));
                Directory.CreateDirectory(Path.GetDirectoryName(link));
                ((IPersistFile)o).Save(link, false);
            }
            finally { Marshal.ReleaseComObject(o); }
        }

        public static string Target(string link)
        {
            var o = new ShellLink();
            try
            {
                ((IPersistFile)o).Load(link, 0);
                var sb = new StringBuilder(1024);
                ((IShellLinkW)o).GetPath(sb, sb.Capacity, IntPtr.Zero, 4 /* raw path, no resolving */);
                return sb.ToString();
            }
            catch { return null; }
            finally { Marshal.ReleaseComObject(o); }
        }
    }
}
