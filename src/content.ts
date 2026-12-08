/**
 * Everything the player reads, and every balance number, lives in this file.
 * To reskin the game (bugs, robots, cultists…), change names and flavor text here; the engine never mentions fungus.
 */

export const GAME = {
  title: 'Mycelium',
  tagline: 'Rot the forest. The forest will fight back.',
};

export interface ResourceDef {
  id: string;
  name: string;
  /** Name for exactly one, if different. */
  one?: string;
  desc: string;
}

export const RESOURCES: ResourceDef[] = [
  { id: 'nutrients', name: 'Nutrients', one: 'Nutrient', desc: 'Pays for almost everything. Every growth above hyphae also eats some each second.' },
  { id: 'spores', name: 'Spores', one: 'Spore', desc: 'Every growth costs exactly one, from a hypha to an Undermind.' },
  { id: 'ground', name: 'Ground', desc: "Cleared by rot. The biggest growths need it, and clearing it draws the forest's attention." },
];

export type UnitGroup = 'mycelium' | 'spores' | 'rot' | 'defense';

export const GROUPS: { id: UnitGroup; name: string }[] = [
  { id: 'mycelium', name: 'Mycelium' },
  { id: 'spores', name: 'Sporangia' },
  { id: 'rot', name: 'Rot' },
  { id: 'defense', name: 'Defense' },
];

export interface UnitDef {
  id: string;
  name: string;
  plural: string;
  group: UnitGroup;
  desc: string;
  /** What one of these makes, and how many per second, before upgrades. */
  produces?: { id: string; rate: number };
  /** Cost of the first purchase. Keys are resource or unit ids. */
  cost: Record<string, number>;
  /** Each one owned multiplies the next one's cost by this. 1 (the default) means flat. */
  costGrowth?: number;
  /** Nutrients each one eats per second. If you run out, everything that eats starts dying. */
  upkeep?: number;
  /** How much of this a purge destroys: 1 = the full purge loss, 0 = untouched. */
  purgeExposure: number;
  /** Shown in the list once you have this much of something. */
  revealWhen: { id: string; amount: number } | 'start';
}

