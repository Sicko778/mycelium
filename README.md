# Mycelium

A text-first incremental game. You are a fungus spreading through a forest; the forest fights back.

## Play

Download [Mycelium-windows.zip](https://sicko778.github.io/mycelium/desktop/Mycelium-windows.zip), unzip it, and run
`Mycelium-win_x64.exe` (keep `resources.neu` next to it). Windows may warn that it's unsigned: More info → Run anyway.

The game offers updates by itself when a new version is out, and your save carries over.

## Develop

Every push to `main` tests the game and publishes the app through GitHub Actions (`.github/workflows/deploy.yml`).

```bash
npm install
npm run dev       # http://localhost:5174 (or double-click Start Mycelium.bat)
npm test          # rules + UI smoke tests
npm run balance   # bots play simulated hours and report pacing
npm run exe       # the app in desktop/dist/Mycelium-windows.zip (version 0.1.0, so it offers the latest on first launch)
```
