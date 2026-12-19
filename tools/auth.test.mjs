// Guest sessions, WebAuthn passkeys, one-time transfer codes, and cloud-save merge.
//   node --test tools/auth.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { normalizeRecoveryCode } from '../src/auth.js';
import { b64urlToBytes, bytesToB64url } from '../src/b64url.js';
import { encodeCbor } from '../src/cbor.js';
import { uid } from '../src/model.js';
import { gatherHasProgress, mergeGatherRaw, mergeTrickRaw, trickHasProgress } from '../src/progress.js';
import { handle } from '../src/scorebook.js';
import { ecdsaToRaw } from '../src/webauthn.js';
import { adapt } from './scorebook.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const schemaSql = fs.readFileSync(path.join(root, 'worker', 'schema.sql'), 'utf8');
const migrationSql = fs.readFileSync(path.join(root, 'worker', 'migrations', '002_accounts_auth.sql'), 'utf8');
const ORIGIN = 'http://127.0.0.1:8787';
const RP_ID = '127.0.0.1';

const OLD_SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  waitlist_at TEXT,
  tournament_at TEXT,
  tournament_status TEXT,
  progress_json TEXT,
  progress_rev INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  active_days INTEGER NOT NULL DEFAULT 0,
  first_day TEXT,
  last_day TEXT,
  last_session TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  seed INTEGER NOT NULL,
  status TEXT NOT NULL,
  claim_json TEXT,
  score_json TEXT,
  shots_json TEXT,
  qualifies INTEGER NOT NULL DEFAULT 0,
  sort_key INTEGER,
  reason TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

function fresh() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(schemaSql);
  return { raw, db: adapt(raw) };
}

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(bytes)));
}

async function sha256Hex(text) {
  return [...await sha256(text)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function rawToDer(raw) {
  const size = raw.length / 2;
  function part(start) {
    let buf = raw.subarray(start, start + size);
    let i = 0;
    while (i < buf.length - 1 && buf[i] === 0) i++;
    buf = buf.subarray(i);
    if (buf[0] & 0x80) buf = concat([Uint8Array.of(0), buf]);
    return concat([Uint8Array.of(0x02, buf.length), buf]);
  }
  const body = concat([part(0), part(size)]);
  return concat([Uint8Array.of(0x30, body.length), body]);
}

let ipSeq = 0;
function nextIp() {
  ipSeq += 1;
  return `203.0.113.${(ipSeq % 200) + 1}`;
}

async function call(db, path, { method = 'POST', body, cookie, ip } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = `fairway_session=${cookie}`;
  headers['cf-connecting-ip'] = ip || nextIp();
  const res = await handle(new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  }), db, {});
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  const setCookie = res.headers.get('set-cookie') || '';
  const token = (/^fairway_session=([^;]*)/.exec(setCookie) || [])[1] || '';
  return { status: res.status, data, setCookie, token };
}

function guest(name = 'Roadside Dot') {
  return { id: uid(), name, createdAt: '2026-12-01T00:00:00.000Z' };
}

function blankHole() {
  return { cleared: false, best: 0, stars: 0, makes: 0, near: 0, tries: 0 };
}
function blankTrack() {
  return { holes: Array(9).fill(false), cleared: false };
}
function blankCourse(patch = {}) {
  const ch = Array.from({ length: 9 }, (_, i) => ({ ...blankHole(), ...(patch.ch && patch.ch[i] || {}) }));
  return {
    ch,
    hardcore: { bestReached: 0, bestCleared: 0, clears: 0, runs: 0, ...(patch.hardcore || {}) },
    normal: { card: Array(9).fill(null), best: null, bestCard: null, rounds: 0, ...(patch.normal || {}) },
    tracks: {
      par3: { ...blankTrack(), ...(patch.tracks && patch.tracks.par3 || {}) },
      trick: { ...blankTrack(), ...(patch.tracks && patch.tracks.trick || {}) },
      _migrated: true,
    },
  };
}
function trickSave(courses) {
  return { settings: { sound: true, course: 'training' }, courses };
}

