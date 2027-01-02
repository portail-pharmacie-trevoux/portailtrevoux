@echo off
setlocal
echo Installation Portail+ : profil Chrome dedie et demarrage automatique.
echo La tache s'executera sous votre compte Windows, uniquement si vous etes connecte.
echo Aucun mot de passe n'est demande ni enregistre par ce script.
set "ROOT=%LOCALAPPDATA%\PortailPlusVeille"
if not exist "%ROOT%\Extension" mkdir "%ROOT%\Extension"
for %%F in (manifest.json background.js inspection.js medifroid-worker.js medifroid-folder.js medifroid-report.js index.html options.js style.css README.md) do (
 copy /Y "%~dp0%%F" "%ROOT%\Extension\%%F" >nul || goto failed
)
for %%F in (Ouvrir_Chrome_veille.cmd Relancer_si_necessaire.cmd Arreter_demarrage_Windows.cmd) do (
 copy /Y "%~dp0%%F" "%ROOT%\%%F" >nul || goto failed
)
rem Register an interactive, non-elevated task for the CURRENT Windows account.
rem No stored credentials, no change to computer or browser security settings.
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $root=Join-Path $env:LOCALAPPDATA 'PortailPlusVeille'; $identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name; $script=Join-Path $root 'Relancer_si_necessaire.cmd'; $a=New-ScheduledTaskAction -Execute $env:ComSpec -Argument ('/d /c '+[char]34+[char]34+$script+[char]34+[char]34); $tr1=New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 5); $tr2=New-ScheduledTaskTrigger -AtLogOn -User $identity; $p=New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited; $s=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 2); Register-ScheduledTask -TaskName 'PortailPlus Veille Chrome' -Action $a -Trigger @($tr1,$tr2) -Principal $p -Settings $s -Force | Out-Null"
if errorlevel 1 goto failed
echo.
echo Demarrage automatique configure. Chrome va ouvrir le profil dedie.
echo Dans chrome://extensions, activez le mode developpeur et chargez le dossier :
echo %ROOT%\Extension
echo Puis associez le poste et connectez les grossistes dans Chrome.
call "%ROOT%\Ouvrir_Chrome_veille.cmd" setup
pause
exit /b 0
:failed
echo.
echo Installation incomplete. Ne considerez pas la veille active.
echo Si la politique Windows interdit la tache, faites intervenir votre administrateur informatique.
pause
exit /b 1
