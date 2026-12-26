@echo off
setlocal
cd /d "%~dp0"
if exist ".assembly-incomplete" goto :busy
if exist ".portable-build-active" goto :busy
if not exist "PORTABLE-EDITION.json" goto :missing
if not exist "tools\ensure-runtime.ps1" goto :missing
if not exist "studio-host\main.cjs" goto :missing
if not exist "dist\index.html" goto :missing
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0tools\ensure-runtime.ps1"
if errorlevel 1 goto :runtimeerror
set "ELECTRON_RUN_AS_NODE="
set "NODE_OPTIONS="
set "NODE_PATH="
if /i "%~1"=="--check-runtime" goto :check
start "" "%~dp0runtime\electron.exe" "%~dp0studio-host\main.cjs"
exit /b 0
:check
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0runtime\electron.exe" --version
exit /b %ERRORLEVEL%
:busy
echo Please finish or safely recover your local build before opening R188.
pause
exit /b 2
:missing
echo Seaside Cottage files missing. Download and extract the entire repository.
pause
exit /b 1
:runtimeerror
echo See runtime verification error above.
if /i not "%~1"=="--check-runtime" pause
exit /b 1