async function p256() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { privateKey: pair.privateKey, x: b64urlToBytes(jwk.x), y: b64urlToBytes(jwk.y), alg: -7 };
}

async function rs256() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { privateKey: pair.privateKey, n: b64urlToBytes(jwk.n), e: b64urlToBytes(jwk.e), alg: -257 };
}

function coseFor(key) {
  if (key.alg === -7) return new Map([[1, 2], [3, -7], [-1, 1], [-2, key.x], [-3, key.y]]);
  return new Map([[1, 3], [3, -257], [-1, key.n], [-2, key.e]]);
}

async function signedAuthData({ key, rpId, signCount, at, credId }) {
  const rpIdHash = await sha256(rpId);
  const flags = 0x01 | 0x04 | (at ? 0x40 : 0);
  const count = new Uint8Array(4);
  new DataView(count.buffer).setUint32(0, signCount >>> 0);
  const parts = [rpIdHash, Uint8Array.of(flags), count];
  if (at) {
    const len = new Uint8Array(2);
    new DataView(len.buffer).setUint16(0, credId.length);
    parts.push(new Uint8Array(16), len, credId, encodeCbor(coseFor(key)));
  }
  return concat(parts);
}

async function clientData(type, challenge, origin = ORIGIN) {
  return new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
}

async function signOver(key, authData, clientDataBytes) {
  const hashName = 'SHA-256';
  const alg = key.alg === -257 ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: hashName };
  const sig = new Uint8Array(await crypto.subtle.sign(alg, key.privateKey, concat([authData, await sha256(clientDataBytes)])));
  return key.alg === -7 ? rawToDer(sig) : sig;
}

async function registrationBody({ key, challenge, signCount = 1, fmt = 'packed', origin = ORIGIN, rpId = RP_ID, tamper = false }) {
  const credId = crypto.getRandomValues(new Uint8Array(16));
  const authData = await signedAuthData({ key, rpId, signCount, at: true, credId });
  const client = await clientData('webauthn.create', challenge, origin);
  let sig = fmt === 'none' ? null : await signOver(key, authData, client);
  if (tamper && sig) sig = sig.slice();
  if (tamper && sig) sig[sig.length - 1] ^= 0xff;
  const attStmt = fmt === 'none' ? new Map() : new Map([['alg', key.alg], ['sig', sig]]);
  const attestationObject = encodeCbor(new Map([['fmt', fmt], ['authData', authData], ['attStmt', attStmt]]));
  return {
    id: bytesToB64url(credId),
    rawId: bytesToB64url(credId),
    type: 'public-key',
    response: {
      clientDataJSON: bytesToB64url(client),
      attestationObject: bytesToB64url(attestationObject),
      transports: ['internal'],
    },
    credId,
  };
}

async function assertionBody({ key, credId, accountId, challenge, signCount, origin = ORIGIN, rpId = RP_ID }) {
  const authData = await signedAuthData({ key, rpId, signCount, at: false, credId });
  const client = await clientData('webauthn.get', challenge, origin);
  const sig = await signOver(key, authData, client);
  return {
    id: bytesToB64url(credId),
    rawId: bytesToB64url(credId),
    type: 'public-key',
    response: {
      clientDataJSON: bytesToB64url(client),
      authenticatorData: bytesToB64url(authData),
      signature: bytesToB64url(sig),
      userHandle: bytesToB64url(new TextEncoder().encode(accountId)),
    },
  };
}

