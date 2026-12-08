@echo off
setlocal
cd /d "%~dp0\.."

node -e "const fs=require('fs'),c=require('crypto'); const s=c.randomBytes(32).toString('hex'); for (const [src,dst] of [['.env.example','.env'],['websocket/.env.example','websocket/.env']]) { if (!fs.existsSync(dst)) { const txt=fs.readFileSync(src,'utf8').replace(/change_this_to_a_long_random_64_char_secret_key_for_lan_play_only/g,s); fs.writeFileSync(dst,txt); console.log('[OK] Dibuat: '+dst); } else { console.log('[SKIP] Sudah ada: '+dst); } }"
