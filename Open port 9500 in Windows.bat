@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
netsh advfirewall firewall delete rule name="Retium 9500" >nul 2>&1
netsh advfirewall firewall add rule name="Retium 9500" dir=in action=allow protocol=TCP localport=9500
echo.
echo Done. Port 9500 is allowed in Windows Firewall.
pause