test('auth migration keeps existing accounts, rounds, and events', () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec(OLD_SCHEMA);
  const accountId = uid();
  const roundId = uid();
  const eventId = uid();
  raw.prepare(
    `INSERT INTO accounts (id, name, created_at, progress_json, progress_rev, sessions, active_days, updated_at)
     VALUES (?, 'Milemarker Nell', '2026-11-01T00:00:00.000Z', '{"trick":"keep"}', 7, 3, 2, '2026-11-02T00:00:00.000Z')`,
  ).run(accountId);
  raw.prepare(
    `INSERT INTO rounds (id, account_id, course_id, mode, seed, status, score_json, shots_json, qualifies, created_at)
     VALUES (?, ?, 'training', 'hard', 99, 'verified', '{"total":4}', '[]', 1, '2026-11-02T00:00:00.000Z')`,
  ).run(roundId, accountId);
  raw.prepare(
    `INSERT INTO events (id, account_id, kind, payload_json, created_at) VALUES (?, ?, 'batch', '{"holes":1}', '2026-11-02T00:00:00.000Z')`,
  ).run(eventId, accountId);

  raw.exec(migrationSql);
  raw.exec(migrationSql);
  raw.exec(schemaSql);

  const account = raw.prepare('SELECT name, progress_json, progress_rev, sessions FROM accounts WHERE id = ?').get(accountId);
  assert.equal(account.name, 'Milemarker Nell');
  assert.equal(account.progress_json, '{"trick":"keep"}');
  assert.equal(account.progress_rev, 7);
  assert.equal(account.sessions, 3);
  const round = raw.prepare('SELECT status, score_json, seed FROM rounds WHERE id = ?').get(roundId);
  assert.equal(round.status, 'verified');
  assert.equal(round.score_json, '{"total":4}');
  assert.equal(round.seed, 99);
  const event = raw.prepare('SELECT payload_json FROM events WHERE id = ?').get(eventId);
  assert.equal(event.payload_json, '{"holes":1}');
  const tables = raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r) => r.name);
  for (const name of ['accounts', 'rounds', 'events', 'sessions', 'auth_challenges', 'passkeys', 'recovery_codes', 'account_security', 'auth_limits']) {
    assert.ok(tables.includes(name), name);
  }
});

test('a guest sync issues a session cookie and still accepts a bare account id', async () => {
  const { raw, db } = fresh();
  const account = guest();
  const first = await call(db, '/v1/sync', { body: { account, progress: { rev: 1, trick: '{"a":1}', gather: null } } });
  assert.equal(first.status, 200);
  assert.equal(first.data.ok, true);
  assert.match(first.setCookie, /^fairway_session=[A-Za-z0-9_-]{43}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=7776000$/);
  const rows = raw.prepare('SELECT token_hash FROM sessions').all();
  assert.equal(rows.length, 1);
  assert.equal(JSON.stringify(rows).includes(first.token), false);
  assert.equal(rows[0].token_hash, await sha256Hex(first.token));

  const bare = await call(db, '/v1/sync', { body: { account, progress: { rev: 2, trick: '{"a":2}', gather: null } } });
  assert.equal(bare.status, 200);
  assert.equal(bare.data.ok, true);

  const again = await call(db, '/v1/sync', { body: { account }, cookie: first.token });
  assert.equal(again.status, 200);
  assert.match(again.setCookie, /fairway_session=/);
});

test('guest sync still works before the auth tables exist', async () => {
  const raw = new DatabaseSync(':memory:');
  raw.exec(OLD_SCHEMA);
  const db = adapt(raw);
  const res = await call(db, '/v1/sync', { body: { account: guest() } });
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  assert.equal(res.setCookie, '');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 1);
});

test('ECDSA DER signatures verify and a raw signature is the same check', () => {
  const raw = new Uint8Array(64);
  raw[0] = 0x80;
  raw[32] = 0x01;
  raw[63] = 0xff;
  const der = rawToDer(raw);
  assert.notEqual(der.length, 64);
  assert.deepEqual(ecdsaToRaw(der), raw);
  assert.deepEqual(ecdsaToRaw(raw), raw);
});

