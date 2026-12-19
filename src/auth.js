// Sessions, passkeys, and one-time transfer codes for the scorebook.
// The cookie value is 32 random bytes. D1 stores only its SHA-256.
import { b64urlToBytes, bytesToB64url } from './b64url.js';
import { isUuid } from './model.js';
import { verifyAssertion, verifyRegistration } from './webauthn.js';

export const SESSION_COOKIE = 'fairway_session';
const SESSION_MS = 90 * 24 * 60 * 60 * 1000;
const SESSION_MAX_AGE = 90 * 24 * 60 * 60;
const CHALLENGE_MS = 5 * 60 * 1000;
const RECOVERY_MS = 30 * 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT = 8;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function iso(ms) {
  return new Date(ms).toISOString();
}

function missingTable(e) {
  return /no such table/i.test(String(e && e.message || e));
}

function hex(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return hex(digest);
}

async function sha256Bytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(digest);
}

function randomBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

function timingSafeEqual(a, b) {
  const aa = String(a);
  const bb = String(b);
  const len = Math.max(aa.length, bb.length);
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < len; i++) diff |= (aa.charCodeAt(i) || 0) ^ (bb.charCodeAt(i) || 0);
  return diff === 0;
}

function clientIp(request) {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf.slice(0, 80);
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim().slice(0, 80) || 'local';
  return 'local';
}

