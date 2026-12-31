; The windows of the installer: one plain window without a frame, all that is seen in it is
; drawn by installer-art.cjs. The usual buttons stay outside of the window, so Enter and
; Escape work, and a silent installation never comes here.
!include LogicLib.nsh
!include WinMessages.nsh
!include nsDialogs.nsh

ManifestDPIAware true
XPStyle on
ShowInstDetails nevershow
ShowUninstDetails nevershow
AutoCloseWindow true
InstProgressFlags smooth
SetFont "Segoe UI" 9
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Russian.nlf"

!define DARK 0x13212F
; The size of the pictures: 100, 125, 150 or 200 percent.
Var Scale
; ru, en, de or uk, as in words.rs, and what is said in it.
Var Tongue
Var Said
; The library that talks to Windows. It is taken once: again for every call would leave the
; window empty for a third of a second between the pages.
Var Held
; The background of the window itself: it is seen while one page gives way to another.
Var Wall
Var Page
; What stands under the cursor, and the pictures of what can be pressed.
Var Under
Var Back
Var Main
Var MainPlain
Var MainHover
Var Folder
Var FolderPlain
Var FolderHover
Var Quit
Var QuitPlain
Var QuitHover
Var Where
Var Box
Var BoxOff
Var BoxOn
Var Forget
Var Update
Var Run

!macro Load FILE RESULT
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\${FILE}.bmp", i 0, i 0, i 0, i 0x10) p.s'
  Pop ${RESULT}
!macroend
; Points of the drawing as pixels of the screen.
!macro Size PART RESULT
  IntOp ${RESULT} ${PART} * $Scale
  IntOp ${RESULT} ${RESULT} / 100
!macroend
!macro Place PART
  !insertmacro Size ${${PART}_X} $R0
  !insertmacro Size ${${PART}_Y} $R1
  !insertmacro Size ${${PART}_W} $R2
  !insertmacro Size ${${PART}_H} $R3
!macroend
; A picture on a page of our own, it can be pressed.
!macro Picture PART IMAGE CONTROL
  !insertmacro Place ${PART}
  nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_BITMAP}|${SS_NOTIFY} 0 $R0 $R1 $R2 $R3 ""
  Pop ${CONTROL}
  SetCtlColors ${CONTROL} "" ${DARK}
  SendMessage ${CONTROL} ${STM_SETIMAGE} ${IMAGE_BITMAP} ${IMAGE}
!macroend
; The same in a window that is not ours: the page of the copying, the installer itself.
!macro Draw PARENT IMAGE X Y W H
  System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x5400000E, i ${X}, i ${Y}, i ${W}, i ${H}, p ${PARENT}, p 0, p 0, p 0) p.s'
  Pop $R9
  SetCtlColors $R9 "" ${DARK}
  SendMessage $R9 ${STM_SETIMAGE} ${IMAGE_BITMAP} ${IMAGE}
  System::Call 'user32::SetWindowPos(p R9, p 1, i 0, i 0, i 0, i 0, i 0x13)'
!macroend

!macro Pictures PERCENT
  StrCpy $Scale ${PERCENT}
  File "${ART}\${PERCENT}\*.bmp"
  ${If} $Tongue == ru
    File "${ART}\${PERCENT}\ru\*.bmp"
  ${ElseIf} $Tongue == de
    File "${ART}\${PERCENT}\de\*.bmp"
  ${ElseIf} $Tongue == uk
    File "${ART}\${PERCENT}\uk\*.bmp"
  ${Else}
    File "${ART}\${PERCENT}\en\*.bmp"
  ${EndIf}
!macroend
!macro Say RU EN DE UK
  ${If} $Tongue == ru
    StrCpy $Said "${RU}"
  ${ElseIf} $Tongue == de
    StrCpy $Said "${DE}"
  ${ElseIf} $Tongue == uk
    StrCpy $Said "${UK}"
  ${Else}
    StrCpy $Said "${EN}"
  ${EndIf}
