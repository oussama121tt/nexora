@echo off
cd /d "%~dp0"
where python >/dev/null 2>/dev/null && (python app.py) || (py -3 app.py)
pause
