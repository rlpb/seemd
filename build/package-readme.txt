SeeMD - Markdown reader and editor, portable copy for Windows
=============================================================

Run
  SeeMD.exe                 opens an empty window
  SeeMD.exe file.md         opens a file (a second file is handed to the running window)
  SeeMD.exe --register      makes SeeMD available for .md files for the current user (no admin rights).
                            Windows then asks once to confirm it as the default app: "Open with" > SeeMD > Always.
  SeeMD.exe --unregister    removes that registration

Portable copy
  The folder is self-contained: put it anywhere and keep its files together.
  Settings are kept in the "data" folder next to the program, so they travel with it.
  Without that folder (or where it cannot be written) SeeMD uses %LOCALAPPDATA%\SeeMD.
  If you move the folder, run SeeMD.exe --register again.
  The installer (SeeMD-<version>-windows-<arch>-setup.exe, from the same release) is the other way to get SeeMD.

Requirements
  Windows 11, or Windows 10 version 1809 or later.
  Microsoft Edge WebView2 Runtime: part of Windows 11 and of an up-to-date Windows 10.
  If it is missing SeeMD says so and offers the download page.

Language
  The interface follows the language of Windows; change it from the "..." menu > Settings > Language.

Licences of the included components: THIRD-PARTY-NOTICES.txt
