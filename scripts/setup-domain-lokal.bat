@echo off
setlocal
title Setup Domain Lokal - http://ular-tangga.com

net session >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Skrip ini harus dijalankan sebagai Administrator!
  echo Klik kanan file ini -^> "Run as administrator".
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js tidak ditemukan di PATH.
  pause
  exit /b 1
)

set "HOSTS_FILE=%SystemRoot%\System32\drivers\etc\hosts"
set "VHOSTS_FILE=C:\xampp\apache\conf\extra\httpd-vhosts.conf"
set "APP_DIR=%~dp0.."
for %%I in ("%APP_DIR%") do set "APP_DIR=%%~fI"

node -e "const fs=require('fs');const hostsPath=process.argv[1];const vhostsPath=process.argv[2];const appDir=process.argv[3].replace(/\\\\/g,'/');let h=fs.readFileSync(hostsPath,'utf8');if(!/^\s*127\.0\.0\.1\s+ular-tangga\.com(\s|$)/m.test(h)){fs.copyFileSync(hostsPath,hostsPath+'.bak');h=h.replace(/\s*$/,'\r\n127.0.0.1       ular-tangga.com\r\n127.0.0.1       www.ular-tangga.com\r\n');fs.writeFileSync(hostsPath,h,'utf8');console.log('[OK] Ditambahkan ke hosts: ular-tangga.com');}else{console.log('[SKIP] ular-tangga.com sudah ada di hosts.');}if(fs.existsSync(vhostsPath)){let v=fs.readFileSync(vhostsPath,'utf8');if(!/ServerName\s+ular-tangga\.com/i.test(v)){fs.copyFileSync(vhostsPath,vhostsPath+'.bak');const hasDefault=/^\s*<VirtualHost\s+\*:80>/m.test(v);let add='\r\n';if(!hasDefault){add+='<VirtualHost *:80>\r\n    ServerName localhost\r\n    DocumentRoot \"C:/xampp/htdocs\"\r\n    <Directory \"C:/xampp/htdocs\">\r\n        Options Indexes FollowSymLinks Includes ExecCGI\r\n        AllowOverride All\r\n        Require all granted\r\n    </Directory>\r\n</VirtualHost>\r\n\r\n';}add+='<VirtualHost *:80>\r\n    ServerName ular-tangga.com\r\n    ServerAlias www.ular-tangga.com\r\n    DocumentRoot \"'+appDir+'\"\r\n    <Directory \"'+appDir+'\">\r\n        Options FollowSymLinks\r\n        AllowOverride All\r\n        Require all granted\r\n    </Directory>\r\n</VirtualHost>\r\n';fs.writeFileSync(vhostsPath,v.replace(/\s*$/,'')+add,'utf8');console.log('[OK] VirtualHost ular-tangga.com ditambahkan ke '+vhostsPath);}else{console.log('[SKIP] VirtualHost ular-tangga.com sudah ada.');}}else{console.log('[WARN] File httpd-vhosts.conf tidak ditemukan di '+vhostsPath);}" "%HOSTS_FILE%" "%VHOSTS_FILE%" "%APP_DIR%"

if errorlevel 1 (
  echo [ERROR] Gagal memperbarui konfigurasi domain lokal.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   SELESAI! Langkah terakhir:
echo   1. Buka XAMPP Control Panel -> Stop lalu Start APACHE.
echo   2. Jika WebSocket sedang jalan, jalankan stop-server.bat
echo      lalu jalankan start-server.bat lagi.
echo   3. Buka browser ke: http://ular-tangga.com
echo      Admin Panel:     http://ular-tangga.com/pages/admin-login.php
echo ========================================================
pause
