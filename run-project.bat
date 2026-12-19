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

rem Pause when a setup error would otherwise close the launcher window.
if not "%EXIT_CODE%"=="0" (
  if not "%EXIT_CODE%"=="-1073741510" (
    if not "%EXIT_CODE%"=="130" (
      echo.
      echo [ERROR] Green Hospital startup failed. See the message above.
      if "%~1"=="" pause
    )
  )
)

endlocal & exit /b %EXIT_CODE%
