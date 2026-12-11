@echo off
cd /d C:\Users\User\liciteagora
npx tsx scripts/rodar-prospeccao-hoje.ts --limite=700 >> prospeccao-diaria.log 2>&1
