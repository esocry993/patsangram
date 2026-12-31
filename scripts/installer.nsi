; The installer for Windows, see scripts/release.sh. It works for the current user and asks
; for no rights of an administrator, so the program can update itself in its own folder.
Unicode true
!include x64.nsh
; Another name is only for trying the installer beside the real program.
!ifndef NAME
  !define NAME "Potsangram"
!endif
!define PROGRAM "Potsangram.exe"
!define LIST "Software\Microsoft\Windows\CurrentVersion\Uninstall"
!define UNINSTALL "${LIST}\${NAME}"
; Before 0.8.0 the key in the registry and the program were called so. An earlier copy is
; found by them, and the new one takes its place.
!define FORMER "${LIST}\Patsangram"
!define EARLIER "Rustgram.exe"
; WebView2, the part of Windows that shows the interface.
!define WEBVIEW "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "${NAME}"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
InstallDirRegKey HKCU "${UNINSTALL}" "InstallLocation"
SetCompressor /SOLID lzma
BrandingText " "
Caption "${NAME}"
UninstallCaption "${NAME}"
Icon "${ROOT}/src-tauri/icons/icon.ico"
UninstallIcon "${ROOT}/src-tauri/icons/icon.ico"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME}, установка"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${CALLED}"
VIAddVersionKey "LegalCopyright" "GPL-3.0"

!include "${ROOT}/scripts/installer/layout.nsh"
!include "${ROOT}/scripts/installer-view.nsh"
!insertmacro Window ""
!insertmacro Window "un."
Page custom Ask
Page instfiles Before Copying
Page custom Ready Start
UninstPage custom un.Ask
UninstPage instfiles un.Before un.Removing
UninstPage custom un.Ready

Function .onGUIInit
  Call Open
FunctionEnd
Function un.onGUIInit
  Call un.Open
FunctionEnd
Function .onGUIEnd
  Call Shut
FunctionEnd
Function un.onGUIEnd
  Call un.Shut
FunctionEnd
; Where to, or what is there already: a copy that is only renewed stays in its folder.
Function Ask
  StrCpy $Update 0
  ${If} ${FileExists} "$INSTDIR\${PROGRAM}"
  ${OrIf} ${FileExists} "$INSTDIR\${EARLIER}"
    StrCpy $Update 1
    Push "update"
    Push "update"
  ${Else}
    Push "install"
    Push "install"
  ${EndIf}
  Call Begin
  !insertmacro Place PATH
  nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|0x8000 0 $R0 $R1 $R2 $R3 "$INSTDIR"
  Pop $Where
  SetCtlColors $Where 0x8DA2B5 ${QUIET}
  ${If} $Update == 0
    !insertmacro Load change $FolderPlain
    !insertmacro Load change-hover $FolderHover
    !insertmacro Picture CHANGE $FolderPlain $Folder
    ${NSD_OnClick} $Folder Choose
  ${EndIf}
  Call End
FunctionEnd
Function Choose
  Pop $0
  !insertmacro Say "Куда поставить ${NAME}" "Where to install ${NAME}" "Wohin soll ${NAME} installiert werden" "Куди встановити ${NAME}"
  nsDialogs::SelectFolderDialog "$Said" "$INSTDIR"
  Pop $0
  ${If} $0 == error
    Return
  ${EndIf}
  ; The program lives in a folder of its own.
  StrLen $1 "\${NAME}"
  StrCpy $2 $0 "" -$1
  ${If} $2 != "\${NAME}"
    StrCpy $1 $0 1 -1
    ${If} $1 == "\"
      StrCpy $0 $0 -1
    ${EndIf}
    StrCpy $0 "$0\${NAME}"
  ${EndIf}
  StrCpy $INSTDIR $0
  ${NSD_SetText} $Where $INSTDIR
FunctionEnd
Function Before
  Push "progress"
  Call Soon
FunctionEnd
Function Copying
  Push "progress"
  Call Work