test('a passkey claim rejects bare-UUID sync and accepts the session cookie', async () => {
  const { db } = fresh();
  const account = guest('Neon June');
  const key = await p256();
  const opted = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id, name: account.name } });
  assert.equal(opted.status, 200);
  assert.equal(opted.data.publicKey.rp.id, RP_ID);
  assert.equal(opted.data.publicKey.pubKeyCredParams.some((p) => p.alg === -7), true);
  assert.equal(opted.data.publicKey.pubKeyCredParams.some((p) => p.alg === -257), true);

  const reg = await registrationBody({ key, challenge: opted.data.publicKey.challenge, signCount: 4 });
  const created = await call(db, '/v1/auth/passkey/register/verify', { body: reg });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  assert.equal(created.data.protected, true);
  assert.equal(created.data.passkeys.length, 1);
  assert.match(created.setCookie, /HttpOnly; Secure; SameSite=Lax/);

  const again = await call(db, '/v1/auth/passkey/register/verify', { body: reg });
  assert.equal(again.status, 400);

  const bare = await call(db, '/v1/sync', { body: { account } });
  assert.equal(bare.status, 401);
  assert.equal(bare.data.protected, true);

  const authed = await call(db, '/v1/sync', {
    body: { account, progress: { rev: 9, trick: '{"courses":{}}', gather: null } },
    cookie: created.token,
  });
  assert.equal(authed.status, 200);
  assert.equal(authed.data.ok, true);

  const me = await call(db, '/v1/auth/me', { method: 'GET', cookie: created.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.authenticated, true);
  assert.equal(me.data.account.id, account.id);

  const loginOpt = await call(db, '/v1/auth/passkey/login/options', { body: {} });
  const bad = await assertionBody({
    key, credId: reg.credId, accountId: account.id, challenge: loginOpt.data.publicKey.challenge, signCount: 4,
  });
  const rolled = await call(db, '/v1/auth/passkey/login/verify', { body: bad });
  assert.equal(rolled.status, 400);

  const loginOpt2 = await call(db, '/v1/auth/passkey/login/options', { body: {} });
  const okAssert = await assertionBody({
    key, credId: reg.credId, accountId: account.id, challenge: loginOpt2.data.publicKey.challenge, signCount: 5,
  });
  const signedIn = await call(db, '/v1/auth/passkey/login/verify', { body: okAssert });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.data));
  assert.equal(signedIn.data.account.id, account.id);
  assert.match(signedIn.setCookie, /HttpOnly/);
  const replay = await call(db, '/v1/auth/passkey/login/verify', { body: okAssert });
  assert.equal(replay.status, 400);

  const out = await call(db, '/v1/auth/logout', { body: {}, cookie: signedIn.token });
  assert.equal(out.status, 200);
  assert.match(out.setCookie, /Max-Age=0/);
  const after = await call(db, '/v1/sync', { body: { account }, cookie: signedIn.token });
  assert.equal(after.status, 401);
});

