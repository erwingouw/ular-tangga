@echo off
setlocal enabledelayedexpansion
title Ular Tangga Multiplayer — WebSocket Server

cd /d "%~dp0"

echo ========================================================
echo   ULAR TANGGA MULTIPLAYER - 20 PLAYERS EDITION
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js tidak ditemukan di PATH!
  echo Silakan instal Node.js LTS dari https://nodejs.org/ lalu coba lagi.
  pause
  exit /b 1
)

if not exist ".env" (
  echo [INFO] File .env belum ditemukan. Membuat konfigurasi awal otomatis...
  call "%~dp0scripts\setup-env.bat"
)

if not exist "websocket\node_modules" (
  echo [INFO] Menginstal dependensi Node.js di folder websocket...
  pushd "%~dp0websocket"
  call npm install
  if errorlevel 1 (
    popd
    echo [ERROR] npm install gagal.
    pause
    exit /b 1
  )
  popd
)

echo [INFO] Memeriksa port 8080...
netstat -ano | findstr ":8080 " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo [INFO] WebSocket server sudah berjalan pada port 8080.
  echo [INFO] Jika ingin restart, jalankan stop-server.bat terlebih dahulu.
  pause
  exit /b 0
)

echo [INFO] Alamat IP LAN terdeteksi pada komputer server:
node -e "const os=require('os'),path=require('path');const appDir=path.basename(process.cwd());const ifs=os.networkInterfaces();for(const [n,addrs] of Object.entries(ifs)){for(const a of addrs){if(a.family==='IPv4'&&!a.internal){console.log('  - '+n+': http://'+a.address+'/'+appDir+'/   (WS: ws://'+a.address+':8080)');}}}"
echo.
echo [INFO] Pastikan Apache dan MySQL di XAMPP Control Panel sudah berstatus RUNNING.
echo [INFO] Tekan Ctrl+C atau jalankan stop-server.bat untuk menghentikan WebSocket server.
echo.

cd /d "%~dp0websocket"
node server.js
pause
