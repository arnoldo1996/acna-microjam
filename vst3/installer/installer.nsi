; ACNA MICROJAM - Windows x64 installer (NSIS 3)
; Build with:  makensis installer.nsi   (run from the installer folder)
; Requires a completed Release build and build\package staging.

Unicode true
!include "MUI2.nsh"
!define MUI_ICON "..\Assets\acna-audio.ico"
!define MUI_UNICON "..\Assets\acna-audio.ico"
!include "FileFunc.nsh"

!define PRODUCT_NAME          "ACNA MICROJAM"
!define PRODUCT_VERSION       "0.1.0"
!define PRODUCT_PUBLISHER     "ACNA Audio"
!define PRODUCT_WEB_SITE      "https://acna.audio"
!define PRODUCT_EXE           "ACNA MICROJAM.exe"
!define VST3_BUNDLE           "ACNA MICROJAM.vst3"
!define UNINSTALL_KEY         "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"

Name "${PRODUCT_NAME} ${PRODUCT_VERSION}"
BrandingText "ACNA Audio"
OutFile "..\dist\ACNA_MICROJAM_${PRODUCT_VERSION}_Setup.exe"
InstallDir "$PROGRAMFILES64\ACNA Audio\${PRODUCT_NAME}"
InstallDirRegKey HKLM "${UNINSTALL_KEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 32

VIProductVersion "0.1.0.0"
VIAddVersionKey "ProductName"     "${PRODUCT_NAME}"
VIAddVersionKey "ProductVersion"  "${PRODUCT_VERSION}"
VIAddVersionKey "CompanyName"     "${PRODUCT_PUBLISHER}"
VIAddVersionKey "FileDescription" "${PRODUCT_NAME} installer"
VIAddVersionKey "FileVersion"     "${PRODUCT_VERSION}"
VIAddVersionKey "LegalCopyright"  "Copyright (c) 2026 ACNA Audio"

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PRODUCT_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ${PRODUCT_NAME}"
Icon "..\Assets\acna-audio.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "..\Assets\acna-wizard.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "..\Assets\acna-header.bmp"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Application" SecApplication
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "..\build\package\${PRODUCT_EXE}"
  File "..\build\package\INSTALL.txt"

  SetOutPath "$INSTDIR\Documentation"
  File /r "..\build\package\Documentation\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\ACNA Audio"
  CreateShortcut "$SMPROGRAMS\ACNA Audio\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_EXE}"
  CreateShortcut "$SMPROGRAMS\ACNA Audio\Uninstall ${PRODUCT_NAME}.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_EXE}"

  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName"     "${PRODUCT_NAME}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion"  "${PRODUCT_VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher"       "${PRODUCT_PUBLISHER}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "URLInfoAbout"    "${PRODUCT_WEB_SITE}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon"     "$INSTDIR\${PRODUCT_EXE}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "VST3 plug-in" SecVST3
  SectionIn RO
  ; Remove any previous bundle so stale binaries cannot survive an upgrade.
  RMDir /r "$COMMONFILES64\VST3\${VST3_BUNDLE}"
  SetOutPath "$COMMONFILES64\VST3\${VST3_BUNDLE}"
  File /r "..\build\package\VST3\${VST3_BUNDLE}\*.*"
SectionEnd

Section "Uninstall"
  Delete "$INSTDIR\${PRODUCT_EXE}"
  Delete "$INSTDIR\INSTALL.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR\Documentation"
  RMDir /r "$INSTDIR"

  RMDir /r "$COMMONFILES64\VST3\${VST3_BUNDLE}"

  Delete "$SMPROGRAMS\ACNA Audio\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\ACNA Audio\Uninstall ${PRODUCT_NAME}.lnk"
  RMDir "$SMPROGRAMS\ACNA Audio"
  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"

  DeleteRegKey HKLM "${UNINSTALL_KEY}"
SectionEnd