test('fmt none registration still requires a real assertion signature', async () => {
  const { db } = fresh();
  const account = guest('Gravel Hank');
  const key = await p256();
  const opted = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id } });
  const reg = await registrationBody({ key, challenge: opted.data.publicKey.challenge, signCount: 0, fmt: 'none' });
  const created = await call(db, '/v1/auth/passkey/register/verify', { body: reg });
  assert.equal(created.status, 200, JSON.stringify(created.data));

  const loginOpt = await call(db, '/v1/auth/passkey/login/options', { body: {} });
  const zero = await assertionBody({
    key, credId: reg.credId, accountId: account.id, challenge: loginOpt.data.publicKey.challenge, signCount: 0,
  });
  const first = await call(db, '/v1/auth/passkey/login/verify', { body: zero });
  assert.equal(first.status, 200, JSON.stringify(first.data));

  const loginOpt2 = await call(db, '/v1/auth/passkey/login/options', { body: {} });
  const zeroAgain = await assertionBody({
    key, credId: reg.credId, accountId: account.id, challenge: loginOpt2.data.publicKey.challenge, signCount: 0,
  });
  const second = await call(db, '/v1/auth/passkey/login/verify', { body: zeroAgain });
  assert.equal(second.status, 200);

  const loginOpt3 = await call(db, '/v1/auth/passkey/login/options', { body: {} });
  const forged = await assertionBody({
    key, credId: reg.credId, accountId: account.id, challenge: loginOpt3.data.publicKey.challenge, signCount: 1,
  });
  const flipped = b64urlToBytes(forged.response.signature);
  flipped[flipped.length - 2] ^= 0xff;
  forged.response.signature = bytesToB64url(flipped);
  const rejected = await call(db, '/v1/auth/passkey/login/verify', { body: forged });
  assert.equal(rejected.status, 400);

  const opted2 = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id }, cookie: created.token });
  const badReg = await registrationBody({ key, challenge: opted2.data.publicKey.challenge, tamper: true });
  const bad = await call(db, '/v1/auth/passkey/register/verify', { body: badReg, cookie: created.token });
  assert.equal(bad.status, 400);

  const opted3 = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id }, cookie: created.token });
  const wrongOrigin = await registrationBody({
    key, challenge: opted3.data.publicKey.challenge, origin: 'https://evil.example',
  });
  const originFail = await call(db, '/v1/auth/passkey/register/verify', { body: wrongOrigin, cookie: created.token });
  assert.equal(originFail.status, 400);
});

test('RS256 packed attestation and assertion verify', async () => {
  const { db } = fresh();
  const account = guest('Cinder Earl');
  const key = await rs256();
  const opted = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id } });
  const reg = await registrationBody({ key, challenge: opted.data.publicKey.challenge, signCount: 2 });
  const created = await call(db, '/v1/auth/passkey/register/verify', { body: reg });
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const loginOpt = await call(db, '/v1/auth/passkey/login/options', { body: {} });
  const assertion = await assertionBody({
    key, credId: reg.credId, accountId: account.id, challenge: loginOpt.data.publicKey.challenge, signCount: 3,
  });
  const signedIn = await call(db, '/v1/auth/passkey/login/verify', { body: assertion });
  assert.equal(signedIn.status, 200, JSON.stringify(signedIn.data));
  const bare = await call(db, '/v1/sync', { body: { account } });
  assert.equal(bare.status, 401);
  const withCookie = await call(db, '/v1/sync', { body: { account }, cookie: signedIn.token });
  assert.equal(withCookie.status, 200);
});

