SeeMD - Markdown reader and editor for Windows
=============================================

Run
  SeeMD.exe                 opens an empty window
  SeeMD.exe file.md         opens a file (a second file is handed to the running window)
  SeeMD.exe --register      makes SeeMD available for .md files for the current user (no admin rights).
                            Windows then asks once to confirm it as the default app: "Open with" > SeeMD > Always.
  SeeMD.exe --unregister    removes that registration

Portable copy (the .zip)
  The folder is self-contained: put it anywhere and keep its files together.
  Settings are kept in the "data" folder next to the program, so they travel with it.
  Without that folder (or where it cannot be written) SeeMD uses %LOCALAPPDATA%\SeeMD.
  If you move the folder, run SeeMD.exe --register again.

Installed copy (the setup program)
  Installed for the current user in %LOCALAPPDATA%\Programs\SeeMD, without administrator rights.
  Settings are kept per user in %LOCALAPPDATA%\SeeMD.
  Remove it from Windows Settings > Apps > Installed apps, or with Uninstall.exe in the program's folder.

Requirements
  Windows 11, or Windows 10 version 1809 or later, 64-bit.
  Microsoft Edge WebView2 Runtime: part of Windows 11; on Windows 10 it is normally installed together with Edge.
  If it is missing SeeMD says so and offers the download page.
  .NET Framework 4.7.2 or later: part of Windows 10 1803+ and Windows 11.

Language
  The interface follows the language of Windows; change it from the "..." menu > Settings > Language.

Licences of the included components: THIRD-PARTY-NOTICES.txt
