@echo off
REM ============================================================
REM FinGlobe scheduled tasks installer (run once)
REM   07:00 window 19:00~07:00 (overnight)
REM   14:00 window 07:00~14:00 (morning session)
REM   19:00 window 14:00~19:00 (afternoon session)
REM   Sun 19:05 weekly report
REM ============================================================
set SCRIPT_DIR=%~dp0

schtasks /Create /F /TN "FinGlobe-0700" /TR "\"%SCRIPT_DIR%run_pipeline.bat\" morning" /SC DAILY /ST 07:00
schtasks /Create /F /TN "FinGlobe-1400" /TR "\"%SCRIPT_DIR%run_pipeline.bat\" midday" /SC DAILY /ST 14:00
schtasks /Create /F /TN "FinGlobe-1900" /TR "\"%SCRIPT_DIR%run_pipeline.bat\" evening" /SC DAILY /ST 19:00
schtasks /Create /F /TN "FinGlobe-weekly" /TR "\"%SCRIPT_DIR%run_pipeline.bat\" weekly" /SC WEEKLY /D SUN /ST 19:05

echo Done. Query with: schtasks /Query /TN FinGlobe-0700