/** Order matters: the list shows units in this order. */
export const UNITS: UnitDef[] = [
  // The production chain: each tier grows the tier below it.
  {
    id: 'hypha', name: 'Hypha', plural: 'Hyphae', group: 'mycelium',
    desc: 'A single thread, digesting whatever it touches.',
    produces: { id: 'nutrients', rate: 1 },
    cost: { nutrients: 15, spores: 1 },
    purgeExposure: 1, revealWhen: 'start',
  },
  {
    id: 'knot', name: 'Mycelial Knot', plural: 'Mycelial Knots', group: 'mycelium',
    desc: 'Threads wound tight enough to sprout new threads.',
    produces: { id: 'hypha', rate: 0.15 },
    cost: { nutrients: 600, hypha: 20, spores: 1 }, upkeep: 1,
    purgeExposure: 1, revealWhen: { id: 'hypha', amount: 8 },
  },
  {
    id: 'mat', name: 'Mycelial Mat', plural: 'Mycelial Mats', group: 'mycelium',
    desc: 'A felted sheet under the leaf litter, knotting itself.',
    produces: { id: 'knot', rate: 0.05 },
    cost: { nutrients: 40_000, knot: 30, spores: 1 }, upkeep: 8,
    purgeExposure: 1, revealWhen: { id: 'knot', amount: 8 },
  },
  {
    id: 'fruit', name: 'Fruiting Body', plural: 'Fruiting Bodies', group: 'mycelium',
    desc: 'It pushes up into the light, where things can see it.',
    produces: { id: 'mat', rate: 0.02 },
    cost: { nutrients: 400_000, mat: 40, ground: 15, spores: 1 }, upkeep: 60,
    purgeExposure: 1, revealWhen: { id: 'mat', amount: 8 },
  },
  {
    id: 'ring', name: 'Fairy Ring', plural: 'Fairy Rings', group: 'mycelium',
    desc: 'A circle of fruit around dead grass. Nothing grows inside it but more of you.',
    produces: { id: 'fruit', rate: 0.008 },
    cost: { nutrients: 6e7, fruit: 30, ground: 150, spores: 1 }, upkeep: 500,
    purgeExposure: 1, revealWhen: { id: 'fruit', amount: 8 },
  },
  {
    id: 'elder', name: 'Elder Bloom', plural: 'Elder Blooms', group: 'mycelium',
    desc: 'Older than the trees around it. The trees are aware of this.',
    produces: { id: 'ring', rate: 0.003 },
    cost: { nutrients: 2e10, ring: 150, ground: 40_000, spores: 1 }, upkeep: 4000,
    purgeExposure: 1, revealWhen: { id: 'ring', amount: 8 },
  },
  {
    id: 'undermind', name: 'Undermind', plural: 'Underminds', group: 'mycelium',
    desc: 'The whole network, thinking. It has started to want things.',
    produces: { id: 'elder', rate: 0.001 },
    cost: { nutrients: 5e12, elder: 100, ground: 400_000, spores: 1 }, upkeep: 30_000,
    purgeExposure: 1, revealWhen: { id: 'elder', amount: 8 },
  },

  // Spores: the bottleneck. Cost rises with every one you own.
  {
    id: 'sporangium', name: 'Sporangium', plural: 'Sporangia', group: 'spores',
    desc: 'A swollen sac that bursts into spores.',
    produces: { id: 'spores', rate: 0.12 },
    cost: { nutrients: 40 }, costGrowth: 1.5,
    purgeExposure: 0, revealWhen: 'start',
  },

  // Rot: breaks down the forest floor into ground. Ground draws the forest's attention.
  {
    id: 'rot', name: 'Soft Rot', plural: 'Soft Rot', group: 'rot',
    desc: 'Turns fallen leaves to mush, slowly.',
    produces: { id: 'ground', rate: 0.04 },
    cost: { nutrients: 150, spores: 1 }, upkeep: 0.5,
    purgeExposure: 1, revealWhen: { id: 'hypha', amount: 30 },
  },
  {
    id: 'canker', name: 'Canker', plural: 'Cankers', group: 'rot',
    desc: 'Eats living bark. The forest takes this personally.',
    produces: { id: 'ground', rate: 1.2 },
    cost: { nutrients: 50_000, rot: 20, spores: 1 }, upkeep: 20,
    purgeExposure: 1, revealWhen: { id: 'rot', amount: 15 },
  },
  {
    id: 'blight', name: 'Blight', plural: 'Blights', group: 'rot',
    desc: 'Hollows out whole groves from the roots up.',
    produces: { id: 'ground', rate: 40 },
    cost: { nutrients: 2e7, canker: 25, spores: 1 }, upkeep: 600,
    purgeExposure: 1, revealWhen: { id: 'canker', amount: 15 },
  },

  // Defense: soaks up purges. Gets weaker as the forest learns.
  {
    id: 'sclerotium', name: 'Sclerotium', plural: 'Sclerotia', group: 'defense',
    desc: 'A hard, dormant knot that survives fire and frost.',
    cost: { nutrients: 500, spores: 1 }, upkeep: 0.2,
    purgeExposure: 0.5, revealWhen: { id: 'ground', amount: 1 },
  },
];

export type UpgradeEffect =
  | { kind: 'produce'; unit: string; mult: number }      // that unit's output × mult per level
  | { kind: 'cost'; unit: string; mult: number }         // every part of that unit's cost × mult per level
  | { kind: 'groupProduce'; group: UnitGroup; mult: number }
  | { kind: 'sporeBonus'; add: number }                   // spores +add per level (additive, 0.25 = +25%)
  | { kind: 'threat'; mult: number }                      // threat rise × mult per level
  | { kind: 'defense'; mult: number };                    // sclerotia count as × mult per level

export interface UpgradeDef {
  id: string;
  name: string;
  /** The unit page this upgrade shows up on. */
  on: string;
  desc: string;
  effect: UpgradeEffect;
  cost: Record<string, number>;
  costGrowth: number;
  /** No more levels past this. Leave unset for unlimited. */
  maxLevel?: number;
  /** Shown once you have this fraction of every cost. */
  revealAt?: number;
}

const chain = UNITS.filter((u) => u.group === 'mycelium');

