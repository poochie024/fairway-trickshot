// Scorebook HTTP API. This file does not import physics. The Pages Functions
// pass opts.verify (functions/_lib/replay.js) now that Workers Paid is on.
// Without opts.verify, a finish is stored as pending.
import { guardSync, handleAuth } from './auth.js';
import { COURSE_IDS, isUuid, MODE_IDS, RULES } from './model.js';
import { ownerReport } from './owner-report.js';
import { OWNER_PAGE } from './owner-page.js';

const MAX_BODY = 700000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    },
  });
}

function limited(message) {
  return /exceeded D1|daily row|quota|too many/i.test(message || '');
}

function cleanName(name) {
  const s = String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24);
  return s || 'Roadside';
}

function serverSeed() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

function nowIso() {
  return new Date().toISOString();
}

async function readAccount(db, id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first();
}

async function readRound(db, id) {
  return db.prepare('SELECT * FROM rounds WHERE id = ?').bind(id).first();
}

function mineRow(row) {
  let score = null;
  try { score = row.score_json ? JSON.parse(row.score_json) : null; } catch (e) { score = null; }
  return {
    id: row.id,
    courseId: row.course_id,
    mode: row.mode,
    finished_at: row.finished_at,
    verification: {
      status: row.status === 'verified' || row.status === 'rejected' || row.status === 'pending' ? row.status : row.status,
      reason: row.reason || '',
      score,
      qualifies: !!row.qualifies,
    },
  };
}

async function leaderboard(db) {
  const out = [];
  for (const mode of ['hard', 'hardcore']) {
    const q = await db.prepare(
      `SELECT r.mode, r.score_json, r.finished_at, r.qualifies, a.name
       FROM rounds r JOIN accounts a ON a.id = r.account_id
       WHERE r.course_id = 'training' AND r.status = 'verified' AND r.qualifies = 1 AND r.mode = ?
       ORDER BY r.sort_key ASC
       LIMIT 12`,
    ).bind(mode).all();
    for (const row of q.results || []) {
      let score = null;
      try { score = row.score_json ? JSON.parse(row.score_json) : null; } catch (e) { score = null; }
      out.push({
        name: row.name,
        mode: row.mode,
        total: score ? score.total : null,
        stars: score ? score.stars : 0,
        cleared: score ? score.cleared : 0,
        at: row.finished_at,
      });
    }
  }
  return out;
}

async function mine(db, accountId) {
  const q = await db.prepare(
    `SELECT id, course_id, mode, status, qualifies, score_json, reason, finished_at
     FROM rounds WHERE account_id = ? AND status IN ('verified', 'rejected', 'pending')
     ORDER BY COALESCE(finished_at, created_at) DESC LIMIT 8`,
  ).bind(accountId).all();
  return (q.results || []).map(mineRow);
}

function sortKey(mode, score) {
  if (!score) return null;
  if (mode === 'hardcore') return 1000 - (score.cleared | 0);
  return score.total | 0;
}

function ownerTokenOk(request, token) {
  if (!token) return false;
  const header = request.headers.get('authorization') || '';
  const presented = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!presented || presented.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < presented.length; i++) diff |= presented.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

function ownerJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
    },
  });
}

