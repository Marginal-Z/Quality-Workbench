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
  echo QMS 轻量工作台安装失败，请检查上方提示后重试。
  pause
  exit /b 1
)
pause
