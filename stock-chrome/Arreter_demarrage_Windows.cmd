@echo off
echo Cette operation supprime uniquement la tache de relance Portail+.
echo Pour arreter les recherches, desactivez egalement la veille dans l'extension.
set /p "confirm=Confirmer (O/N) ? "
if /I not "%confirm%"=="O" exit /b 0
powershell.exe -NoProfile -NonInteractive -Command "Unregister-ScheduledTask -TaskName 'PortailPlus Veille Chrome' -Confirm:$false -ErrorAction Stop"
if errorlevel 1 echo Impossible de retirer la tache. Contactez votre administrateur.
pause