FunctionEnd
Function Ready
  StrCpy $Run 1
  Push "done"
  Push "run"
  Call Begin
  ${NSD_OnClick} $Quit Later
  Call End
FunctionEnd
Function Later
  Pop $0
  StrCpy $Run 0
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
FunctionEnd
Function Start
  ${If} $Run == 1
    Exec '"$INSTDIR\${PROGRAM}"'
  ${EndIf}
FunctionEnd

Function .onInit
  ReadRegStr $0 HKCU "${UNINSTALL}" "InstallLocation"
  ReadRegStr $1 HKCU "${FORMER}" "InstallLocation"
  ; Only the usual folder gives way: another one was asked for in the command line.
  ${If} $0 == ""
  ${AndIf} $1 != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\Programs\${NAME}"
    StrCpy $INSTDIR $1
  ${EndIf}
FunctionEnd

; Ends the program that is running, as its own menu would, and waits for it.
!macro Close FILE
  ${If} ${FileExists} "$INSTDIR\${FILE}"
    ExecWait '"$INSTDIR\${FILE}" --exit'
    StrCpy $0 0
    ${DoWhile} $0 < 40
      ClearErrors
      FileOpen $1 "$INSTDIR\${FILE}" a
      ${IfNot} ${Errors}
        FileClose $1
        ${Break}
      ${EndIf}
      Sleep 250
      IntOp $0 $0 + 1
    ${Loop}
  ${EndIf}
!macroend

; 1444 for the version 14.44, 0 when some part of it is missing.
!macro Runtime RESULT
  Push $1
  Push $2
  StrCpy $2 0
  ${DisableX64FSRedirection}
  ${If} ${FileExists} "$SYSDIR\vcruntime140.dll"
  ${AndIf} ${FileExists} "$SYSDIR\vcruntime140_1.dll"
    ClearErrors
    GetDLLVersion "$SYSDIR\msvcp140.dll" $1 $2
    ${If} ${Errors}
      StrCpy $2 0
    ${Else}
      IntOp $2 $1 >> 16
      IntOp $2 $2 * 100
      IntOp $1 $1 & 0xFFFF
      IntOp $2 $2 + $1
    ${EndIf}
  ${EndIf}
  ${EnableX64FSRedirection}
  StrCpy ${RESULT} $2
  Pop $2
  Pop $1
!macroend