test('a one-time transfer code restores progress and rejects wrong, replaced, expired, and reused codes', async () => {
  const { raw, db } = fresh();
  const account = guest('Diner Ivy');
  const trick = JSON.stringify({ courses: { training: { ch: [{ stars: 3, best: 1, cleared: true }] } } });
  const gather = JSON.stringify({ gold: 77, bag: { bent_grass: 2 } });
  const synced = await call(db, '/v1/sync', { body: { account, progress: { rev: 11, trick, gather } } });
  assert.equal(synced.status, 200);

  const made = await call(db, '/v1/auth/recovery/generate', { body: { accountId: account.id }, cookie: synced.token });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  assert.match(made.data.code, /^[0-9A-HJ-KM-NP-TV-Z]{4}(?:-[0-9A-HJ-KM-NP-TV-Z]{4}){3}$/);
  assert.equal(made.data.kind, 'one-time');
  assert.match(made.setCookie, /HttpOnly; Secure; SameSite=Lax/);
  const stored = JSON.stringify(raw.prepare('SELECT id, lookup_hash, salt, code_hash, used_at, replaced_at FROM recovery_codes').all());
  assert.equal(stored.includes(made.data.code), false);
  assert.equal(stored.includes(made.data.code.replace(/-/g, '')), false);

  const bare = await call(db, '/v1/sync', { body: { account } });
  assert.equal(bare.status, 401);

  const freshDevice = await call(db, '/v1/auth/recovery/redeem', { body: { code: made.data.code } });
  assert.equal(freshDevice.status, 200, JSON.stringify(freshDevice.data));
  assert.equal(freshDevice.data.progress.trick, trick);
  assert.equal(freshDevice.data.progress.gather, gather);
  assert.equal(freshDevice.data.account.id, account.id);
  assert.match(freshDevice.setCookie, /fairway_session=/);
  const posted = await call(db, '/v1/sync', { body: { account }, cookie: freshDevice.token });
  assert.equal(posted.status, 200);

  const reused = await call(db, '/v1/auth/recovery/redeem', { body: { code: made.data.code } });
  assert.equal(reused.status, 401);
  assert.match(reused.data.error, /already used/);

  const second = await call(db, '/v1/auth/recovery/generate', { body: { accountId: account.id }, cookie: freshDevice.token });
  assert.equal(second.status, 200);
  const third = await call(db, '/v1/auth/recovery/generate', { body: { accountId: account.id }, cookie: freshDevice.token });
  assert.equal(third.status, 200);
  const replaced = await call(db, '/v1/auth/recovery/redeem', { body: { code: second.data.code } });
  assert.equal(replaced.status, 401);
  assert.match(replaced.data.error, /replaced/);

  raw.prepare(`UPDATE recovery_codes SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = (
    SELECT id FROM recovery_codes WHERE used_at IS NULL AND replaced_at IS NULL LIMIT 1
  )`).run();
  const expired = await call(db, '/v1/auth/recovery/redeem', { body: { code: third.data.code } });
  assert.equal(expired.status, 401);
  assert.match(expired.data.error, /expired/);

  const wrong = await call(db, '/v1/auth/recovery/redeem', { body: { code: 'BBBB-CCCC-DDDD-EEEE' } });
  assert.equal(wrong.status, 401);
  assert.match(wrong.data.error, /does not work/);
});

test('recovery redeem is rate limited per IP and a limited IP does not burn the code', async () => {
  const { db } = fresh();
  const account = guest('Reststop Bud');
  const made = await call(db, '/v1/auth/recovery/generate', { body: { accountId: account.id } });
  assert.equal(made.status, 200);
  const ip = '198.51.100.20';
  const groups = ['BBBB', 'CCCC', 'DDDD', 'EEEE', 'FFFF', 'GGGG', 'HHHH', 'JJJJ'];
  for (const g of groups) {
    const res = await call(db, '/v1/auth/recovery/redeem', { body: { code: `${g}-${g}-${g}-${g}` }, ip });
    assert.equal(res.status, 401, g);
  }
  const blocked = await call(db, '/v1/auth/recovery/redeem', { body: { code: made.data.code }, ip });
  assert.equal(blocked.status, 429);
  const other = await call(db, '/v1/auth/recovery/redeem', { body: { code: made.data.code }, ip: '198.51.100.21' });
  assert.equal(other.status, 200, JSON.stringify(other.data));
  assert.match(other.setCookie, /fairway_session=/);
});

test('normalize accepts the usual mistyped recovery letters', () => {
  assert.equal(normalizeRecoveryCode('iilo-uuuu-oooo-llll'), '1110VVVV00001111');
  assert.equal(normalizeRecoveryCode('  abcd efgh jkmn pqrs '), 'ABCDEFGHJKMNPQRS');
});

