@echo off
setlocal
set "ROOT=%LOCALAPPDATA%\PortailPlusVeille"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" (
 echo Google Chrome n'est pas installe. Installez Chrome depuis le site officiel.
 exit /b 1
)
if not exist "%ROOT%\ChromeProfile" mkdir "%ROOT%\ChromeProfile"
if /I "%~1"=="setup" (
 start "" "%CHROME%" --user-data-dir="%ROOT%\ChromeProfile" chrome://extensions
) else (
 start "" "%CHROME%" --user-data-dir="%ROOT%\ChromeProfile"
)