!macroend
; The language chosen in the program. Who had it before there was a choice has Russian.
!macro Chosen FOLDER
  ${If} ${FileExists} "$LOCALAPPDATA\${FOLDER}\*.*"
    StrCpy $Tongue ru
    ClearErrors
    FileOpen $0 "$LOCALAPPDATA\${FOLDER}\language" r
    ${IfNot} ${Errors}
      FileRead $0 $Tongue
      FileClose $0
    ${EndIf}
  ${EndIf}
!macroend

!macro Quiet WINDOW
  System::Call 'user32::GetWindowLong(p ${WINDOW}, i -16) i.r0'
  IntOp $0 $0 | 0x02000000
  System::Call 'user32::SetWindowLong(p ${WINDOW}, i -16, i r0)'
!macroend
; A new page comes under the background of the window, and would get no presses there.
!macro Above WINDOW
  System::Call 'user32::SetWindowPos(p ${WINDOW}, p 0, i 0, i 0, i 0, i 0, i 0x13)'
!macroend
!macro Renew
  System::Call 'user32::RedrawWindow(p $HWNDPARENT, p 0, p 0, i 0x185)'
!macroend

!macro Window UN
Function ${UN}Open
  InitPluginsDir
  System::Call 'kernel32::LoadLibrary(t "$PLUGINSDIR\System.dll") p.r0'
  StrCpy $Held $0
  ; The low ten bits are the language of Windows. Russian and its neighbours, Ukrainian, German, others.
  ; The same as in words.rs: a Russian keyboard counts too.
  System::Call 'kernel32::GetUserDefaultUILanguage() i.r0'
  IntOp $0 $0 & 0x3FF
  ${Select} $0
    ${Case} 34
      StrCpy $Tongue uk
    ${Case4} 25 35 63 64
      StrCpy $Tongue ru
    ${Case3} 40 67 43
      StrCpy $Tongue ru
    ${Case} 7
      StrCpy $Tongue de
    ${Default}
      StrCpy $Tongue en
  ${EndSelect}
  System::Alloc 128
  Pop $1
  System::Call 'user32::GetKeyboardLayoutList(i 32, p r1) i.r2'
  StrCpy $3 0
  ${DoWhile} $3 < $2
    IntOp $4 $3 * ${NSIS_PTR_SIZE}
    IntPtrOp $4 $1 + $4
    System::Call '*$4(p .r5)'
    IntOp $5 $5 & 0x3FF
    ; Windows in Ukrainian says enough by itself. Else a Russian keyboard goes before that one.
    ${If} $0 != 34
      ${If} $5 == 25
        StrCpy $Tongue ru
      ${ElseIf} $5 == 34
      ${AndIf} $Tongue != ru
        StrCpy $Tongue uk
      ${EndIf}
    ${EndIf}
    IntOp $3 $3 + 1
  ${Loop}
  System::Free $1
  !insertmacro Chosen "dev.rustgram.desktop"
  !insertmacro Chosen "dev.potsangram.desktop"
  System::Call 'user32::GetDC(p 0) p.r0'
  System::Call 'gdi32::GetDeviceCaps(p r0, i 88) i.r1'
  System::Call 'user32::ReleaseDC(p 0, p r0)'
  SetOutPath $PLUGINSDIR
  ${If} $1 >= 192
    !insertmacro Pictures 200
  ${ElseIf} $1 >= 144
    !insertmacro Pictures 150
  ${ElseIf} $1 >= 120
    !insertmacro Pictures 125
  ${Else}
    !insertmacro Pictures 100
  ${EndIf}
  SetOutPath $TEMP
  !insertmacro Load back $Back
  !insertmacro Load close $QuitPlain
  !insertmacro Load close-hover $QuitHover

  ; No frame and no title, round corners where Windows has them.
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16) i.r0'
  IntOp $0 $0 & 0xFF3FFF7F
  ; What lies under a picture is not painted before it, so nothing flashes.
  IntOp $0 $0 | 0x02000000
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i r0)'
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -20) i.r0'
  IntOp $0 $0 & 0xFFFDFCFE
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -20, i r0)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
  !insertmacro Size ${WIDE} $R2
  !insertmacro Size ${HIGH} $R3
  System::Call 'user32::GetSystemMetrics(i 0) i.r0'
  System::Call 'user32::GetSystemMetrics(i 1) i.r1'
  IntOp $0 $0 - $R2
  IntOp $0 $0 / 2
  IntOp $1 $1 - $R3
  IntOp $1 $1 / 2
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r0, i r1, i R2, i R3, i 0x24)'

  ; Between two pages the empty window is seen for a moment, it is dark as well.
  SetCtlColors $HWNDPARENT "" ${DARK}
  ; The place of the pages is the whole window, the rest of the usual window is out of sight.
  GetDlgItem $0 $HWNDPARENT 1018
  System::Call 'user32::MoveWindow(p r0, i 0, i 0, i R2, i R3, i 0)'
  !insertmacro Aside 1
  !insertmacro Aside 2
  !insertmacro Aside 3
  !insertmacro Aside 1028
  !insertmacro Aside 1034
  !insertmacro Aside 1035
  !insertmacro Aside 1036
  !insertmacro Aside 1037
  !insertmacro Aside 1038
  !insertmacro Aside 1039
  !insertmacro Aside 1045
  !insertmacro Aside 1256
  !insertmacro Draw $HWNDPARENT $Back 0 0 $R2 $R3
  StrCpy $Wall $R9
