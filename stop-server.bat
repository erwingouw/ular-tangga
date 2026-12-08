@echo off
setlocal
title Stop LAN Board Race WebSocket Server

echo Menghentikan WebSocket server pada port 8080...
set "FOUND=0"

for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":8080 " ^| findstr "LISTENING"') do (
  set "FOUND=1"
  echo Menghentikan proses PID %%P ...
  taskkill /PID %%P /F
)

if "%FOUND%"=="0" (
  echo Tidak ada proses server yang sedang berjalan pada port 8080.
) else (
  echo WebSocket server berhasil dihentikan.
)
pause
