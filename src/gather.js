// Tunable gathering numbers. Placeholders from the MVP spec, kept in one object.
// Crafted-item buyback prices arrive with crafting (Stage 3); the shop does not buy raw materials.
export const GATHER = {
  nodeRadius: 0.6,
  unitsPerNode: 1,
  nodesPerHoleMin: 1,
  nodesPerHoleMax: 2,
  dailyNodeCap: 30,
  /** Daily counts reset when the local calendar date changes. */
  dayResetsAtLocalMidnight: true,
  bagCapacity: 20,
  /** Shop-bought units use the same bag capacity as gathered ones. */
  soulboundCountsTowardBag: true,
  startingGold: 50,
  shopAllowance: 3,
  /** Chests awarded per mode per local day. */
  chestDailyLimit: 3,
  /** Chance a zone roll is its rare, when that zone has one. */
  rareChance: 0.08,
  /** Split of the non-rare rock roll. */
  rockIronWeight: 0.6,
  prices: {
    bent_grass: 10,
    course_clover: 10,
    silica_sand: 12,
    iron: 15,
  },
  /** Empty until crafting exists. Keys would be crafted item ids, values the shop's buyback floor. */
  craftBuyback: {},
  chests: {
    normal: { common: [2, 4], gold: [10, 20] },
    // Trick Shot Retry. One uncommon at these odds, not a guaranteed rare.
    hard: { common: [2, 3], uncommonChance: 0.25, uncommonCount: 1, gold: [15, 30] },
    // Same odds as Retry, twice the haul. Not a better drop table.
    hardcore: { common: [4, 6], uncommonChance: 0.25, uncommonCount: 2, gold: [30, 60] },
  },
};

export const MATERIALS = {
  bent_grass: { id: 'bent_grass', name: 'Bent Grass', tier: 'common', shop: true },
  course_clover: { id: 'course_clover', name: 'Course Clover', tier: 'common', shop: true },
  silica_sand: { id: 'silica_sand', name: 'Silica Sand', tier: 'common', shop: true },
  iron: { id: 'iron', name: 'Iron', tier: 'common', shop: true },
  quartz: { id: 'quartz', name: 'Quartz', tier: 'uncommon', shop: false },
  water_moss: { id: 'water_moss', name: 'Water Moss', tier: 'uncommon', shop: false },
  rubber_composite: { id: 'rubber_composite', name: 'Rubber Composite', tier: 'uncommon', shop: false },
  heritage_herb: { id: 'heritage_herb', name: 'Heritage Herb', tier: 'rare', shop: false },
  rare_crystal: { id: 'rare_crystal', name: 'Rare Crystal', tier: 'rare', shop: false },
};

export const COMMONS = ['bent_grass', 'course_clover', 'silica_sand', 'iron'];
export const UNCOMMONS = ['quartz', 'water_moss', 'rubber_composite'];
export const RARES = ['heritage_herb', 'rare_crystal'];

const ZONE_RARE = { rough: 'heritage_herb', rock: 'rare_crystal' };

// Optional seeded roller for a stamped round. Defaults to Math.random, same odds either way.
let rng = Math.random;
export function setGatherRng(fn) { rng = typeof fn === 'function' ? fn : Math.random; }
function rnd() { return rng(); }

export function localDay(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function pick(list) { return list[Math.floor(rnd() * list.length)]; }
function randInt(min, max) { return min + Math.floor(rnd() * (max - min + 1)); }

/** Roll one material id from a candidate spot's zone. */
export function rollMaterial(zone) {
  if (zone === 'bunker') return 'silica_sand';
  if (zone === 'water_edge') return 'water_moss';
  if (zone === 'fringe') return pick(COMMONS);
  const rare = ZONE_RARE[zone];
  if (rare && rnd() < GATHER.rareChance) return rare;
  if (zone === 'rock') return rnd() < GATHER.rockIronWeight ? 'iron' : 'quartz';
  return pick(['bent_grass', 'course_clover']);
}

/** Pick 1–2 distinct candidate indexes. `forceAll` is the dev flag. */
export function activateSpots(spots, forceAll = false) {
  const n = spots.length;
  if (!n) return [];
  if (forceAll) return spots.map((_, i) => i);
  const count = Math.min(n, randInt(GATHER.nodesPerHoleMin, GATHER.nodesPerHoleMax));
  const idx = spots.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, count);
}

export function rollChest(mode) {
  const spec = GATHER.chests[mode] || GATHER.chests.normal;
  const items = [];
  if (spec.common) {
    const n = randInt(spec.common[0], spec.common[1]);
    for (let i = 0; i < n; i++) items.push(pick(COMMONS));
  }
  if (spec.uncommon) for (let i = 0; i < spec.uncommon; i++) items.push(pick(UNCOMMONS));
  if (spec.uncommonChance && rnd() < spec.uncommonChance) {
    const n = spec.uncommonCount || 1;
    for (let i = 0; i < n; i++) items.push(pick(UNCOMMONS));
  }
  if (spec.rareChance && rnd() < spec.rareChance) items.push(pick(RARES));
  const gold = spec.gold ? randInt(spec.gold[0], spec.gold[1]) : 0;
  return { mode, items, gold };
}

export function stackCounts(ids) {
  const map = {};
  for (const id of ids) map[id] = (map[id] || 0) + 1;
  return map;
}