test('merge keeps unlocks and the better score, and a fresh phone takes the cloud save', () => {
  const local = trickSave({
    training: blankCourse({
      ch: { 2: { cleared: true, stars: 2, best: 5, makes: 1 } },
      normal: { best: 18, rounds: 1, bestCard: [2, 2, 2, 2, 2, 2, 2, 2, 2] },
      hardcore: { bestCleared: 8, bestReached: 8, clears: 1 },
    }),
    course2: blankCourse({
      tracks: { trick: { holes: Array(9).fill(true), cleared: true }, par3: blankTrack() },
    }),
  });
  const remote = trickSave({
    training: blankCourse({
      ch: {
        0: { cleared: true, stars: 3, best: 1, makes: 4 },
        1: { cleared: true, stars: 1, best: 2, makes: 1 },
        2: { cleared: true, stars: 1, best: 9, makes: 1 },
      },
      normal: { best: 30, rounds: 2 },
      hardcore: { bestCleared: 3, bestReached: 4 },
    }),
    course3: blankCourse({
      ch: { 0: { cleared: true, stars: 2, best: 2 } },
    }),
  });
  const merged = JSON.parse(mergeTrickRaw(JSON.stringify(local), JSON.stringify(remote)));
  const t = merged.courses.training;
  assert.equal(t.ch[0].stars, 3);
  assert.equal(t.ch[0].best, 1);
  assert.equal(t.ch[1].cleared, true);
  assert.equal(t.ch[2].stars, 2);
  assert.equal(t.ch[2].best, 5);
  assert.equal(t.normal.best, 18);
  assert.equal(t.normal.rounds, 2);
  assert.equal(t.hardcore.bestCleared, 8);
  assert.equal(t.hardcore.bestReached, 8);
  assert.equal(merged.courses.course2.tracks.trick.cleared, true);
  assert.equal(merged.courses.course3.ch[0].stars, 2);

  const freshPhone = JSON.parse(mergeTrickRaw(null, JSON.stringify(remote)));
  assert.equal(freshPhone.courses.training.ch[0].stars, 3);
  assert.equal(trickHasProgress(freshPhone), true);

  const kept = JSON.parse(mergeTrickRaw(JSON.stringify(local), JSON.stringify(trickSave({}))));
  assert.equal(kept.courses.course2.tracks.trick.cleared, true);

  const localBag = { gold: 80, bag: { bent_grass: 1, iron: 2 }, soul: {}, capacity: 20, daily: { date: '2026-12-01', nodes: 1 }, shopDaily: { date: '2026-12-01', bought: {} }, chests: { date: '2026-12-01', normal: 0, hard: 0, hardcore: 0, log: [] }, round: { training: { holes: { 1: [{ index: 0 }] } } } };
  const remoteBag = { gold: 30, bag: { bent_grass: 4 }, soul: { course_clover: 1 }, capacity: 20, daily: { date: '2026-12-01', nodes: 3 }, shopDaily: { date: '2026-12-01', bought: {} }, chests: { date: '2026-12-01', normal: 1, hard: 0, hardcore: 0, log: [] }, round: {} };
  const bags = JSON.parse(mergeGatherRaw(JSON.stringify(localBag), JSON.stringify(remoteBag)));
  assert.equal(bags.gold, 80);
  assert.equal(bags.bag.bent_grass, 4);
  assert.equal(bags.bag.iron, 2);
  assert.equal(bags.soul.course_clover, 1);
  assert.equal(bags.daily.nodes, 3);
  assert.equal(bags.round.training.holes[1][0].index, 0);

  const freshGather = { gold: 50, bag: { bent_grass: 0 }, soul: { course_clover: 0 }, capacity: 20, daily: { date: '2026-12-18', nodes: 0 }, shopDaily: { date: '2026-12-18', bought: {} }, chests: { date: '2026-12-18', normal: 0, hard: 0, hardcore: 0, log: [] }, round: {} };
  assert.equal(gatherHasProgress(freshGather), false);
  const taken = JSON.parse(mergeGatherRaw(JSON.stringify(freshGather), JSON.stringify({ ...remoteBag, gold: 12 })));
  assert.equal(taken.gold, 12);
  assert.equal(taken.bag.bent_grass, 4);
});

