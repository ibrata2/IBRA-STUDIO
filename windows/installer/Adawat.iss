; IBRA STUDIO (based on Adawat by Motalim, GPL v3) for Windows: a per-user installer (no administrator rights), in Arabic or English.
; Built by windows/tools/build-installer.sh, which publishes the app and passes:
;   /DArch=arm64|x64  /DSource=<published folder>  /DAppVersion=1.0.0

#ifndef Arch
  #define Arch "arm64"
#endif
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef Source
  #define Source "..\build\publish\app-" + Arch
#endif

[Setup]
AppId={{5B1F7A3C-9E24-4D0B-8A6F-2C3E7D10B5A9}
AppName=IBRA STUDIO
AppVersion={#AppVersion}
AppVerName=IBRA STUDIO {#AppVersion}
AppPublisher=Ibrahim Rosem
AppPublisherURL=https://github.com/ibrata2/ibra-studio
AppSupportURL=https://github.com/ibrata2/ibra-studio/issues
AppUpdatesURL=https://github.com/ibrata2/ibra-studio/releases
AppCopyright=IBRA STUDIO · Ibrahim Rosem · based on Adawat by Motalim · GPL v3
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\IBRA STUDIO
UsePreviousAppDir=no
DefaultGroupName=IBRA STUDIO
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
; No license page: the GPL needs no acceptance to install or use; LICENSE.txt is installed with the app.
SetupIconFile=..\assets\Adawat.ico
WizardImageFile=wizard-side-100.bmp,wizard-side-150.bmp,wizard-side-200.bmp
WizardSmallImageFile=wizard-corner-100.bmp,wizard-corner-150.bmp,wizard-corner-200.bmp
UninstallDisplayIcon={app}\IBRAStudio.exe
UninstallDisplayName=IBRA STUDIO
OutputDir=..\build\installer
; A fixed name keeps the "latest release" download links valid from one version to the next.
OutputBaseFilename=IBRA-STUDIO-Setup-{#Arch}
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes
WizardStyle=modern
ShowLanguageDialog=auto
LanguageDetectionMethod=none
MinVersion=10.0.17763
; A running Adawat locks its files; PrepareToInstall below closes it before anything is copied.
CloseApplications=no
#if Arch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif

[Languages]
Name: "ar"; MessagesFile: "compiler:Languages\Arabic.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
en.StartWithWindows=Start IBRA STUDIO when Windows starts
ar.StartWithWindows=تشغيل IBRA STUDIO مع بدء Windows
en.DesktopIcon=Create a desktop shortcut
ar.DesktopIcon=إنشاء اختصار على سطح المكتب
en.Extras=Options:
ar.Extras=خيارات:
en.Launch=Start IBRA STUDIO
ar.Launch=تشغيل IBRA STUDIO

[Tasks]
Name: "startup"; Description: "{cm:StartWithWindows}"; GroupDescription: "{cm:Extras}"
Name: "desktopicon"; Description: "{cm:DesktopIcon}"; GroupDescription: "{cm:Extras}"

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Excludes: "*.pdb,Microsoft.Web.WebView2.*.xml"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\..\THIRD-PARTY-NOTICES.md"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; IBRA Adawat, the earlier name of this app: its folder and shortcuts.
Type: filesandordirs; Name: "{autopf}\IBRA Adawat"
Type: files; Name: "{autodesktop}\IBRA أدوات.lnk"
Type: files; Name: "{autoprograms}\IBRA أدوات.lnk"
; Files from an earlier version that this one no longer ships.
Type: filesandordirs; Name: "{app}\ar"
Type: files; Name: "{app}\*.pdb"
Type: files; Name: "{app}\Microsoft.Web.WebView2.*.xml"

[Icons]
Name: "{autoprograms}\IBRA STUDIO"; Filename: "{app}\IBRAStudio.exe"
Name: "{autodesktop}\IBRA STUDIO"; Filename: "{app}\IBRAStudio.exe"; Tasks: desktopicon

[Registry]
; Entries of IBRA Adawat, the earlier name.
Root: HKCU; Subkey: "Software\Classes\*\shell\IbraAdawat"; Flags: deletekey
Root: HKCU; Subkey: "Software\Classes\Directory\shell\IbraAdawat"; Flags: deletekey
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "IbraAdawat"; Flags: deletevalue
; The same value the app's own "Start Adawat when Windows starts" setting writes.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "IBRAStudio"; ValueData: """{app}\IBRAStudio.exe"" --background"; Tasks: startup; Flags: uninsdeletevalue

; Right-click menu for files and folders (the app also refreshes these each time it starts).
Root: HKCU; Subkey: "Software\Classes\*\shell\IBRAStudio"; ValueType: string; ValueName: "MUIVerb"; ValueData: "IBRA STUDIO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\*\shell\IBRAStudio"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\IBRAStudio.exe"",0"
Root: HKCU; Subkey: "Software\Classes\*\shell\IBRAStudio"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\*\shell\IBRAStudio\command"; ValueType: string; ValueName: ""; ValueData: """{app}\IBRAStudio.exe"" --open ""%1"""
Root: HKCU; Subkey: "Software\Classes\Directory\shell\IBRAStudio"; ValueType: string; ValueName: "MUIVerb"; ValueData: "IBRA STUDIO"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\shell\IBRAStudio"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\IBRAStudio.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Directory\shell\IBRAStudio"; ValueType: string; ValueName: "MultiSelectModel"; ValueData: "Player"
Root: HKCU; Subkey: "Software\Classes\Directory\shell\IBRAStudio\command"; ValueType: string; ValueName: ""; ValueData: """{app}\IBRAStudio.exe"" --open ""%1"""

[Run]
Filename: "{app}\IBRAStudio.exe"; Description: "{cm:Launch}"; Flags: nowait postinstall skipifsilent
; An update from inside IBRA STUDIO runs this installer silently; start IBRA STUDIO again when it is done.
Filename: "{app}\IBRAStudio.exe"; Flags: nowait; Check: WizardSilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/im IBRAStudio.exe /f"; Flags: runhidden; RunOnceId: "StopIBRAStudio"

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
{ Closes a running Adawat (and its command line) so every file can be replaced; it holds no unsaved work. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /im IBRAStudio.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /im IbraAdawat.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /im ibmc-cli.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(500);
  Result := '';
end;

{ A first install in Arabic starts the app in Arabic too; later installs keep the language chosen in Settings. }
procedure CurStepChanged(CurStep: TSetupStep);
var
  Folder: String;
begin
  if CurStep = ssPostInstall then
  begin
    Folder := ExpandConstant('{userappdata}\IBRA STUDIO');
    { Settings and downloaded models of IBRA Adawat, the earlier name, move over. }
    if (not DirExists(Folder)) and DirExists(ExpandConstant('{userappdata}\IbraAdawat')) then
      RenameFile(ExpandConstant('{userappdata}\IbraAdawat'), Folder);
    if not FileExists(Folder + '\settings.json') then
    begin
      ForceDirectories(Folder);
      SaveStringToFile(Folder + '\settings.json', '{"Language":"' + ActiveLanguage + '"}', False);
    end;
  end;
end;
