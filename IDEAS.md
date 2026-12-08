# Ideas

## Themes

The engine has no theme. Everything lives in `src/content.ts`, so any of these is a rename plus new flavor text.
Pick one where **"the world fights back"** and **"going dormant"** both make sense.

| theme | chain | ground / threat | dormancy |
|---|---|---|---|
| **Mycelium** (current) | hypha → knot → mat → fruiting body → fairy ring → elder bloom → undermind | ground / the forest | go dormant |
| **Grey goo** | nanite → assembler → foundry → arcology → planet-eater → Dyson swarm | mass / the solar authority | power down, look like debris |
| **Lich** | skeleton → ghoul → wight → necromancer → bone colossus → dread court | graveyards / paladins | sleep in the crypt |
| **Cult** | whisper → believer → preacher → congregation → cathedral → avatar | converts / the inquisition | go underground |
| **Haunting** | cold spot → poltergeist → wraith → haunted house → ghost town → the hollow | fear / exorcists | lie quiet |
| **Nightmare** | bad dream → recurring dream → night terror → shared dream → dreamscape | sleepers / lucid dreamers | let them wake |
| **Abyss** | polyp → reef → kelp forest → leviathan → trench god | seabed / fishing fleets | sink deeper |

## What makes it different from Swarm Simulator (already in)

1. **Upkeep and starvation.** Swarm Sim never asks you to feed anything. Here, overbuilding high tiers kills you.
2. **The world fights back.** Threat, purges, and a defense that falls behind the more you take.
3. **Dormancy.** An active choice: trade time for safety. Idle play and active play get different results.
4. **Ground gates the top tiers**, so you can't avoid poking the bear.

## Next features, in the order I'd build them

1. ~~**Prestige: Sporulate.**~~ Done: genes and nine mutations. Next steps for it: mutations that unlock new mechanics
   (not just bigger numbers), and a second prestige layer once mutations start to max out.
2. **Purge types with counters.** Announce *which* purge is coming: wildfire burns surface growths (fruit, rings), frost kills
   anything bought in the last minute, beetles eat one tier. Each has its own counter (dig deep, stop buying, decoy). Purges become
   puzzles you prepare for, not just a tax.
3. **Seasons.** A 20-minute cycle. Spring: +growth. Summer: +threat. Autumn: leaf fall, huge nutrients. Winter: double upkeep.
   Plan purchases around it. Offline time goes through seasons too.
4. **Biomes per prestige.** Each Sporulate lands you somewhere new, with rules that change: a swamp (spores spread free, upkeep ×2),
   a city (no ground from rot; you crack concrete instead), tundra (permanent winter, almost no threat), a battlefield (corpses = nutrients).
   Each run becomes a new puzzle.
5. **Mutations with a price.** Choose 1 of 3 each run. "Parasitic: ×3 output, ×5 upkeep." "Bioluminescent: spores ×2, threat ×2."
   "Patient: nothing grows while you watch; ×10 offline."
6. **Challenges.** Restricted runs (no sclerotia, no dormancy, permanent winter) that award permanent bonuses. This is where the
   "it shouldn't be easy" crowd lives.
7. **A map.** A grid of forest tiles you claim with ground. Tiles have features: a dead stag (nutrient burst), an old oak (resists,
   but huge payoff), a stream (spreads spores to neighbors), an anthill (starts purges). The first real visual layer.
8. **The Undermind speaks.** Log lines at milestones that tell a story. It starts wanting things: quests that ask you to reach a
   state ("hold 0 sclerotia through a purge") for rewards.
9. **Earned automation.** Autobuyers unlocked through prestige, not given. Late-game QoL reads as a reward.
10. **Achievements** with small permanent bonuses (+1% each). Cheap to add, keeps people chasing.

## Making it look better later (text first, then layer up)

- Number notation setting (suffixes / scientific / engineering).
- Tiny ASCII growth diagram that fills in as tiers unlock.
- Threat bar pulses and the screen edges darken before a purge.
- Sound: a low hum that rises with threat; a crackle on purge.
- A map canvas (idea 7) as the first real graphics.

## Tech debt to pay before it bites

- **Numbers past 1e308.** Plain JS numbers turn into `Infinity` there. With prestige you'll get there. Switch to
  `break_infinity.js` (fast, made for idle games) and route all math through a few helpers.
- **Offline catch-up** steps one second at a time (12h = 43,200 steps, still fast). If later systems make a tick expensive, use
  bigger steps when nothing is close to a purge or starvation.
- **Save versioning.** `deserialize` merges onto a fresh game, which covers added fields. Bump `version` and migrate when
  you rename or remove something.
