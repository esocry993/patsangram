@echo off
rem Builds, tests and starts Potsangram. Works where PowerShell scripts are disabled.
rem   build.cmd          build, test, update Potsangram\Potsangram.exe and start it.
rem                      An open Potsangram shows the update button at the bottom left.
rem   build.cmd check    build and test only
setlocal
cd /d "%~dp0"
set "RUSTUP_HOME=%~dp0.tools\rustup"
set "CARGO_HOME=%~dp0.tools\cargo"
set "PATH=%~dp0.tools\git\cmd;%~dp0.tools\node;%~dp0.tools\mingw64\bin;%~dp0.tools\cargo\bin;%PATH%"
set "MADE=%~dp0src-tauri\target\release"
set "OLD=%~dp0src-tauri\target\debug\potsangram.exe"
set "APP=%~dp0Potsangram"
set "NEW=%~dp0Potsangram\update"
set "OWN="

rem Earlier the program was started from the build folder, and then it blocks the build.
call :running
if %errorlevel% neq 0 goto build
if exist "%APP%\Potsangram.exe" goto build
echo.
echo The old version is running. Close it and start build.cmd again.
if /i not "%~1"=="check" pause
exit /b 1

:build
set "STEP=npm run build"
call npm.cmd run build
if %errorlevel% neq 0 goto failed
set "STEP=npm test"
call npm.cmd test
if %errorlevel% neq 0 goto failed
set "STEP=cargo test"
cargo test --locked %OWN% --manifest-path src-tauri/Cargo.toml
if %errorlevel% neq 0 goto failed
set "STEP=cargo build"
cargo build --release --locked --features tauri/custom-protocol %OWN% --manifest-path src-tauri/Cargo.toml
if %errorlevel% neq 0 goto failed

echo.
echo DONE: the new version is built.
if /i "%~1"=="check" exit /b 0

set "STEP=copy to the folder Potsangram"
call :running
if %errorlevel% neq 0 goto update
rem The file "ready" is written last: without it the button is not shown.
if not exist "%NEW%" mkdir "%NEW%"
if exist "%NEW%\ready" del "%NEW%\ready"
copy /y "%MADE%\tdjson.dll" "%NEW%\tdjson.dll" >nul
if %errorlevel% neq 0 goto failed
copy /y "%MADE%\WebView2Loader.dll" "%NEW%\WebView2Loader.dll" >nul
if %errorlevel% neq 0 goto failed
copy /y "%MADE%\potsangram.exe" "%NEW%\Potsangram.exe" >nul
if %errorlevel% neq 0 goto failed
echo ready>"%NEW%\ready"
echo.
echo Press the update button at the bottom left in Potsangram, or exit from the icon near the clock.
:wait
ping -n 2 127.0.0.1 >nul
if not exist "%NEW%\ready" exit /b 0
call :running
if %errorlevel% equ 0 goto wait

:update
if not exist "%APP%" mkdir "%APP%"
copy /y "%MADE%\tdjson.dll" "%APP%\tdjson.dll" >nul
if %errorlevel% neq 0 goto failed
copy /y "%MADE%\WebView2Loader.dll" "%APP%\WebView2Loader.dll" >nul
if %errorlevel% neq 0 goto failed
copy /y "%MADE%\potsangram.exe" "%APP%\Potsangram.exe" >nul
if %errorlevel% neq 0 goto failed
if exist "%OLD%" del "%OLD%"
if exist "%NEW%" (
  del /q "%NEW%\ready" "%NEW%\Potsangram.exe" "%NEW%\tdjson.dll" "%NEW%\WebView2Loader.dll" 2>nul
  rmdir "%NEW%" 2>nul
)
start "" "%APP%\Potsangram.exe"
exit /b 0

:running
tasklist /fi "imagename eq potsangram.exe" 2>nul | find /i "potsangram.exe" >nul
exit /b %errorlevel%

:failed
echo.
echo FAILED at step: %STEP%
echo Potsangram was not updated. Copy the text above and send it to Claude.
if /i not "%~1"=="check" pause
exit /b 1
