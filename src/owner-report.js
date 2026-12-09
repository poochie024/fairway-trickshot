// One bounded read for the owner dashboard. Indexes on created_at / updated_at
// keep each query to the LIMIT rows instead of a full table scan.
export const OWNER_LIMITS = { accounts: 100, rounds: 400, events: 150 };

const MODE_NAME = { hard: 'Retry', hardcore: 'Hardcore', normal: 'Par 3' };

function modeName(mode) {
  return MODE_NAME[mode] || mode || 'Unknown';
}

function blankMode() {
  return { rounds: 0, makes: 0, misses: 0, quits: 0, holes: {} };
}

function holeRow(map, hole) {
  const key = String(hole);
  if (!map[key]) map[key] = { hole: Number(hole) || 0, makes: 0, misses: 0, reached: 0 };
  return map[key];
}

function addEconomy(bucket, item) {
  const flow = item.flow || 'other';
  const action = item.action || 'event';
  if (!bucket[flow]) bucket[flow] = {};
  bucket[flow][action] = (bucket[flow][action] || 0) + 1;
}

export async function ownerReport(db) {
  const accountsQ = await db.prepare(
    `SELECT id, name, sessions, active_days, first_day, last_day
     FROM accounts ORDER BY updated_at DESC LIMIT ?`,
  ).bind(OWNER_LIMITS.accounts).all();
  const roundsQ = await db.prepare(
    `SELECT account_id, mode, status, qualifies, reason, created_at, finished_at
     FROM rounds ORDER BY created_at DESC LIMIT ?`,
  ).bind(OWNER_LIMITS.rounds).all();
  const eventsQ = await db.prepare(
    `SELECT account_id, payload_json, created_at
     FROM events ORDER BY created_at DESC LIMIT ?`,
  ).bind(OWNER_LIMITS.events).all();

  const accounts = accountsQ.results || [];
  const rounds = roundsQ.results || [];
  const events = eventsQ.results || [];
  const names = new Map(accounts.map((a) => [a.id, a.name]));

  let sessions = 0;
  let returned = 0;
  const days = new Set();
  for (const a of accounts) {
    sessions += a.sessions || 0;
    if ((a.active_days || 0) >= 2) returned++;
    if (a.first_day) days.add(a.first_day);
    if (a.last_day) days.add(a.last_day);
  }

  const byMode = { hard: blankMode(), hardcore: blankMode(), normal: blankMode() };
  const verification = { verified: 0, rejected: 0, pending: 0, open: 0, other: 0, allowlist: 0 };
  const recent = [];
  for (const r of rounds) {
    const slot = byMode[r.mode] || (byMode[r.mode] = blankMode());
    slot.rounds++;
    const status = r.status || 'other';
    if (verification[status] != null) verification[status]++;
    else verification.other++;
    if (status === 'verified' && r.qualifies) verification.allowlist++;
    if (recent.length < 8 && (status === 'verified' || status === 'rejected' || status === 'pending')) {
      recent.push({
        name: names.get(r.account_id) || 'Player',
        mode: modeName(r.mode),
        modeId: r.mode,
        status,
        qualifies: !!r.qualifies,
        at: r.finished_at || r.created_at,
        reason: r.reason || '',
      });
    }
  }

  const economy = {};
  const par3Economy = {};
  const quits = {};
  for (const ev of events) {
    let payload = {};
    try { payload = JSON.parse(ev.payload_json || '{}'); } catch (e) { payload = {}; }
    for (const h of payload.holes || []) {
      const slot = byMode[h.mode] || (byMode[h.mode] = blankMode());
      const row = holeRow(slot.holes, h.hole);
      row.makes += h.makes || 0;
      row.misses += h.misses || 0;
      row.reached = Math.max(row.reached, h.reached || h.hole || 0);
      slot.makes += h.makes || 0;
      slot.misses += h.misses || 0;
    }
    for (const item of payload.economy || []) {
      addEconomy(economy, item);
      if (item.mode === 'normal') addEconomy(par3Economy, item);
    }
    const quitList = Array.isArray(payload.quits) ? payload.quits : (payload.quit ? [payload.quit] : []);
    for (const q of quitList) {
      if (!q) continue;
      const slot = byMode[q.mode] || (byMode[q.mode] = blankMode());
      slot.quits++;
      const key = `${q.mode || '?'}|${q.hole || '?'}|${q.reason || 'left'}`;
      quits[key] = quits[key] || { mode: modeName(q.mode), modeId: q.mode || '', hole: q.hole, reason: q.reason || 'left', count: 0 };
      quits[key].count++;
    }
  }

  function packMode(id) {
    const slot = byMode[id] || blankMode();
    const holes = Object.values(slot.holes).sort((a, b) => a.hole - b.hole);
    return { id, name: modeName(id), rounds: slot.rounds, makes: slot.makes, misses: slot.misses, quits: slot.quits, holes };
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    limits: OWNER_LIMITS,
    reads: { accounts: accounts.length, rounds: rounds.length, events: events.length },
    retention: {
      accounts: accounts.length,
      sessions,
      returned,
      daysSeen: days.size,
      note: `Latest ${OWNER_LIMITS.accounts} accounts.`,
    },
    par3: { ...packMode('normal'), economy: par3Economy, openUntilMint: true },
    modes: [packMode('hard'), packMode('hardcore'), packMode('normal')],
    economy,
    quits: Object.values(quits).sort((a, b) => b.count - a.count).slice(0, 12),
    verification,
    recent,
  };
}