export const UPGRADES: UpgradeDef[] = [
  ...chain.map((u): UpgradeDef => ({
    id: `${u.id}-vigor`, name: `${u.name} Vigor`, on: u.id,
    desc: `2x ${u.name.toLowerCase()} output`,
    effect: { kind: 'produce', unit: u.id, mult: 2 },
    cost: { nutrients: u.cost.nutrients * 25 }, costGrowth: 1000,
  })),
  ...chain.map((u): UpgradeDef => ({
    id: `${u.id}-efficiency`, name: `${u.name} Efficiency`, on: u.id,
    desc: `0.5x ${u.name.toLowerCase()} cost`,
    effect: { kind: 'cost', unit: u.id, mult: 0.5 },
    cost: { nutrients: u.cost.nutrients * 400 }, costGrowth: 1000, maxLevel: 2,
  })),
  {
    id: 'spore-sacs', name: 'Thicker Sacs', on: 'sporangium',
    desc: '2x spore output',
    effect: { kind: 'groupProduce', group: 'spores', mult: 2 },
    cost: { nutrients: 300 }, costGrowth: 200,
  },
  {
    id: 'colonize', name: 'Colonize', on: 'sporangium',
    desc: '+25% spore output',
    effect: { kind: 'sporeBonus', add: 0.25 },
    cost: { ground: 5 }, costGrowth: 2,
  },
  {
    id: 'enzymes', name: 'Digestive Enzymes', on: 'rot',
    desc: '2x ground from rot',
    effect: { kind: 'groupProduce', group: 'rot', mult: 2 },
    cost: { nutrients: 1500 }, costGrowth: 60,
  },
  {
    id: 'camouflage', name: 'Deep Growth', on: 'sclerotium',
    desc: 'Threat rises 20% slower',
    effect: { kind: 'threat', mult: 0.8 },
    cost: { ground: 25 }, costGrowth: 4, maxLevel: 5,
  },
  {
    id: 'hardening', name: 'Melanized Rind', on: 'sclerotium',
    desc: '1.5x shield per sclerotium',
    effect: { kind: 'defense', mult: 1.5 },
    cost: { nutrients: 3000 }, costGrowth: 40, maxLevel: 5,
  },
];

/** The forest's response. Tuned with `npm run balance`. */
export const THREAT = {
  /** Seconds for threat to fill from empty when you are only barely breaking ground. */
  baseFillSeconds: 900,
  /** Each tenfold increase in ground/s adds this much to the fill speed (1 = one more baseline). */
  perLog10GroundRate: 1,
  /** Fraction of exposed units one purge destroys with no defense. */
  purgeLoss: 0.4,
  /** Sclerotia needed to halve a purge. Grows as you take more ground: × (1 + ground taken / defenseGroundScale) ^ defenseGroundPower. */
  defenseHalf: 20,
  defenseGroundScale: 50,
  defenseGroundPower: 0.6,
  /** Seconds of dormancy to drain threat from full to empty. */
  dormantDrainSeconds: 600,
  /** Fraction of every eating unit that dies per second while you are starving. */
  starveRate: 0.05,
  /** Seconds before a purge that it gets announced. */
  warnSeconds: 30,
  purgeNames: ['Wildfire', 'Hard frost', 'Beetle swarm', 'Drought', 'Flood', 'Ant colony', 'Lightning strike'],
};

/**
 * The forest walls off the infection the longer a run lasts (real trees do this, it's called compartmentalization).
 * Once sporulating unlocks, growths make 1 / (1 + (run hours / hours) ^ steepness) of their normal growths, so a run
 * slows to a stall around `hours` and genes/min peaks there (about 2h 15m to 2h 45m with the bot).
 * It halves gene income per hour, so PRESTIGE.mult is 2 to keep the pace. `on` exists for the balance bot (RESIST=0).
 */
export const RESISTANCE = { on: true, hours: 2.5, steepness: 4 };

export const START = {
  amounts: { nutrients: 15, spores: 5, sporangium: 1 } as Record<string, number>,
  /** Offline progress is capped at this many hours. */
  offlineCapHours: 12,
};

// ---------- Help ----------

/** A point is plain text, or [bold term, text]. */
export type HelpPoint = string | [string, string];
export interface HelpSection { id: string; title: string; summary: string; points: HelpPoint[] }

const pctOf = (x: number) => `${Math.round(x * 100)}%`;
const minutes = (s: number) => `${Math.round(s / 60)} minutes`;
const sporangiumGrowth = pctOf((UNITS.find((u) => u.id === 'sporangium')!.costGrowth ?? 1) - 1);

