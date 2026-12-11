; Inno Setup Script — WDTECH Fiscal Manager
; Pré-requisito: executar `npm run build` antes de compilar o instalador com ISCC.exe

#define MyAppName "WDTECH Fiscal Manager"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "WDTECH"
#define MyAppSubtitle "Inteligencia Tributaria Nacional"
#define MyAppLauncher "WDTECH-Fiscal-Manager.vbs"

[Setup]
AppId={{7E4B6A49-9B83-4F2A-A39D-81C19D8A2026}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\WDTECH Fiscal Manager
DefaultGroupName={#MyAppName}
PrivilegesRequired=lowest
OutputDir=..\release
OutputBaseFilename=WDTECH-Fiscal-Manager-Setup-1.0.0
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupIconFile=..\public\branding\wdtech-v2.ico

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na Área de Trabalho"; GroupDescription: "Atalhos:"

[Files]
Source: "..\dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\public\branding\wdtech-v2.ico"; DestDir: "{app}"; DestName: "wdtech-icon-v2.ico"; Flags: ignoreversion
Source: "..\server\*"; DestDir: "{app}\server"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\src\services\fiscal-reference.ts"; DestDir: "{app}\src\services"; Flags: ignoreversion
Source: "..\src\services\fiscal-local-core.js"; DestDir: "{app}\src\services"; Flags: ignoreversion
Source: "..\scripts\*"; DestDir: "{app}\scripts"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\WDTECH-Fiscal-Manager.vbs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\node_modules\postgres\*"; DestDir: "{app}\node_modules\postgres"; Flags: ignoreversion recursesubdirs createallsubdirs

#if DirExists("..\rtc-bundle")
Source: "..\rtc-bundle\*"; DestDir: "{app}\rtc-bundle"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif
#if FileExists("..\runtime\node.exe")
Source: "..\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; WorkingDir: "{app}"; IconFilename: "{app}\wdtech-icon-v2.ico"
Name: "{group}\Encerrar {#MyAppName}"; Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\scripts\stop-wdtech-fiscal.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\wdtech-icon-v2.ico"
Name: "{autodesktop}\{#MyAppName}"; Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; WorkingDir: "{app}"; IconFilename: "{app}\wdtech-icon-v2.ico"; Tasks: desktopicon

[Run]
Filename: "wscript.exe"; Parameters: """{app}\{#MyAppLauncher}"""; Description: "Abrir {#MyAppName}"; Flags: nowait postinstall skipifsilent
