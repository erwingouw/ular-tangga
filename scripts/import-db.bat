@echo off
setlocal
cd /d "%~dp0\.."

if not exist "C:\xampp\mysql\bin\mysql.exe" (
  echo [ERROR] C:\xampp\mysql\bin\mysql.exe tidak ditemukan.
  echo Silakan impor database\schema.sql melalui phpMyAdmin.
  pause
  exit /b 1
)

echo Mengimpor database\schema.sql ke MariaDB/MySQL XAMPP...
"C:\xampp\mysql\bin\mysql.exe" -u root < "database\schema.sql"
if errorlevel 1 (
  echo [ERROR] Gagal mengimpor schema. Pastikan MySQL di XAMPP sedang berjalan.
  pause
  exit /b 1
)

echo [OK] Database lan_board_race berhasil diimpor.
pause