export const HELP: HelpSection[] = [
  {
    id: 'basics', title: 'Basics',
    summary: 'Grow as large as you can. The forest will fight back.',
    points: [
      "Unlike most idle games, more isn't always better. Growths can starve, and the forest purges what you build. Keeping the colony alive matters as much as growing it.",
      ['Nutrients', 'pay for almost everything.'],
      ['Spores', 'are needed for every growth, one each.'],
      ['Ground', 'is needed for the biggest growths.'],
      'Pick a growth in the list on the left to see what it does and buy it.',
    ],
  },
  {
    id: 'chain', title: 'Growth chain',
    summary: 'Each tier makes the one below it.',
    points: [
      'Hyphae make nutrients. Knots make hyphae. Mats make knots, and so on.',
      'Each tier also costs some of the tier below it.',
      'Climbing trades output now for faster growth later.',
    ],
  },
  {
    id: 'spores', title: 'Spores',
    summary: 'One spore per growth, whatever its size.',
    points: [
      'A hypha and an Undermind both cost one spore, though upgrades can lower that.',
      'So spend them on the highest tier you can afford.',
      `Sporangia make spores. Each one costs ${sporangiumGrowth} more than the last.`,
    ],
  },
  {
    id: 'starving', title: 'Upkeep and starving',
    summary: 'Big growths eat. Run out of food and they die.',
    points: [
      'Everything above hyphae eats nutrients every second.',
      "Each growth's page shows your total upkeep against your income.",
      ['Starving:', `if upkeep outruns income, ${pctOf(THREAT.starveRate)} of everything that eats dies each second.`],
      ['Fix it', 'by buying hyphae, or by buying fewer eaters.'],
    ],
  },
  {
    id: 'threat', title: 'Threat and purges',
    summary: 'Clearing ground angers the forest.',
    points: [
      'Threat starts rising the first time you clear ground.',
      'The faster you clear, the faster it rises.',
      ['Purge:', `when the bar fills, the forest destroys a share of every growth (${pctOf(THREAT.purgeLoss)} with no shield).`],
      'Sporangia are spared. Sclerotia lose half as much.',
      'You get a warning shortly before a purge hits.',
    ],
  },
  {
    id: 'defense', title: 'Defense',
    summary: 'Ways to soften a purge, or avoid one.',
    points: [
      ['Sclerotia', "shield you from purges. The shield you need grows with all the ground you've ever taken."],
      ['Going dormant', `freezes everything and drains threat, full to empty in ${minutes(THREAT.dormantDrainSeconds)}. It costs you time.`],
      ['Upgrades', 'can slow how fast threat rises and make your shield stronger.'],
    ],
  },
  {
    id: 'upgrades', title: 'Upgrades',
    summary: 'Every growth has its own.',
    points: [
      "They're at the bottom of each growth's page.",
      'A dot next to a growth in the list means one is affordable.',
      'They can raise what a growth makes, or lower what it costs.',
      'Some have a level cap, shown next to their name.',
    ],
  },
  {
    id: 'away', title: 'Time away',
    summary: 'The game keeps going without you.',
    points: [
      'It saves every 15 seconds.',
      `While closed, it runs for up to ${START.offlineCapHours} hours, purges and starving included. Upgrades can extend this.`,
    ],
  },
  {
    id: 'tips', title: 'Tips',
    summary: 'A few things worth knowing early.',
    points: [
      'Save spores for the highest tier you can afford.',
      'More rot means more ground, and sooner purges.',
    ],
  },
];

// ---------- Prestige: sporulating for genes ----------

export const PRESTIGE = {
  /** The currency, as the player sees it. */
  currency: 'Genes',
  one: 'Gene',
  desc: 'Burst, scatter on the wind, and take root again. Everything resets except your genes and mutations.',
  /**
   * Genes for a run, with x = log10(nutrients made this run) − base:
   * floor(x ^ power + 10 ^ (x / divisor) − 1). The first part leads early, the second never flattens out.
   * 1e8 → 1, 1e12 → 14, 1e20 → 66, 1e30 → 184, 1e40 → 426, 1e50 → 1,145.
   * Good play multiplies nutrients so hard that 10 made genes snowball out of control within a day; 15 climbs steadily.
   */
  base: 7,
  power: 1.6,
  /** Flat multiplier on every gene payout, applied before rounding down. 2 makes up for RESISTANCE. */
  mult: 2,
  /** Smaller grows faster late: the second part multiplies by 10 every `divisor` powers of ten. */
  divisor: 15,
  /** Spore output +this per gene ever earned (spent or not). 0.01 = +1% each, added up. */
  sporesPerGene: 0.01,
};

export type MutationEffect =
  | { kind: 'groupOutput'; group: UnitGroup; add: number }   // that group's output +add per level (additive)
  | { kind: 'unitOutput'; unit: string; add: number }         // one unit's output +add per level (additive)
  | { kind: 'upkeep'; sub: number }                           // all upkeep -sub per level, adding up
  | { kind: 'threat'; sub: number }                           // threat rise -sub per level, adding up
  | { kind: 'shield'; add: number }                           // shield +add per level (additive)
  | { kind: 'resistLater'; add: number }                      // resistance sets in +add later per level (additive)
  | { kind: 'headStart'; amounts: Record<string, number> }    // extra starting amounts per level
  | { kind: 'costGrowth'; unit: string; sub: number }         // that unit's price growth −sub per level
  | { kind: 'offline'; hours: number }                        // offline cap +hours per level
  | { kind: 'genes'; add: number }                            // genes from sporulating +add per level (additive)
  | { kind: 'automation'; feature: 'autoUpgrade' };           // unlocks an automation (one level)