export async function handle(request, db, opts = {}) {
  const url = new URL(request.url);
  if (url.pathname === '/v1/auth' || url.pathname.startsWith('/v1/auth/')) {
    return handleAuth(request, db);
  }
  if (url.pathname === '/owner' || url.pathname === '/owner/') {
    if (request.method !== 'GET' && request.method !== 'HEAD') return ownerJson({ ok: false }, 405);
    return new Response(request.method === 'HEAD' ? null : OWNER_PAGE, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow',
        'referrer-policy': 'no-referrer',
      },
    });
  }
  if (url.pathname === '/v1/owner') {
    const origin = request.headers.get('origin');
    if (origin) {
      try {
        if (new URL(origin).host !== url.host) return ownerJson({ ok: false, error: 'no' }, 403);
      } catch (e) {
        return ownerJson({ ok: false, error: 'no' }, 403);
      }
    }
    if (!opts.ownerToken) return ownerJson({ ok: false, error: 'owner key is not set' }, 503);
    if (!ownerTokenOk(request, opts.ownerToken)) {
      await new Promise((r) => setTimeout(r, 300));
      return ownerJson({ ok: false, error: 'unauthorized' }, 401);
    }
    if (!db) return ownerJson({ ok: false, error: 'scorebook storage is not bound' }, 500);
    try {
      return ownerJson(await ownerReport(db));
    } catch (e) {
      const message = String(e && e.message || e);
      if (limited(message)) return ownerJson({ ok: false, limited: true, error: 'scorebook is full for today' }, 429);
      return ownerJson({ ok: false, error: 'owner book failed' }, 500);
    }
  }
  if (request.method === 'OPTIONS') return json({ ok: true });
  if (url.pathname === '/v1/health' && request.method === 'GET') {
    return json({ ok: true, rules: RULES, replay: !!opts.verify });
  }
  if (url.pathname !== '/v1/sync' || request.method !== 'POST') return json({ ok: false, error: 'not found' }, 404);
  if (!db) return json({ ok: false, error: 'scorebook storage is not bound' }, 500);

  let raw;
  try { raw = await request.text(); } catch (e) { return json({ ok: false, error: 'unreadable body' }, 400); }
  if (raw.length > MAX_BODY) return json({ ok: false, error: 'card is too large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch (e) { return json({ ok: false, error: 'body is not json' }, 400); }

  const account = body && body.account;
  if (!account || !isUuid(account.id)) return json({ ok: false, error: 'account id is missing' }, 400);
  const name = cleanName(account.name);
  const createdAt = typeof account.createdAt === 'string' ? account.createdAt.slice(0, 40) : nowIso();
  const stamp = nowIso();

  let gate;
  try {
    gate = await guardSync(request, db, account.id);
  } catch (e) {
    const message = String(e && e.message || e);
    if (limited(message)) return json({ ok: false, limited: true, error: 'scorebook is full for today' }, 429);
    return json({ ok: false, error: 'scorebook write failed' }, 500);
  }
  if (!gate.ok) return gate.response;
  const stampCookie = (res) => {
    if (gate.cookie) res.headers.append('set-cookie', gate.cookie);
    return res;
  };

  try {
    const existing = await readAccount(db, account.id);
    let sessions = existing ? existing.sessions || 0 : 0;
    let activeDays = existing ? existing.active_days || 0 : 0;
    let firstDay = existing ? existing.first_day : null;
    let lastDay = existing ? existing.last_day : null;
    let lastSession = existing ? existing.last_session : null;
    const events = Array.isArray(body.events) ? body.events.slice(0, 3) : [];
    for (const ev of events) {
      const payload = ev && ev.payload;
      if (!payload || !payload.sessionId || payload.sessionId === lastSession) continue;
      sessions += 1;
      lastSession = String(payload.sessionId).slice(0, 80);
      const day = typeof payload.day === 'string' ? payload.day.slice(0, 10) : null;
      if (day && day !== lastDay) {
        activeDays += 1;
        lastDay = day;
        if (!firstDay) firstDay = day;
      }
    }

    let progressJson = existing ? existing.progress_json : null;
    let progressRev = existing ? existing.progress_rev || 0 : 0;
    const progress = body.progress;
    if (progress && Number.isFinite(progress.rev) && progress.rev > progressRev) {
      const blob = JSON.stringify({ trick: progress.trick || null, gather: progress.gather || null });
      if (blob.length < 200000) { progressJson = blob; progressRev = Math.floor(progress.rev); }
    }

    let waitlistAt = existing ? existing.waitlist_at : null;
    if (account.waitlist && account.waitlist.at && !waitlistAt) waitlistAt = String(account.waitlist.at).slice(0, 40);

    let tournamentAt = existing ? existing.tournament_at : null;
    let tournamentStatus = existing ? existing.tournament_status : null;

    const writes = [];
    writes.push(db.prepare(
      `INSERT INTO accounts (id, name, created_at, waitlist_at, tournament_at, tournament_status, progress_json, progress_rev, sessions, active_days, first_day, last_day, last_session, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         waitlist_at = COALESCE(accounts.waitlist_at, excluded.waitlist_at),
         tournament_at = COALESCE(accounts.tournament_at, excluded.tournament_at),
         tournament_status = COALESCE(accounts.tournament_status, excluded.tournament_status),
         progress_json = excluded.progress_json,
         progress_rev = excluded.progress_rev,
         sessions = excluded.sessions,
         active_days = excluded.active_days,
         first_day = excluded.first_day,
         last_day = excluded.last_day,
         last_session = excluded.last_session,
         updated_at = excluded.updated_at`,
    ).bind(account.id, name, existing ? existing.created_at : createdAt, waitlistAt, tournamentAt, tournamentStatus, progressJson, progressRev, sessions, activeDays, firstDay, lastDay, lastSession, stamp));

    let roundOut = null;
    let verification = null;

    if (body.begin && body.begin.id && isUuid(body.begin.id)) {
      const courseId = COURSE_IDS.includes(body.begin.courseId) ? body.begin.courseId : null;
      const mode = MODE_IDS.includes(body.begin.mode) ? body.begin.mode : null;
      if (!courseId || !mode) return stampCookie(json({ ok: false, error: 'begin needs a course and a mode' }, 400));
      const prior = await readRound(db, body.begin.id);
      if (prior) {
        if (prior.account_id !== account.id) return stampCookie(json({ ok: false, error: 'that card belongs to someone else' }, 403));
        roundOut = { id: prior.id, seed: prior.seed, issued: true };
      } else {
        const seed = serverSeed();
        writes.push(db.prepare(
          `INSERT INTO rounds (id, account_id, course_id, mode, seed, status, qualifies, created_at)
           VALUES (?, ?, ?, ?, ?, 'open', 0, ?)`,
        ).bind(body.begin.id, account.id, courseId, mode, seed, stamp));
        roundOut = { id: body.begin.id, seed, issued: true };
      }
    }

    if (body.finish && body.finish.id && isUuid(body.finish.id)) {
      const stored = await readRound(db, body.finish.id);
      if (!stored || stored.account_id !== account.id) {
        verification = { status: 'rejected', reason: 'this card was not stamped by the scorebook', score: null, qualifies: false };
      } else if (stored.status === 'verified' || stored.status === 'rejected') {
        let score = null;
        try { score = stored.score_json ? JSON.parse(stored.score_json) : null; } catch (e) { score = null; }
        verification = { status: stored.status, reason: stored.reason || '', score, qualifies: !!stored.qualifies };
      } else if (!opts.verify) {
        verification = {
          status: 'pending',
          reason: 'Stored. A hole replay takes longer than the free worker allows, so the check waits.',
          score: null,
          qualifies: false,
        };
        const shots = JSON.stringify(body.finish.shots || []).slice(0, 500000);
        const claim = JSON.stringify(body.finish.claim || null);
        writes.push(db.prepare(
          `UPDATE rounds SET status = 'pending', claim_json = ?, shots_json = ?, reason = ?, finished_at = ? WHERE id = ?`,
        ).bind(claim, shots, verification.reason, stamp, stored.id));
      } else {
        const verdict = await opts.verify({
          rules: RULES,
          courseId: stored.course_id,
          mode: stored.mode,
          seed: stored.seed,
          shots: body.finish.shots,
          claim: body.finish.claim,
        });
        verification = verdict;
        const shots = JSON.stringify(body.finish.shots || []).slice(0, 500000);
        const claim = JSON.stringify(body.finish.claim || null);
        const score = JSON.stringify(verdict.score || null);
        writes.push(db.prepare(
          `UPDATE rounds SET status = ?, claim_json = ?, score_json = ?, shots_json = ?, qualifies = ?, sort_key = ?, reason = ?, finished_at = ? WHERE id = ?`,
        ).bind(
          verdict.status,
          claim,
          score,
          shots,
          verdict.qualifies ? 1 : 0,
          sortKey(stored.mode, verdict.score),
          verdict.reason || '',
          stamp,
          stored.id,
        ));
      }
    }

    if (account.tournament && account.tournament.at) {
      const priorOk = await db.prepare(
        `SELECT id FROM rounds WHERE account_id = ? AND course_id = 'training' AND status = 'verified' AND qualifies = 1 LIMIT 1`,
      ).bind(account.id).first();
      const just = verification && verification.qualifies;
      if (priorOk || just) {
        tournamentAt = tournamentAt || String(account.tournament.at).slice(0, 40);
        tournamentStatus = 'stub';
      } else {
        tournamentStatus = 'refused';
      }
      writes[0] = db.prepare(
        `INSERT INTO accounts (id, name, created_at, waitlist_at, tournament_at, tournament_status, progress_json, progress_rev, sessions, active_days, first_day, last_day, last_session, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           waitlist_at = COALESCE(accounts.waitlist_at, excluded.waitlist_at),
           tournament_at = excluded.tournament_at,
           tournament_status = excluded.tournament_status,
           progress_json = excluded.progress_json,
           progress_rev = excluded.progress_rev,
           sessions = excluded.sessions,
           active_days = excluded.active_days,
           first_day = excluded.first_day,
           last_day = excluded.last_day,
           last_session = excluded.last_session,
           updated_at = excluded.updated_at`,
      ).bind(account.id, name, existing ? existing.created_at : createdAt, waitlistAt, tournamentAt, tournamentStatus, progressJson, progressRev, sessions, activeDays, firstDay, lastDay, lastSession, stamp);
    }

    for (const ev of events) {
      if (!ev || !ev.id || typeof ev.id !== 'string') continue;
      const payload = JSON.stringify(ev.payload || {}).slice(0, 200000);
      writes.push(db.prepare(
        `INSERT INTO events (id, account_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`,
      ).bind(ev.id.slice(0, 80), account.id, String(ev.kind || 'batch').slice(0, 40), payload, stamp));
    }

    if (writes.length) await db.batch(writes);

    const board = await leaderboard(db);
    const mineRows = await mine(db, account.id);
    return stampCookie(json({
      ok: true,
      rules: RULES,
      account: {
        id: account.id,
        name,
        waitlist: waitlistAt ? { at: waitlistAt, name } : null,
        tournament: tournamentAt || tournamentStatus ? { at: tournamentAt, status: tournamentStatus || 'stub' } : null,
      },
      round: roundOut,
      verification,
      leaderboard: board,
      mine: mineRows,
      retention: { sessions, activeDays, returned: activeDays >= 2, firstDay, lastDay },
    }));
  } catch (e) {
    const message = String(e && e.message || e);
    if (limited(message)) return json({ ok: false, limited: true, error: 'scorebook is full for today' }, 429);
    return json({ ok: false, error: 'scorebook write failed' }, 500);
  }
}
