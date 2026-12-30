@echo off
setlocal
rem Exit unless a weekday between 07:00 and 17:00 Paris time.
rem Inspect only process names/command lines to identify the dedicated profile.
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $now=[TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow,'Romance Standard Time'); if($now.DayOfWeek -in @('Saturday','Sunday') -or $now.Hour -lt 7 -or $now.Hour -ge 17){exit 2}; $profile=Join-Path $env:LOCALAPPDATA 'PortailPlusVeille\ChromeProfile'; $running=Get-CimInstance Win32_Process -Filter 'Name=''chrome.exe''' | Where-Object {$_.CommandLine -and $_.CommandLine.IndexOf($profile,[StringComparison]::OrdinalIgnoreCase) -ge 0}; if($running){exit 2}; exit 0"
if errorlevel 1 exit /b 0
call "%LOCALAPPDATA%\PortailPlusVeille\Ouvrir_Chrome_veille.cmd"
