#ifndef AppVersion
  #error AppVersion must be passed to the Inno Setup compiler.
#endif
#ifndef SourceDir
  #error SourceDir must be passed to the Inno Setup compiler.
#endif
#ifndef OutputDir
  #error OutputDir must be passed to the Inno Setup compiler.
#endif

[Setup]
AppId={{7A8D44D8-7A72-4C5C-A36F-66796D8B9B0A}
AppName=Atalaia
AppVersion={#AppVersion}
AppPublisher=iJonaLee
AppPublisherURL=https://github.com/iJonaLee/Atalaia
DefaultDirName={localappdata}\Programs\Atalaia
DefaultGroupName=Atalaia
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
OutputDir={#OutputDir}
OutputBaseFilename=Atalaia-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=Atalaia

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na area de trabalho"; GroupDescription: "Atalhos adicionais:"; Flags: unchecked

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
Type: files; Name: "{app}\Atalaia.bat"
Type: files; Name: "{app}\Atalaia-servidor-teste.bat"
Type: files; Name: "{app}\scripts\windows\parar.bat"
Type: files; Name: "{app}\scripts\windows\liberar-firewall.bat"

[Icons]
Name: "{autoprograms}\Atalaia"; Filename: "{app}\Atalaia-Desktop\Atalaia-Desktop.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Atalaia"; Filename: "{app}\Atalaia-Desktop\Atalaia-Desktop.exe"; WorkingDir: "{app}"; Tasks: desktopicon
