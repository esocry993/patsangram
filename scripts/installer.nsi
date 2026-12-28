; The installer for Windows, see scripts/release.sh. It works for the current user and asks
; for no rights of an administrator, so the program can update itself in its own folder.
Unicode true
!include MUI2.nsh
!include nsDialogs.nsh
!define NAME "Поцанграмм"
!define ID "Patsangram"
!define PROGRAM "Rustgram.exe"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${ID}"
; WebView2, the part of Windows that shows the interface.
!define WEBVIEW "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "${NAME}"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${ID}"
InstallDirRegKey HKCU "${UNINSTALL}" "InstallLocation"
SetCompressor /SOLID lzma
BrandingText " "
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME}, установка"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "GPL-3.0"

!define MUI_ICON "${ROOT}/src-tauri/icons/icon.ico"
!define MUI_UNICON "${ROOT}/src-tauri/icons/icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PROGRAM}"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить ${NAME}"
!define MUI_FINISHPAGE_NOAUTOCLOSE
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
UninstPage custom un.Ask un.Answer
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

Var Forget
Var Box

; Ends the program that is running, as its own menu would, and waits for it.
!macro Close
  ${If} ${FileExists} "$INSTDIR\${PROGRAM}"
    ExecWait '"$INSTDIR\${PROGRAM}" --exit'
    StrCpy $0 0
    ${DoWhile} $0 < 40
      ClearErrors
      FileOpen $1 "$INSTDIR\${PROGRAM}" a
      ${IfNot} ${Errors}
        FileClose $1
        ${Break}
      ${EndIf}
      Sleep 250
      IntOp $0 $0 + 1
    ${Loop}
  ${EndIf}
!macroend

Section
  !insertmacro Close
  SetOutPath "$INSTDIR"
  ; Left from an update that was not finished.
  RMDir /r "$INSTDIR\update"
  File "${STAGE}/${PROGRAM}"
  File "${STAGE}/tdjson.dll"
  File "${STAGE}/WebView2Loader.dll"
  File "${STAGE}/LICENSE.txt"
  File "${STAGE}/THIRD-PARTY-LICENSES.txt"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  ; The name was written with one letter less before 0.7.0.
  Delete "$SMPROGRAMS\Поцанграм.lnk"
  Delete "$DESKTOP\Поцанграм.lnk"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${PROGRAM}"
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${PROGRAM}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\${PROGRAM}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "${ID}"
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
    MessageBox MB_YESNO|MB_ICONINFORMATION "Для работы нужен компонент Windows WebView2, на этом компьютере его нет. Скачать его с сайта Microsoft?" IDNO +2
    ExecShell "open" "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
  ${EndIf}
SectionEnd

Function un.Ask
  !insertmacro MUI_HEADER_TEXT "Удаление" "Программа будет удалена с этого компьютера."
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 40u "Вход в Telegram, сохранённые сообщения и настройки лежат отдельно от программы. Если оставить их, после новой установки всё будет на месте."
  Pop $0
  ${NSD_CreateCheckbox} 0 48u 100% 12u "Удалить и эти данные, вернуть их будет нельзя"
  Pop $Box
  nsDialogs::Show
FunctionEnd
Function un.Answer
  ${NSD_GetState} $Box $Forget
FunctionEnd

Section "Uninstall"
  !insertmacro Close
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
  ; Only after an explicit choice. A silent uninstallation never touches the data.
  ${If} $Forget == ${BST_CHECKED}
    RMDir /r "$LOCALAPPDATA\dev.rustgram.desktop"
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\dev.rustgram.desktop"
  ${EndIf}
SectionEnd
