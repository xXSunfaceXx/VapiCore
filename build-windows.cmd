@echo off
setlocal EnableExtensions DisableDelayedExpansion
if /I not "%PROCESSOR_ARCHITECTURE%"=="AMD64" (
  echo Use a 64-bit terminal on Windows x64. 1>&2
  exit /b 2
)
set "format=nsis"
if /I "%~1"=="portable" (
  set "format=portable"
  shift
) else if /I "%~1"=="nsis" (
  shift
)
if not "%~2"=="" goto usage
set "mode="
if /I "%~1"=="-Check" set "mode=check"
if /I "%~1"=="-Install" set "mode=install"
if not "%~1"=="" if not defined mode goto usage

pushd "%~dp0" || exit /b 1
set "tempNode="
call :build
set "status=%errorlevel%"
if defined tempNode rmdir /s /q "%tempNode%"
popd
exit /b %status%

:build
call :checkNode
if errorlevel 1 (
  if not "%mode%"=="install" (
    echo Use Node.js x64 22.13+ ^(22.x^) or 24+ with npm. Run with -Install for a temporary copy. 1>&2
    exit /b 1
  )
  call :temporaryNode || exit /b 1
)
if "%mode%"=="install" (
  node.exe scripts\build-prerequisites.mjs %format% --install
) else (
  node.exe scripts\build-prerequisites.mjs %format%
)
if errorlevel 1 exit /b 1
if "%mode%"=="check" exit /b 0
echo Installing project dependencies into node_modules ...
call npm.cmd ci --include=dev --include=optional --ignore-scripts --no-audit --no-fund || exit /b 1
call npm.cmd run build:local -- %format% || exit /b 1
exit /b 0

:checkNode
node.exe scripts\check-build-node.cjs win32 x64 >nul 2>&1 || exit /b 1
call npm.cmd --version >nul 2>&1 || exit /b 1
exit /b 0

:temporaryNode
set "system=%SystemRoot%\System32"
set "version=v24.24.0"
set "name=node-%version%-win-x64"
"%system%\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "if ([Console]::IsInputRedirected -or [Console]::IsOutputRedirected) { exit 1 }" || exit /b 1
"%system%\choice.exe" /C YJN /N /M "Download %name% from nodejs.org for this build? [Y/J/N] "
if errorlevel 3 exit /b 1
if not errorlevel 1 exit /b 1
if not defined TEMP exit /b 1
set "work=%TEMP%\vapicore-node-%RANDOM%-%RANDOM%-%RANDOM%"
mkdir "%work%" || exit /b 1
set "tempNode=%work%"
set "archive=%work%\node.zip"
"%system%\curl.exe" --disable --proto "=https" --proto-redir "=https" -fsSL --max-time 300 --max-filesize 120000000 -o "%archive%" "https://nodejs.org/dist/%version%/%name%.zip" || exit /b 1
"%system%\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $hash=(Get-FileHash -LiteralPath $env:archive -Algorithm SHA256).Hash; if ((Get-Content -LiteralPath scripts/build-node.sha256) -notcontains ($hash + '  ' + $env:name + '.zip')) { throw 'Invalid Node.js checksum.' }" || exit /b 1
"%system%\tar.exe" -xf "%archive%" -C "%work%" || exit /b 1
set "PATH=%work%\%name%;%PATH%"
call :checkNode || exit /b 1
exit /b 0

:usage
echo Usage: build-windows.cmd [nsis ^| portable] [-Check ^| -Install]
exit /b 2
