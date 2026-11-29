; Zone Rush – Installationsprogramm (Modern UI)
Unicode true
!include "MUI2.nsh"
Name "Zone Rush"
OutFile "release\ZoneRush-Setup-1.2.0.exe"
InstallDir "$LOCALAPPDATA\Programs\Zone Rush"
InstallDirRegKey HKCU "Software\ZoneRush" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Zone Rush"

!define MUI_ICON "build\icon.ico"
!define MUI_UNICON "build\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "build\installerSidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "build\uninstallerSidebar.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "build\installerHeader.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Willkommen bei Zone Rush"
!define MUI_WELCOMEPAGE_TEXT "Dieses Programm installiert Zone Rush auf deinem Computer.$\r$\n$\r$\nLande auf der Insel, sammle Ausrüstung und bleib in der Zone.$\r$\n$\r$\nKlicke auf Weiter, um fortzufahren."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Zone Rush.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Zone Rush jetzt starten"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "release\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Deinstallieren.exe"
  CreateShortcut "$DESKTOP\Zone Rush.lnk" "$INSTDIR\Zone Rush.exe"
  CreateDirectory "$SMPROGRAMS\Zone Rush"
  CreateShortcut "$SMPROGRAMS\Zone Rush\Zone Rush.lnk" "$INSTDIR\Zone Rush.exe"
  CreateShortcut "$SMPROGRAMS\Zone Rush\Zone Rush deinstallieren.lnk" "$INSTDIR\Deinstallieren.exe"
  WriteRegStr HKCU "Software\ZoneRush" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZoneRush" "DisplayName" "Zone Rush"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZoneRush" "UninstallString" "$\"$INSTDIR\Deinstallieren.exe$\""
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZoneRush" "DisplayIcon" "$INSTDIR\Zone Rush.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZoneRush" "Publisher" "Zone Rush"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZoneRush" "DisplayVersion" "1.2.0"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Zone Rush.lnk"
  RMDir /r "$SMPROGRAMS\Zone Rush"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\ZoneRush"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\ZoneRush"
SectionEnd
