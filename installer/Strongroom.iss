#define AppName "Strongroom"
#define AppVersion "0.2.3"

[Setup]
AppId={{CFB2B34C-AC03-4FA3-B0B3-B5C38C4EE182}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Strongroom
AppPublisherURL=https://strongroom-community.mr-sharmaji-personal.workers.dev/
DefaultDirName={localappdata}\Programs\Strongroom
DefaultGroupName=Strongroom
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\Strongroom.exe
UninstallDisplayName=Strongroom
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
MinVersion=10.0
WizardStyle=modern dark polar includetitlebar
WizardSizePercent=135
WizardImageFile=branding\wizard.png
WizardSmallImageFile=branding\badge.png
DisableWelcomePage=no
AppComments=Local study guard with optional Chrome extension and community profile
SetupIconFile=..\desktop\Strongroom.Desktop\strongroom.ico
OutputDir=..\release
OutputBaseFilename=Strongroom-Setup-x64
Compression=lzma2
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoDescription=Strongroom Windows installer
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}

[Files]
Source: "..\release\Strongroom-Windows-x64-Cloud\*"; DestDir: "{app}"; Excludes: "*.pdb,*.xml"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "deps\MicrosoftEdgeWebView2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: not WebView2Present

[Icons]
Name: "{autoprograms}\Strongroom"; Filename: "{app}\Strongroom.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Strongroom"; Filename: "{app}\Strongroom.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Run]
Filename: "{tmp}\MicrosoftEdgeWebView2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing the Microsoft WebView2 Runtime..."; Flags: waituntilterminated; Check: not WebView2Present
Filename: "{app}\Strongroom.exe"; Description: "Launch Strongroom and set up Chrome"; Flags: nowait postinstall skipifsilent

[Messages]
WelcomeLabel1=Welcome to STRONGROOM
WelcomeLabel2=Install your personal focus instrument. The Windows guard runs locally; Chrome blocking needs one additional extension step in the app's Browser screen.
BeveledLabel=STRONGROOM / PERSONAL FOCUS INSTRUMENT

[Code]
const
  WebViewClientKey = 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function WebView2At(RootKey: Integer; SubKey: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(RootKey, SubKey, 'pv', Version) and
    (Version <> '') and (Version <> '0.0.0.0');
end;

function WebView2Present: Boolean;
begin
  Result := WebView2At(HKCU, WebViewClientKey) or WebView2At(HKLM32, WebViewClientKey);
end;