FunctionEnd
; The page of the copying takes a quarter of a second to come. Its words are seen at once.
Function ${UN}Soon
  Pop $R7
  !insertmacro Renew
  !insertmacro Load "words-$R7" $R6
  !insertmacro Place WORDS
  !insertmacro Draw $HWNDPARENT $R6 $R0 $R1 $R2 $R3
  System::Call 'user32::SetWindowPos(p $Wall, p 1, i 0, i 0, i 0, i 0, i 0x13)'
  !insertmacro Renew
FunctionEnd

; The folder of the pictures can be removed only without the library.
Function ${UN}Shut
  System::Call 'kernel32::FreeLibrary(p $Held)'
FunctionEnd

; The window is moved by any place that is not a button.
Function ${UN}Drag
  Pop $0
  System::Call 'user32::ReleaseCapture()'
  SendMessage $HWNDPARENT 0xA1 2 0
FunctionEnd
Function ${UN}Next
  Pop $0
  SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
FunctionEnd
Function ${UN}Leave
  Pop $0
  SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
FunctionEnd
Function ${UN}Hover
  System::Call 'user32::GetCursorPos(*l .r1)'
  System::Call 'user32::WindowFromPoint(l r1) p.r2'
  ${If} $2 != $Under
    StrCpy $Under $2
    StrCpy $3 $MainPlain
    StrCpy $4 $FolderPlain
    StrCpy $5 $QuitPlain
    ${If} $2 == $Main
      StrCpy $3 $MainHover
    ${ElseIf} $2 == $Folder
      StrCpy $4 $FolderHover
    ${ElseIf} $2 == $Quit
      StrCpy $5 $QuitHover
    ${EndIf}
    SendMessage $Main ${STM_SETIMAGE} ${IMAGE_BITMAP} $3
    ${If} $Folder != 0
      SendMessage $Folder ${STM_SETIMAGE} ${IMAGE_BITMAP} $4
    ${EndIf}
    SendMessage $Quit ${STM_SETIMAGE} ${IMAGE_BITMAP} $5
  ${EndIf}
FunctionEnd