test('signing in on a phone merges into the live save and does not drop a better local card', async () => {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const local = trickSave({
    training: blankCourse({ ch: { 2: { cleared: true, stars: 2, best: 4, makes: 1 } } }),
    course2: blankCourse({ tracks: { trick: { holes: Array(9).fill(true), cleared: true } } }),
  });
  const remote = trickSave({
    training: blankCourse({
      ch: {
        0: { cleared: true, stars: 3, best: 1, makes: 2 },
        2: { cleared: true, stars: 1, best: 6, makes: 1 },
      },
    }),
  });
  mem.set('fairway.trickshot.v1', JSON.stringify(local));
  mem.set('fairway.gathering.v1', JSON.stringify({
    gold: 90, bag: { bent_grass: 2 }, soul: {}, capacity: 20,
    daily: { date: '2026-12-18', nodes: 2 },
    shopDaily: { date: '2026-12-18', bought: {} },
    chests: { date: '2026-12-18', normal: 0, hard: 0, hardcore: 0, log: [] },
    round: {},
  }));
  const { Ledger } = await import('../src/ledger.js');
  const { Save } = await import('../src/save.js');
  const { GatherSave } = await import('../src/gatherSave.js');
  const cloudId = uid();
  Ledger.adoptCloud(
    { id: cloudId, name: 'Billboard Nell', createdAt: '2026-12-01T00:00:00.000Z' },
    {
      rev: 4,
      trick: JSON.stringify(remote),
      gather: JSON.stringify({
        gold: 40, bag: { bent_grass: 5, iron: 1 }, soul: {}, capacity: 20,
        daily: { date: '2026-12-18', nodes: 1 },
        shopDaily: { date: '2026-12-18', bought: {} },
        chests: { date: '2026-12-18', normal: 0, hard: 0, hardcore: 0, log: [] },
        round: {},
      }),
    },
  );
  assert.equal(Ledger.account().id, cloudId);
  assert.equal(Ledger.account().name, 'Billboard Nell');
  Save.use('training');
  assert.equal(Save.ch(1).stars, 3);
  assert.equal(Save.ch(1).best, 1);
  assert.equal(Save.ch(3).stars, 2);
  assert.equal(Save.ch(3).best, 4);
  Save.use('course2');
  assert.equal(Save.trickDone(), true);
  assert.equal(GatherSave.gold(), 90);
  assert.equal(GatherSave.bag().bent_grass, 5);
  assert.equal(GatherSave.bag().iron, 1);

  Ledger.becomeGuest({ wipe: true });
  assert.notEqual(Ledger.account().id, cloudId);
  Save.use('training');
  assert.equal(Save.ch(1).stars, 0);
  assert.equal(Save.trickDone(), false);
  assert.equal(GatherSave.gold(), 50);
});

test('an expired passkey challenge is rejected and a claimed card cannot be registered without a session', async () => {
  const { raw, db } = fresh();
  const account = guest('Neon June');
  const key = await p256();
  const opted = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id } });
  raw.prepare(`UPDATE auth_challenges SET expires_at = '2000-01-01T00:00:00.000Z'`).run();
  const reg = await registrationBody({ key, challenge: opted.data.publicKey.challenge });
  const expired = await call(db, '/v1/auth/passkey/register/verify', { body: reg });
  assert.equal(expired.status, 400);

  const opted2 = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id } });
  const created = await call(db, '/v1/auth/passkey/register/verify', {
    body: await registrationBody({ key, challenge: opted2.data.publicKey.challenge, fmt: 'none' }),
  });
  assert.equal(created.status, 200);
  const blocked = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id } });
  assert.equal(blocked.status, 401);
  assert.equal(blocked.data.protected, true);
  const allowed = await call(db, '/v1/auth/passkey/register/options', { body: { accountId: account.id }, cookie: created.token });
  assert.equal(allowed.status, 200);
});

test('the auth Pages functions answer /v1/auth/me', async () => {
  const { db } = fresh();
  const { onRequest } = await import('../functions/v1/auth/me.js');
  const res = await onRequest({
    request: new Request(`${ORIGIN}/v1/auth/me`),
    env: { DB: db },
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.authenticated, false);
});
