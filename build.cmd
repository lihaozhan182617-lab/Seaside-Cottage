@echo off
setlocal
cd /d "%~dp0"
if not exist "tools\ensure-runtime.ps1" goto :missing
if not exist "tools\build-portable.cjs" goto :missing
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0tools\ensure-runtime.ps1"
if errorlevel 1 goto :missing
set "NODE_OPTIONS="
set "NODE_PATH="
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0runtime\electron.exe" "%~dp0tools\build-portable.cjs"
set "R188_BUILD_EXIT=%ERRORLEVEL%"
if not "%R188_BUILD_EXIT%"=="0" echo Build stopped. Your previous runtime is preserved unless a power loss interrupted the final directory swap.
pause
exit /b %R188_BUILD_EXIT%
:missing
echo Full editable R188 repository files or verified runtime are missing.
pause
exit /b 1