; What every page has: the words, one button, the way out.
Function ${UN}Begin
  Pop $R8 ; the button
  Pop $R7 ; the words
  StrCpy $Folder 0
  StrCpy $Under 0
  !insertmacro Renew
  nsDialogs::Create 1018
  Pop $Page
  SetCtlColors $Page "" ${DARK}
  !insertmacro Quiet $Page
  !insertmacro Above $Page
  !insertmacro Load "words-$R7" $R6
  !insertmacro Load "button-$R8" $MainPlain
  !insertmacro Load "button-$R8-hover" $MainHover
  !insertmacro Picture BUTTON $MainPlain $Main
  ${NSD_OnClick} $Main ${UN}Next
  !insertmacro Picture CLOSE $QuitPlain $Quit
  ${NSD_OnClick} $Quit ${UN}Leave
  !insertmacro Picture WORDS $R6 $0
  ${NSD_OnClick} $0 ${UN}Drag
FunctionEnd
Function ${UN}End
  !insertmacro Size ${WIDE} $R2
  !insertmacro Size ${HIGH} $R3
  nsDialogs::CreateControl STATIC ${DEFAULT_STYLES}|${SS_BITMAP}|${SS_NOTIFY} 0 0 0 $R2 $R3 ""
  Pop $0
  SetCtlColors $0 "" ${DARK}
  SendMessage $0 ${STM_SETIMAGE} ${IMAGE_BITMAP} $Back
  ${NSD_OnClick} $0 ${UN}Drag
  ${NSD_CreateTimer} ${UN}Hover 40
  nsDialogs::Show
  ${NSD_KillTimer} ${UN}Hover
FunctionEnd

; The page of the copying keeps its own line, thinner and in our colours.
Function ${UN}Work
  Pop $R7
  FindWindow $1 "#32770" "" $HWNDPARENT
  !insertmacro Size ${WIDE} $R2
  !insertmacro Size ${HIGH} $R3
  System::Call 'user32::MoveWindow(p r1, i 0, i 0, i R2, i R3, i 0)'
  SetCtlColors $1 "" ${DARK}
  !insertmacro Quiet $1
  !insertmacro Above $1
  !insertmacro Gone 1006
  !insertmacro Gone 1016
  !insertmacro Gone 1027
  !insertmacro Gone 1031
  !insertmacro Draw $1 $Back 0 0 $R2 $R3
  !insertmacro Load "words-$R7" $R6
  !insertmacro Place WORDS
  !insertmacro Draw $1 $R6 $R0 $R1 $R2 $R3
  ; The words lie over the background, both are under the line.
  System::Call 'user32::SetWindowPos(p R9, p 0, i 0, i 0, i 0, i 0, i 0x13)'
  !insertmacro Place BAR
  GetDlgItem $2 $1 1004
  System::Call 'uxtheme::SetWindowTheme(p r2, w " ", w " ")'
  System::Call 'user32::GetWindowLong(p r2, i -16) i.r0'
  IntOp $0 $0 & 0xFF7FFFFF
  System::Call 'user32::SetWindowLong(p r2, i -16, i r0)'
  System::Call 'user32::SetWindowLong(p r2, i -20, i 0)'
  System::Call 'user32::SetWindowPos(p r2, p 0, i R0, i R1, i R2, i R3, i 0x20)'
  SendMessage $2 0x409 0 0xEE9B3F
  SendMessage $2 0x2001 0 0x5A4632
  IntOp $R2 $R2 + 1
  IntOp $R3 $R3 + 1
  System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i R2, i R3, i R3, i R3) p.r0'
  System::Call 'user32::SetWindowRgn(p r2, p r0, i 1)'
FunctionEnd
!macroend

!macro Aside ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ${If} $0 != 0
    System::Call 'user32::MoveWindow(p r0, i -3000, i -3000, i 10, i 10, i 0)'
  ${EndIf}
!macroend
!macro Gone ID
  GetDlgItem $0 $1 ${ID}
  ShowWindow $0 ${SW_HIDE}
!macroend