export function sessionCookie(token, { clear = false } = {}) {
  return [
    `${SESSION_COOKIE}=${clear ? '' : token}`,
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${clear ? 0 : SESSION_MAX_AGE}`,
  ].join('; ');
}

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

function corsHeaders(request) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  });
  const origin = request.headers.get('origin');
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('access-control-allow-credentials', 'true');
    headers.set('vary', 'Origin');
  }
  return headers;
}

function json(request, data, status = 200, cookie = null) {
  const headers = corsHeaders(request);
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(JSON.stringify(data), { status, headers });
}

function rpFromRequest(request) {
  const url = new URL(request.url);
  return { origin: url.origin, rpId: url.hostname };
}

async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return {};
  let raw = '';
  try { raw = await request.text(); } catch (e) { return { __error: 'unreadable body' }; }
  if (!raw) return {};
  if (raw.length > 200000) return { __error: 'body is too large' };
  try { return JSON.parse(raw); } catch (e) { return { __error: 'body is not json' }; }
}

function cleanName(name) {
  const s = String(name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24);
  return s || 'Roadside';
}

async function isProtected(db, accountId) {
  try {
    const row = await db.prepare('SELECT account_id FROM account_security WHERE account_id = ?').bind(accountId).first();
    return !!row;
  } catch (e) {
    if (missingTable(e)) return false;
    throw e;
  }
}

async function claimAccount(db, accountId, stamp) {
  await db.prepare(
    'INSERT INTO account_security (account_id, claimed_at) VALUES (?, ?) ON CONFLICT(account_id) DO NOTHING',
  ).bind(accountId, stamp).run();
}

async function issueSession(db, accountId, now, { replaceGuest = false } = {}) {
  const token = bytesToB64url(randomBytes(32));
  const tokenHash = await sha256Hex(token);
  const stamp = iso(now);
  const expires = iso(now + SESSION_MS);
  if (replaceGuest) {
    await db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(accountId).run();
  }
  await db.prepare(
    'INSERT INTO sessions (token_hash, account_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(tokenHash, accountId, stamp, expires, stamp).run();
  return { token, cookie: sessionCookie(token), tokenHash };
}

async function readSession(db, request, now) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length < 40 || token.length > 80) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db.prepare(
    'SELECT token_hash, account_id, created_at, expires_at, last_seen_at FROM sessions WHERE token_hash = ?',
  ).bind(tokenHash).first();
  if (!row) return null;
  if (row.expires_at <= iso(now)) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return { ...row, token };
}

async function touchSession(db, session, now) {
  const stamp = iso(now);
  const expires = iso(now + SESSION_MS);
  await db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?')
    .bind(stamp, expires, session.token_hash).run();
  return sessionCookie(session.token);
}

export async function guardSync(request, db, accountId) {
  const now = Date.now();
  const protectedAccount = await isProtected(db, accountId);
  let session = null;
  try {
    session = await readSession(db, request, now);
  } catch (e) {
    if (!missingTable(e)) throw e;
  }
  if (protectedAccount) {
    if (!session || session.account_id !== accountId) {
      return {
        ok: false,
        response: json(request, { ok: false, error: 'sign in required', protected: true }, 401),
      };
    }
    try {
      const cookie = await touchSession(db, session, now);
      return { ok: true, cookie };
    } catch (e) {
      if (missingTable(e)) return { ok: false, response: json(request, { ok: false, error: 'sign in required', protected: true }, 401) };
      throw e;
    }
  }
  if (session && session.account_id === accountId) {
    try {
      const cookie = await touchSession(db, session, now);
      return { ok: true, cookie };
    } catch (e) {
      if (missingTable(e)) return { ok: true, cookie: null };
      throw e;
    }
  }
  try {
    const issued = await issueSession(db, accountId, now, { replaceGuest: true });
    return { ok: true, cookie: issued.cookie };
  } catch (e) {
    if (missingTable(e)) return { ok: true, cookie: null };
    throw e;
  }
}

async function resolveActor(request, db, body) {
  const now = Date.now();
  const session = await readSession(db, request, now);
  const requested = body && isUuid(body.accountId) ? body.accountId : null;
  if (session) {
    if (requested && requested !== session.account_id) {
      return { error: json(request, { ok: false, error: 'that session is for a different card' }, 403) };
    }
    return { accountId: session.account_id, session, authenticated: true };
  }
  if (!requested) return { error: json(request, { ok: false, error: 'sign in required' }, 401) };
  if (await isProtected(db, requested)) {
    return { error: json(request, { ok: false, error: 'sign in required', protected: true }, 401) };
  }
  return { accountId: requested, session: null, authenticated: false };
}

function progressOf(account) {
  if (!account || !account.progress_json) return null;
  try {
    const p = JSON.parse(account.progress_json);
    return { trick: typeof p.trick === 'string' ? p.trick : null, gather: typeof p.gather === 'string' ? p.gather : null, rev: account.progress_rev || 0 };
  } catch (e) {
    return null;
  }
}

function accountView(row, id) {
  if (!row) return { id, name: 'Roadside', createdAt: null, waitlist: null, tournament: null };
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    waitlist: row.waitlist_at ? { at: row.waitlist_at, name: row.name } : null,
    tournament: row.tournament_at || row.tournament_status ? { at: row.tournament_at, status: row.tournament_status || 'stub' } : null,
  };
}

async function authView(db, accountId, now) {
  const account = await db.prepare('SELECT * FROM accounts WHERE id = ?').bind(accountId).first();
  const keys = await db.prepare(
    'SELECT credential_id, created_at, last_used_at FROM passkeys WHERE account_id = ? ORDER BY created_at',
  ).bind(accountId).all();
  const recovery = await db.prepare(
    `SELECT expires_at FROM recovery_codes
     WHERE account_id = ? AND used_at IS NULL AND replaced_at IS NULL AND expires_at > ?
     ORDER BY created_at DESC LIMIT 1`,
  ).bind(accountId, iso(now)).first();
  const protectedAccount = await isProtected(db, accountId);
  return {
    authenticated: true,
    protected: protectedAccount,
    account: accountView(account, accountId),
    passkeys: (keys.results || []).map((k) => ({ id: k.credential_id, createdAt: k.created_at, lastUsedAt: k.last_used_at })),
    recovery: recovery ? { active: true, expiresAt: recovery.expires_at, kind: 'one-time' } : { active: false, kind: 'one-time' },
    progress: progressOf(account),
  };
}

async function deleteExpiredChallenges(db, now) {
  await db.prepare('DELETE FROM auth_challenges WHERE expires_at <= ?').bind(iso(now)).run();
}

function b64field(value, label) {
  try { return b64urlToBytes(value); } catch (e) { throw new Error(label); }
}

export function normalizeRecoveryCode(input) {
  const map = { I: '1', L: '1', O: '0', U: 'V' };
  let out = '';
  for (const ch of String(input || '').toUpperCase()) {
    if (ch >= 'A' && ch <= 'Z' || ch >= '0' && ch <= '9') out += map[ch] || ch;
  }
  return out;
}

function formatCode(raw) {
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

function generateCode() {
  const bytes = randomBytes(16);
  let raw = '';
  for (let i = 0; i < 16; i++) raw += ALPHABET[bytes[i] & 31];
  return formatCode(raw);
}

async function saltedHash(salt, normalized) {
  const msg = new Uint8Array(salt.length + normalized.length);
  msg.set(salt, 0);
  msg.set(new TextEncoder().encode(normalized), salt.length);
  return hex(await sha256Bytes(msg));
}

async function rateOpen(db, key, now) {
  const row = await db.prepare('SELECT hits, reset_at FROM auth_limits WHERE id = ?').bind(key).first();
  if (row && row.reset_at > iso(now) && row.hits >= RATE_LIMIT) return false;
  return true;
}

async function rateFail(db, key, now) {
  const stamp = iso(now);
  const row = await db.prepare('SELECT hits, reset_at FROM auth_limits WHERE id = ?').bind(key).first();
  if (!row || row.reset_at <= stamp) {
    const reset = iso(now + RATE_WINDOW_MS);
    await db.prepare(
      `INSERT INTO auth_limits (id, hits, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(id) DO UPDATE SET hits = 1, reset_at = excluded.reset_at`,
    ).bind(key, reset).run();
    return;
  }
  await db.prepare('UPDATE auth_limits SET hits = hits + 1 WHERE id = ?').bind(key).run();
}

function passkeyOptions(accountId, name, challenge, rp, exclude) {
  return {
    rp: { name: "Pete's Roadside Putt-Putt", id: rp.rpId },
    user: {
      id: bytesToB64url(new TextEncoder().encode(accountId)),
      name: name,
      displayName: name,
    },
    challenge,
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    timeout: 60000,
    attestation: 'none',
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
    excludeCredentials: exclude,
  };
}

async function registerOptions(request, db, body) {
  const actor = await resolveActor(request, db, body);
  if (actor.error) return actor.error;
  const now = Date.now();
  await deleteExpiredChallenges(db, now);
  const account = await db.prepare('SELECT name FROM accounts WHERE id = ?').bind(actor.accountId).first();
  const name = cleanName((body && body.name) || (account && account.name));
  const existing = await db.prepare('SELECT credential_id, transports FROM passkeys WHERE account_id = ?').bind(actor.accountId).all();
  const exclude = (existing.results || []).map((row) => {
    let transports;
    try { transports = row.transports ? JSON.parse(row.transports) : undefined; } catch (e) { transports = undefined; }
    return { type: 'public-key', id: row.credential_id, transports };
  });
  const challenge = bytesToB64url(randomBytes(32));
  const rp = rpFromRequest(request);
  const stamp = iso(now);
  await db.prepare(
    `INSERT INTO auth_challenges (challenge, account_id, kind, origin, rp_id, expires_at, created_at)
     VALUES (?, ?, 'register', ?, ?, ?, ?)`,
  ).bind(challenge, actor.accountId, rp.origin, rp.rpId, iso(now + CHALLENGE_MS), stamp).run();
  return json(request, { ok: true, publicKey: passkeyOptions(actor.accountId, name, challenge, rp, exclude) });
}

async function loginOptions(request, db) {
  const now = Date.now();
  await deleteExpiredChallenges(db, now);
  const challenge = bytesToB64url(randomBytes(32));
  const rp = rpFromRequest(request);
  await db.prepare(
    `INSERT INTO auth_challenges (challenge, account_id, kind, origin, rp_id, expires_at, created_at)
     VALUES (?, NULL, 'login', ?, ?, ?, ?)`,
  ).bind(challenge, rp.origin, rp.rpId, iso(now + CHALLENGE_MS), iso(now)).run();
  return json(request, {
    ok: true,
    publicKey: {
      challenge,
      timeout: 60000,
      rpId: rp.rpId,
      userVerification: 'preferred',
      allowCredentials: [],
    },
  });
}

async function takeChallenge(db, clientDataJSON, kind, now) {
  let client;
  try { client = JSON.parse(new TextDecoder().decode(clientDataJSON)); } catch (e) { return null; }
  if (!client || typeof client.challenge !== 'string') return null;
  const row = await db.prepare('SELECT * FROM auth_challenges WHERE challenge = ?').bind(client.challenge).first();
  if (!row) {
    // The browser echoes the challenge. A padding mismatch still has to be single-use.
    const all = await db.prepare('SELECT challenge, kind, expires_at, account_id, origin, rp_id FROM auth_challenges WHERE kind = ?').bind(kind).all();
    const hit = (all.results || []).find((r) => {
      try { return timingSafeEqual(bytesToB64url(b64urlToBytes(r.challenge)), bytesToB64url(b64urlToBytes(client.challenge))); } catch (e) { return false; }
    });
    if (!hit) return { expired: false, missing: true };
    await db.prepare('DELETE FROM auth_challenges WHERE challenge = ?').bind(hit.challenge).run();
    if (hit.expires_at <= iso(now)) return { expired: true };
    return hit;
  }
  await db.prepare('DELETE FROM auth_challenges WHERE challenge = ?').bind(row.challenge).run();
  if (row.kind !== kind || row.expires_at <= iso(now)) return { expired: true };
  return row;
}

function transportsOf(list) {
  if (!Array.isArray(list)) return null;
  const clean = list.filter((t) => typeof t === 'string' && t.length < 32).slice(0, 6);
  return clean.length ? JSON.stringify(clean) : null;
}

async function registerVerify(request, db, body) {
  const response = body && body.response;
  if (!response) return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  let attestationObject, clientDataJSON, rawId;
  try {
    attestationObject = b64field(response.attestationObject, 'attestation');
    clientDataJSON = b64field(response.clientDataJSON, 'clientData');
    rawId = b64field(body.rawId || body.id, 'rawId');
  } catch (e) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  const now = Date.now();
  const challenge = await takeChallenge(db, clientDataJSON, 'register', now);
  if (!challenge || challenge.missing || challenge.expired || !challenge.account_id) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  let verified;
  try {
    verified = await verifyRegistration({
      attestationObject,
      clientDataJSON,
      rawId,
      origin: challenge.origin,
      rpId: challenge.rp_id,
      challenge: challenge.challenge,
    });
  } catch (e) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  const credentialId = bytesToB64url(verified.credentialId);
  const stamp = iso(now);
  const prior = await db.prepare('SELECT account_id FROM passkeys WHERE credential_id = ?').bind(credentialId).first();
  if (prior && prior.account_id !== challenge.account_id) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  await db.prepare(
    `INSERT INTO passkeys (credential_id, account_id, public_key, alg, counter, transports, created_at, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(credential_id) DO UPDATE SET
       public_key = excluded.public_key,
       alg = excluded.alg,
       counter = excluded.counter,
       transports = excluded.transports,
       last_used_at = excluded.last_used_at`,
  ).bind(
    credentialId,
    challenge.account_id,
    JSON.stringify(verified.publicKeyJwk),
    verified.alg,
    verified.signCount,
    transportsOf(response.transports),
    stamp,
    stamp,
  ).run();
  await claimAccount(db, challenge.account_id, stamp);
  const issued = await issueSession(db, challenge.account_id, now);
  const view = await authView(db, challenge.account_id, now);
  return json(request, { ok: true, ...view }, 200, issued.cookie);
}

async function loginVerify(request, db, body) {
  const response = body && body.response;
  if (!response) return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  let authenticatorData, clientDataJSON, signature, rawId;
  try {
    authenticatorData = b64field(response.authenticatorData, 'authData');
    clientDataJSON = b64field(response.clientDataJSON, 'clientData');
    signature = b64field(response.signature, 'signature');
    rawId = b64field(body.rawId || body.id, 'rawId');
  } catch (e) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  const now = Date.now();
  const challenge = await takeChallenge(db, clientDataJSON, 'login', now);
  if (!challenge || challenge.missing || challenge.expired) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  const credentialId = bytesToB64url(rawId);
  const row = await db.prepare('SELECT * FROM passkeys WHERE credential_id = ?').bind(credentialId).first();
  if (!row) return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  if (challenge.account_id && challenge.account_id !== row.account_id) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  let jwk;
  try { jwk = JSON.parse(row.public_key); } catch (e) { return json(request, { ok: false, error: 'passkey was not accepted' }, 400); }
  if (response.userHandle) {
    try {
      const handle = new TextDecoder().decode(b64urlToBytes(response.userHandle));
      if (handle && handle !== row.account_id) return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
    } catch (e) {
      return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
    }
  }
  let verified;
  try {
    verified = await verifyAssertion({
      authenticatorData,
      clientDataJSON,
      signature,
      origin: challenge.origin,
      rpId: challenge.rp_id,
      challenge: challenge.challenge,
      publicKeyJwk: jwk,
      prevCounter: row.counter | 0,
    });
  } catch (e) {
    return json(request, { ok: false, error: 'passkey was not accepted' }, 400);
  }
  const stamp = iso(now);
  await db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ?')
    .bind(verified.signCount, stamp, credentialId).run();
  await claimAccount(db, row.account_id, stamp);
  const issued = await issueSession(db, row.account_id, now);
  const view = await authView(db, row.account_id, now);
  return json(request, { ok: true, ...view }, 200, issued.cookie);
}

async function recoveryGenerate(request, db, body) {
  const actor = await resolveActor(request, db, body);
  if (actor.error) return actor.error;
  const now = Date.now();
  const stamp = iso(now);
  const code = generateCode();
  const normalized = normalizeRecoveryCode(code);
  const salt = randomBytes(16);
  const codeHash = await saltedHash(salt, normalized);
  const lookup = hex(await sha256Bytes(new TextEncoder().encode(normalized)));
  const idBytes = randomBytes(16);
  const id = bytesToB64url(idBytes);
  const expires = iso(now + RECOVERY_MS);
  await db.prepare(
    `UPDATE recovery_codes SET replaced_at = ?
     WHERE account_id = ? AND used_at IS NULL AND replaced_at IS NULL`,
  ).bind(stamp, actor.accountId).run();
  await db.prepare(
    `INSERT INTO recovery_codes (id, account_id, lookup_hash, salt, code_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, actor.accountId, lookup, bytesToB64url(salt), codeHash, stamp, expires).run();
  await claimAccount(db, actor.accountId, stamp);
  let cookie = null;
  if (actor.session) cookie = await touchSession(db, actor.session, now);
  else {
    const issued = await issueSession(db, actor.accountId, now);
    cookie = issued.cookie;
  }
  const view = await authView(db, actor.accountId, now);
  return json(request, {
    ok: true,
    code,
    expiresAt: expires,
    kind: 'one-time',
    note: 'One-time device transfer code. It works once, then it is torn up. Write it down now. Generating another code tears up this one if it has not been used.',
    ...view,
  }, 200, cookie);
}

async function recoveryRedeem(request, db, body) {
  const now = Date.now();
  const ip = clientIp(request);
  const normalized = normalizeRecoveryCode(body && body.code);
  const ipKey = `ip:${ip}`;
  if (!(await rateOpen(db, ipKey, now))) {
    return json(request, { ok: false, error: 'too many tries. wait a bit' }, 429);
  }
  const fail = async (status, error) => {
    await rateFail(db, ipKey, now);
    return json(request, { ok: false, error }, status);
  };
  if (normalized.length !== 16 || [...normalized].some((c) => !ALPHABET.includes(c))) {
    return fail(401, 'that code does not work');
  }
  const lookup = hex(await sha256Bytes(new TextEncoder().encode(normalized)));
  const groupKey = `grp:${normalized.slice(0, 4)}`;
  if (!(await rateOpen(db, groupKey, now))) return fail(429, 'too many tries. wait a bit');
  const rows = await db.prepare(
    'SELECT id, account_id, salt, code_hash, expires_at, used_at, replaced_at FROM recovery_codes WHERE lookup_hash = ?',
  ).bind(lookup).all();
  const list = rows.results || [];
  // Always hash something so a miss still does the salted digest.
  const dummySalt = randomBytes(16);
  let matched = null;
  for (const row of list) {
    let salt;
    try { salt = b64urlToBytes(row.salt); } catch (e) { continue; }
    const digest = await saltedHash(salt, normalized);
    if (timingSafeEqual(digest, row.code_hash)) matched = row;
  }
  if (!matched) {
    await saltedHash(dummySalt, normalized);
    await rateFail(db, groupKey, now);
    return fail(401, 'that code does not work');
  }
  if (matched.used_at) return fail(401, 'that code was already used');
  if (matched.replaced_at) return fail(401, 'that code was replaced');
  if (matched.expires_at <= iso(now)) return fail(401, 'that code has expired');
  const stamp = iso(now);
  await db.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL AND replaced_at IS NULL')
    .bind(stamp, matched.id).run();
  const confirmed = await db.prepare('SELECT used_at FROM recovery_codes WHERE id = ?').bind(matched.id).first();
  if (!confirmed || confirmed.used_at !== stamp) return fail(401, 'that code was already used');
  await claimAccount(db, matched.account_id, stamp);
  const issued = await issueSession(db, matched.account_id, now);
  const view = await authView(db, matched.account_id, now);
  return json(request, { ok: true, ...view }, 200, issued.cookie);
}

async function logout(request, db) {
  const now = Date.now();
  try {
    const session = await readSession(db, request, now);
    if (session) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(session.token_hash).run();
  } catch (e) {
    if (!missingTable(e)) throw e;
  }
  return json(request, { ok: true, authenticated: false }, 200, sessionCookie('', { clear: true }));
}

async function me(request, db) {
  const now = Date.now();
  let session = null;
  try { session = await readSession(db, request, now); } catch (e) {
    if (!missingTable(e)) throw e;
    return json(request, { ok: false, error: 'scorebook auth is not set up' }, 503);
  }
  if (!session) return json(request, { ok: true, authenticated: false, protected: false, account: null });
  try {
    const cookie = await touchSession(db, session, now);
    const view = await authView(db, session.account_id, now);
    return json(request, { ok: true, ...view }, 200, cookie);
  } catch (e) {
    if (missingTable(e)) return json(request, { ok: false, error: 'scorebook auth is not set up' }, 503);
    throw e;
  }
}

export async function handleAuth(request, db) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (request.method === 'OPTIONS') return json(request, { ok: true });
  if (!db) return json(request, { ok: false, error: 'scorebook storage is not bound' }, 500);
  let body = {};
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    body = await readBody(request);
    if (body && body.__error) return json(request, { ok: false, error: body.__error }, 400);
  }
  try {
    if (path === '/v1/auth/me' && request.method === 'GET') return await me(request, db);
    if (path === '/v1/auth/logout' && request.method === 'POST') return await logout(request, db);
    if (path === '/v1/auth/passkey/register/options' && request.method === 'POST') return await registerOptions(request, db, body);
    if (path === '/v1/auth/passkey/register/verify' && request.method === 'POST') return await registerVerify(request, db, body);
    if (path === '/v1/auth/passkey/login/options' && request.method === 'POST') return await loginOptions(request, db);
    if (path === '/v1/auth/passkey/login/verify' && request.method === 'POST') return await loginVerify(request, db, body);
    if (path === '/v1/auth/recovery/generate' && request.method === 'POST') return await recoveryGenerate(request, db, body);
    if (path === '/v1/auth/recovery/redeem' && request.method === 'POST') return await recoveryRedeem(request, db, body);
    if (path.startsWith('/v1/auth/')) return json(request, { ok: false, error: 'not found' }, request.method === 'POST' || request.method === 'GET' ? 404 : 405);
    return json(request, { ok: false, error: 'not found' }, 404);
  } catch (e) {
    if (missingTable(e)) return json(request, { ok: false, error: 'scorebook auth is not set up' }, 503);
    return json(request, { ok: false, error: 'scorebook auth failed' }, 500);
  }
}
