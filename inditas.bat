@echo off
chcp 65001 >nul
title Bizly
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Elso inditas, telepites...
  python -m venv .venv
)
.venv\Scripts\python -c "import aiohttp, openpyxl, pyodbc" 2>nul || .venv\Scripts\python -m pip install -q -r requirements.txt
set PYTHONUTF8=1
.venv\Scripts\python -m raza %1
pause
