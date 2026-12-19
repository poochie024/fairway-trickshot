// Gathering save, separate from trick-shot progress (fairway.trickshot.v1).
import { GATHER, MATERIALS, COMMONS, activateSpots, rollMaterial, rollChest, localDay } from './gather.js';

const KEY = 'fairway.gathering.v1';

function blank() {
  const bag = {};
  const soul = {};
  for (const id of Object.keys(MATERIALS)) { bag[id] = 0; soul[id] = 0; }
  return {
    gold: GATHER.startingGold,
    bag,
    soul,
    capacity: GATHER.bagCapacity,
    daily: { date: localDay(), nodes: 0 },
    shopDaily: { date: localDay(), bought: {} },
    chests: { date: localDay(), normal: 0, hard: 0, hardcore: 0, log: [] },
    round: {},
  };
}

function readStored() {
  const next = blank();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return next;
    const j = JSON.parse(raw);
    if (j && j.bag && j.soul) {
      return {
        ...next,
        ...j,
        bag: { ...next.bag, ...j.bag },
        soul: { ...next.soul, ...j.soul },
        daily: { ...next.daily, ...(j.daily || {}) },
        shopDaily: { ...next.shopDaily, ...(j.shopDaily || {}) },
        chests: { ...next.chests, ...(j.chests || {}) },
        round: j.round || {},
      };
    }
  } catch (e) { /* ignore */ }
  return next;
}

let data = readStored();

function persist() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } }

function rollDay() {
  if (!GATHER.dayResetsAtLocalMidnight) return;
  const day = localDay();
  if (data.daily.date !== day) data.daily = { date: day, nodes: 0 };
  if (data.shopDaily.date !== day) data.shopDaily = { date: day, bought: {} };
  if (data.chests.date !== day) data.chests = { ...data.chests, date: day, normal: 0, hard: 0, hardcore: 0 };
}

function usedUnits() {
  let n = 0;
  for (const id of Object.keys(MATERIALS)) n += (data.bag[id] || 0) + (GATHER.soulboundCountsTowardBag ? (data.soul[id] || 0) : 0);
  return n;
}

function room() { return Math.max(0, (data.capacity || GATHER.bagCapacity) - usedUnits()); }

function rollHole(spots, forceAll) {
  return activateSpots(spots || [], forceAll).map((index) => {
    const spot = spots[index];
    return { index, x: spot.x, z: spot.z, radius: spot.radius || GATHER.nodeRadius, zone: spot.zone, material: rollMaterial(spot.zone), got: false, ride: spot.ride || null };
  });
}

export const GatherSave = {
  data: () => data,
  gold: () => data.gold,
  used: usedUnits,
  capacity: () => data.capacity || GATHER.bagCapacity,
  bag: () => data.bag,
  soul: () => data.soul,
  nodesToday: () => { rollDay(); return data.daily.nodes; },
  shopBought: (id) => { rollDay(); return data.shopDaily.bought[id] || 0; },
  /** Active nodes for one hole. Rolls and stores them the first time this round asks. */
  nodesFor(courseId, hole, spots, forceAll = false) {
    rollDay();
    if (!data.round[courseId]) data.round[courseId] = { holes: {} };
    const pack = data.round[courseId];
    if (!pack.holes[hole] || (forceAll && pack.holes[hole].length !== (spots || []).length)) {
      pack.holes[hole] = rollHole(spots, forceAll);
      persist();
    }
    return pack.holes[hole];
  },
  beginRound(courseId, holesSpots, forceAll = false) {
    const holes = {};
    holesSpots.forEach((spots, i) => { holes[i + 1] = rollHole(spots, forceAll); });
    data.round[courseId] = { holes, started: Date.now() };
    persist();
  },
  collect(courseId, hole, index) {
    rollDay();
    const node = data.round[courseId] && data.round[courseId].holes[hole] && data.round[courseId].holes[hole].find((n) => n.index === index);
    if (!node || node.got) return { ok: false, reason: 'gone' };
    if (data.daily.nodes >= GATHER.dailyNodeCap) return { ok: false, reason: 'cap' };
    if (room() < GATHER.unitsPerNode) return { ok: false, reason: 'full' };
    node.got = true;
    data.bag[node.material] = (data.bag[node.material] || 0) + GATHER.unitsPerNode;
    data.daily.nodes += GATHER.unitsPerNode;
    persist();
    return { ok: true, material: node.material, count: GATHER.unitsPerNode };
  },
  buy(id) {
    rollDay();
    const mat = MATERIALS[id];
    if (!mat || !mat.shop) return { ok: false, reason: 'no' };
    const price = GATHER.prices[id];
    const bought = data.shopDaily.bought[id] || 0;
    if (bought >= GATHER.shopAllowance) return { ok: false, reason: 'allowance' };
    if (data.gold < price) return { ok: false, reason: 'gold' };
    if (room() < 1) return { ok: false, reason: 'full' };
    data.gold -= price;
    data.soul[id] = (data.soul[id] || 0) + 1;
    data.shopDaily.bought[id] = bought + 1;
    persist();
    return { ok: true, price, left: GATHER.shopAllowance - data.shopDaily.bought[id] };
  },
  awardChest(mode) {
    rollDay();
    if ((data.chests[mode] || 0) >= GATHER.chestDailyLimit) return { ok: false, reason: 'limit' };
    const drop = rollChest(mode);
    const kept = [];
    const left = [];
    for (const id of drop.items) {
      if (room() < 1) left.push(id);
      else { data.bag[id] = (data.bag[id] || 0) + 1; kept.push(id); }
    }
    data.gold += drop.gold;
    data.chests[mode] = (data.chests[mode] || 0) + 1;
    data.chests.log.push({ mode, day: data.chests.date, gold: drop.gold, kept, left });
    persist();
    return { ok: true, mode, gold: drop.gold, kept, left };
  },
  reload() { data = readStored(); },
  reset() { data = blank(); persist(); },
  /** Dev fill: a little of everything, soulbound commons, and extra gold. Leaves room to collect. */
  debugFill() {
    rollDay();
    for (const id of Object.keys(MATERIALS)) if ((data.bag[id] || 0) < 1 && room() > 0) data.bag[id] = 1;
    for (const id of COMMONS) if ((data.soul[id] || 0) < 1 && room() > 0) data.soul[id] = 1;
    if (data.gold < 80) data.gold = 80;
    persist();
  },
};