export interface MutationDef {
  id: string;
  name: string;
  desc: string;
  effect: MutationEffect;
  /** Genes for the first level. */
  cost: number;
  /** Price of level n is cost × costGrowth^(n−1). For capped mutations. */
  costGrowth?: number;
  /** Price of level n is cost × n^costPower. For uncapped mutations, so late levels stay in reach. */
  costPower?: number;
  maxLevel?: number;
}

export const MUTATIONS: MutationDef[] = [
  {
    id: 'polyploidy', name: 'Polyploidy', desc: '+10% genes when you sporulate',
    effect: { kind: 'genes', add: 0.1 }, cost: 10, costPower: 2,
  },
  {
    id: 'vigorous', name: 'Vigorous Strain', desc: '+50% nutrients from hyphae',
    effect: { kind: 'unitOutput', unit: 'hypha', add: 0.5 }, cost: 1, costPower: 1.5,
  },
  {
    id: 'fertile', name: 'Fertile Spores', desc: '+50% spore output',
    effect: { kind: 'groupOutput', group: 'spores', add: 0.5 }, cost: 2, costPower: 1.5,
  },
  {
    id: 'head-start', name: 'Head Start', desc: 'Start each run with +2 sporangia, +25 spores and +500 nutrients',
    effect: { kind: 'headStart', amounts: { sporangium: 2, spores: 25, nutrients: 500 } }, cost: 2, costGrowth: 2.275, maxLevel: 5,
  },
  {
    id: 'rot-bloom', name: 'Rot Bloom', desc: '+50% ground from rot',
    effect: { kind: 'groupOutput', group: 'rot', add: 0.5 }, cost: 2, costPower: 1.5,
  },
  {
    id: 'lean', name: 'Lean Metabolism', desc: 'Upkeep 10% lower',
    effect: { kind: 'upkeep', sub: 0.1 }, cost: 3, costGrowth: 2.02, maxLevel: 6,
  },
  {
    id: 'quiet', name: 'Quiet Growth', desc: 'Threat rises 10% slower',
    effect: { kind: 'threat', sub: 0.1 }, cost: 3, costGrowth: 2.02, maxLevel: 6,
  },
  {
    id: 'thick-walls', name: 'Thick Walls', desc: '+50% shield from sclerotia',
    effect: { kind: 'shield', add: 0.5 }, cost: 3, costPower: 1.5,
  },
  {
    // Capped on purpose: uncapped, the bot buys thousands of levels and runs (and genes) run away.
    id: 'deep-roots', name: 'Deep Roots', desc: 'Resistance sets in 10% later',
    effect: { kind: 'resistLater', add: 0.1 }, cost: 10, costGrowth: 2.5, maxLevel: 5,
  },
  {
    id: 'spore-economy', name: 'Spore Economy', desc: '-5% sporangium price creep',
    effect: { kind: 'costGrowth', unit: 'sporangium', sub: 0.05 }, cost: 5, costGrowth: 2, maxLevel: 5,
  },
  {
    id: 'patience', name: 'Patience', desc: '+4 hours max offline time',
    effect: { kind: 'offline', hours: 4 }, cost: 5, costGrowth: 2.275, maxLevel: 3,
  },
  {
    id: 'instinct', name: 'Instinct', desc: 'Unlocks Automation',
    effect: { kind: 'automation', feature: 'autoUpgrade' }, cost: 30, costGrowth: 1, maxLevel: 1,
  },
];

HELP.splice(HELP.length - 1, 0, {
  id: 'prestige', title: 'Sporulating',
  summary: 'Start over, stronger.',
  points: [
    'Sporulating resets your growths, resources, upgrades, threat and ground.',
    ['Genes', 'are what you earn, based on the nutrients you made this run.'],
    ['Mutations', 'cost genes and carry into every run after.'],
    `Every gene you earn also gives +${PRESTIGE.sporesPerGene * 100}% spore output for good, even after you spend it.`,
  ],
}, {
  id: 'resistance', title: 'Resistance',
  summary: 'The forest walls you off the longer a run lasts.',
  points: [
    'It starts once you can sporulate.',
    'Barely noticeable for the first hour, then growths multiply slower and slower until the run stalls.',
    'Sporulating starts it over.',
    ['Deep Roots', 'is a mutation that makes it set in later.'],  ],
});
