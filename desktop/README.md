# Zone Rush – Desktop-Version (Windows)

1. Im Hauptordner das Spiel bauen: `npm run build`
2. Hier: `rm -rf game && cp -r ../dist game && npm install`
3. Programm packen: `npx electron-builder --win --x64 --dir` (erzeugt `release/win-unpacked`, Icon wird per `afterPack.mjs` gesetzt)
4. Installationsprogramm: `makensis installer.nsi` → `release/ZoneRush-Setup-1.0.0.exe`
