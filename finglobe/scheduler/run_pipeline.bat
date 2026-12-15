@echo off
REM FinGlobe single-run entry (called by Windows scheduled tasks)
REM Usage: run_pipeline.bat morning|midday|evening|weekly
REM Log: data\pipeline.log
cd /d "%~dp0..\pipeline"

if /i "%1"=="weekly" goto weekly
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" run_daily.py --window %1 >> "%~dp0..\data\pipeline.log" 2>&1
goto end

:weekly
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" run_daily.py --weekly >> "%~dp0..\data\pipeline.log" 2>&1

:end
