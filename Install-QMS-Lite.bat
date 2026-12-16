@echo off
setlocal
set "SCRIPT=%~dp0Install-QMS-Lite.ps1"
where pwsh.exe >nul 2>nul
if not errorlevel 1 (
  pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%"
) else (
  powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%"
)
if errorlevel 1 (
  echo QMS lite workbench installation failed.
  pause
  exit /b 1
)
pause