Section
  !insertmacro Close "${EARLIER}"
  !insertmacro Close "${PROGRAM}"
  SetOutPath "$INSTDIR"
  ; Left from an update that was not finished.
  RMDir /r "$INSTDIR\update"
  File "${STAGE}/${PROGRAM}"
  File "${STAGE}/tdjson.dll"
  File "${STAGE}/WebView2Loader.dll"
  File "${STAGE}/LICENSE.txt"
  File "${STAGE}/THIRD-PARTY-LICENSES.txt"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  Delete "$INSTDIR\${EARLIER}"
  Delete "$INSTDIR\${EARLIER}.old"
  DeleteRegKey HKCU "${FORMER}"
  ; The names before 0.7.0 and before 0.7.1.
  Delete "$SMPROGRAMS\Поцанграм.lnk"
  Delete "$DESKTOP\Поцанграм.lnk"
  Delete "$SMPROGRAMS\Поцанграмм.lnk"
  Delete "$DESKTOP\Поцанграмм.lnk"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${PROGRAM}"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${PROGRAM}"
  ; Explorer keeps the picture it has read of a file. When it looks while the file is being
  ; replaced, that is an empty sheet, so it is told to look again: SHCNE_UPDATEITEM with a path
  ; and SHCNE_ASSOCCHANGED, both waited for.
  System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x1005, w "$INSTDIR\${PROGRAM}", p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0x1000, p 0, p 0)'
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${CALLED}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\${PROGRAM}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "${NAME}"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  SectionGetSize 0 $0
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" $0

  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\${WEBVIEW}" "pv"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\${WEBVIEW}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${AndIfNot} ${Silent}
    !insertmacro Say "Для работы нужен компонент Windows WebView2, на этом компьютере его нет. Скачать его с сайта Microsoft?" "${NAME} needs WebView2, a part of Windows that this computer does not have. Download it from Microsoft?" "${NAME} braucht WebView2, einen Teil von Windows, der auf diesem Computer fehlt. Von Microsoft herunterladen?" "Для роботи потрібен компонент Windows WebView2, на цьому комп’ютері його немає. Завантажити його із сайту Microsoft?"
    MessageBox MB_YESNO|MB_ICONINFORMATION "$Said" IDNO +2
    ExecShell "open" "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
  ${EndIf}

  ; TDLib is made with Visual C++ 14.44 and needs its runtime, not older than 14.40. This
  ; installer is a 32-bit program, without the switch it would look at the wrong folder.
  !insertmacro Runtime $0
  ${If} $0 < 1440
  ${AndIfNot} ${Silent}
    !insertmacro Say "Для работы нужен компонент Microsoft Visual C++ (x64), на этом компьютере его нет или он старый. Скачать его с сайта Microsoft? Установите его и запустите ${NAME}." "${NAME} needs Microsoft Visual C++ (x64), this computer has none or an old one. Download it from Microsoft? Install it and start ${NAME}." "${NAME} braucht Microsoft Visual C++ (x64), auf diesem Computer fehlt es oder ist veraltet. Von Microsoft herunterladen? Installiere es und starte ${NAME}." "Для роботи потрібен компонент Microsoft Visual C++ (x64), на цьому комп’ютері його немає або він старий. Завантажити його із сайту Microsoft? Установіть його та запустіть ${NAME}."
    MessageBox MB_YESNO|MB_ICONINFORMATION "$Said" IDNO +2
    ExecShell "open" "https://aka.ms/vs/17/release/vc_redist.x64.exe"
  ${EndIf}
SectionEnd

Function un.Ask
  StrCpy $Forget 0
  Push "remove"
  Push "remove"
  Call un.Begin
  !insertmacro Load box-off $BoxOff
  !insertmacro Load box-on $BoxOn
  !insertmacro Picture BOX $BoxOff $Box
  ${NSD_OnClick} $Box un.Tick
  Call un.End
FunctionEnd
Function un.Tick
  Pop $0
  ${If} $Forget == 1
    StrCpy $Forget 0
    SendMessage $Box ${STM_SETIMAGE} ${IMAGE_BITMAP} $BoxOff
  ${Else}
    StrCpy $Forget 1
    SendMessage $Box ${STM_SETIMAGE} ${IMAGE_BITMAP} $BoxOn
  ${EndIf}
FunctionEnd
Function un.Before
  Push "removing"
  Call un.Soon
FunctionEnd
Function un.Removing
  Push "removing"
  Call un.Work
FunctionEnd
Function un.Ready
  Push "removed"
  Push "bye"
  Call un.Begin
  Call un.End
FunctionEnd

Section "Uninstall"
  !insertmacro Close "${PROGRAM}"
  Delete "$INSTDIR\${PROGRAM}"
  Delete "$INSTDIR\tdjson.dll"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\*.old"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD-PARTY-LICENSES.txt"
  Delete "$INSTDIR\uninstall.exe"
  RMDir /r "$INSTDIR\update"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
  ; The window does not wait here for a button that nobody sees.
  SetAutoClose true
  ; Only after an explicit choice. A silent uninstallation never touches the data.
  ${If} $Forget == 1
    RMDir /r "$LOCALAPPDATA\dev.potsangram.desktop"
    ; A profile from before 0.8.0 is still there, see desktop.rs.
    RMDir /r "$LOCALAPPDATA\dev.rustgram.desktop"
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\dev.rustgram.desktop"
  ${EndIf}
SectionEnd
