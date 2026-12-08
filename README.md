# Mycelium

A text-first incremental game. You are a fungus spreading through a forest; the forest fights back.

## Play

- **In a browser:** https://sicko778.github.io/mycelium/
- **Windows app:** download [Mycelium-windows.zip](https://sicko778.github.io/mycelium/desktop/Mycelium-windows.zip), unzip it, and run
  `Mycelium-win_x64.exe` (keep `resources.neu` next to it). Windows may warn that it's unsigned: More info → Run anyway.
  It runs offline. When a new version is out, the game offers to update. Saves carry over.

Every way of playing offers updates, including a copy downloaded with **Code → Download ZIP** and run with
`Start Mycelium.bat` (needs Node.js). A git clone never updates itself, so work in progress is safe.

Every push to `main` tests the game and publishes both through GitHub Actions (`.github/workflows/deploy.yml`).

## Develop

```bash
npm install
npm run dev       # http://localhost:5174 (or double-click Start Mycelium.bat)
npm test          # rules + UI smoke tests
npm run balance   # bots play simulated hours and report pacing
npm run exe       # Windows app in desktop/dist/Mycelium-windows.zip (version 0.1.0, so it offers the latest on first launch)
```
