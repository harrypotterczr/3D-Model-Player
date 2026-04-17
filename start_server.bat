
cd /d "%~dp0"
start "" cmd /c "python -m http.server 8000 & exit"

timeout /t 3 /nobreak >nul

start http://localhost:8000/index.html

pause
