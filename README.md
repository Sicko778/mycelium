# Mycelium

A text-first incremental game. You are a fungus spreading through a forest; the forest fights back.

## Play

- **In a browser:** https://sicko778.github.io/mycelium/
- **Windows app:** download [Mycelium-windows.zip](https://sicko778.github.io/mycelium/desktop/Mycelium-windows.zip), unzip it, and run
  `Mycelium-win_x64.exe` (keep `resources.neu` next to it). Windows may warn that it's unsigned: More info → Run anyway.
  It runs offline, and updates itself at launch whenever a new version is out. Saves carry over.

Every push to `main` tests the game and publishes both through GitHub Actions (`.github/workflows/deploy.yml`).

## Develop

```bash
npm install
npm run dev       # http://localhost:5174 (or double-click Start Mycelium.bat)
npm test          # rules + UI smoke tests
npm run balance   # bots play 8 simulated hours and report pacing (npm run balance -- 16 for longer)
npm run balance -- 4 --runs 6   # six 4-hour runs, sporulating after each
npm run exe       # Windows app in desktop/dist/Mycelium-windows.zip (version 0.1.0, so it updates itself on first launch)
```

## How it plays

- **Chain.** Hyphae make nutrients. Knots grow hyphae, mats grow knots, and so on up seven tiers. Higher tiers also cost some of the tier below.
- **Spores.** Every growth costs one spore whatever its size, and each sporangium costs 50% more than the last. Spend spores on your biggest growths.
- **Upkeep.** Everything above a hypha eats nutrients. Run out and 5% of every eater dies each second.
- **Ground and threat.** Rot breaks ground, which the top tiers need. Breaking ground makes the forest notice you. When the threat bar fills, a purge destroys part of everything except sporangia.
- **Sporulating (prestige).** Once a run is worth a gene, you can reset it for **genes**, paid on a log curve of the nutrients
  that run made. Genes buy permanent **mutations**: more hypha output, spores, ground, shield, lower upkeep, slower threat, a
  head start, cheaper sporangia, longer offline progress.
- **Answers to threat.** Sclerotia soften purges, but the forest needs more of them the more ground you hold. Going dormant pauses everything and drains threat. You trade time for safety.

## Layout

- `src/content.ts`: **every name and number.** Reskin or rebalance here.
- `src/engine.ts`: the rules. Pure functions on a plain state object, no DOM.
- `src/ui.ts`: the page, the Help screen and the pop-up notices. Rebuilt when its shape changes, otherwise only numbers refresh.
- `src/save.ts`: localStorage, export/import, old-save compatibility.
- `scripts/balance.ts`: the pacing bots. Run them after every balance change.

The bots took roughly this long to reach each tier ("idle" never goes dormant, "active" does):

| tier | idle bot | active bot |
|---|---|---|
| Mycelial Knot | 3m 40s | 3m 40s |
| Mycelial Mat | 10m | 10m |
| Fruiting Body | 16m | 16m |
| Fairy Ring | 33m | 49m |
| Elder Bloom | 2h 33m | 3h 17m |
| Undermind | over 12h | 5h 50m |

Purges, for a player who never goes dormant: the first at about 18 minutes, then one every ~15 minutes for the first two hours,
tightening to every ~8 minutes as you clear ground faster.

With prestige, the idle bot sporulating every 4 hours earns about 50 genes a run. Elder Blooms arrive at 2h 33m on the
first run, about 2h after one sporulation, and about 1h 25m after four.

See `IDEAS.md` for what to build next.
