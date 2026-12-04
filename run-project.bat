@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
set "PS_SCRIPT=%SCRIPT_DIR%run-project.ps1"

where pwsh >nul 2>nul
if %ERRORLEVEL%==0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" %*
)

set "EXIT_CODE=%ERRORLEVEL%"

rem Ignore normal exit (0) and Ctrl+C termination (-1073741510 / 0xC000013A)
if not "%EXIT_CODE%"=="0" (
  if not "%EXIT_CODE%"=="-1073741510" (
    echo.
    echo [ERROR] Script exited unexpectedly with code %EXIT_CODE%.
    pause
  )
)

endlocal & exit /b %EXIT_CODE%
