// Front Counter actions for passkeys and one-time transfer codes.
// The plaintext code lives only in this module until the player dismisses it.
import { Ledger } from './ledger.js';

const flash = { panel: 'home', code: '', message: '', busy: false };

export function saveFlash() {
  return flash;
}

export function passkeyAvailable() {
  return typeof PublicKeyCredential !== 'undefined';
}

function b64urlToBuf(s) {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function bufToB64url(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function creationOptions(pk) {
  return {
    challenge: b64urlToBuf(pk.challenge),
    rp: pk.rp,
    user: { ...pk.user, id: b64urlToBuf(pk.user.id) },
    pubKeyCredParams: pk.pubKeyCredParams,
    timeout: pk.timeout,
    attestation: pk.attestation,
    authenticatorSelection: pk.authenticatorSelection,
    excludeCredentials: (pk.excludeCredentials || []).map((c) => ({ ...c, id: b64urlToBuf(c.id) })),
  };
}

function requestOptions(pk) {
  return {
    challenge: b64urlToBuf(pk.challenge),
    timeout: pk.timeout,
    rpId: pk.rpId,
    userVerification: pk.userVerification,
    allowCredentials: (pk.allowCredentials || []).map((c) => ({ ...c, id: b64urlToBuf(c.id) })),
  };
}

function credToJSON(cred) {
  const r = cred.response;
  const response = { clientDataJSON: bufToB64url(r.clientDataJSON) };
  if (r.attestationObject) response.attestationObject = bufToB64url(r.attestationObject);
  if (r.authenticatorData) response.authenticatorData = bufToB64url(r.authenticatorData);
  if (r.signature) response.signature = bufToB64url(r.signature);
  if (r.userHandle) response.userHandle = bufToB64url(r.userHandle);
  if (typeof r.getTransports === 'function') response.transports = r.getTransports();
  return { id: cred.id, rawId: bufToB64url(cred.rawId), type: cred.type, response };
}

function friendly(err) {
  const name = err && err.name;
  if (name === 'NotAllowedError') return 'The passkey prompt was closed.';
  if (name === 'InvalidStateError') return 'This phone already has a passkey for the card.';
  const msg = String(err && err.message || err || 'something went wrong');
  if (/no scorebook|failed to fetch|networkerror|load failed/i.test(msg)) {
    return 'The scorebook did not answer. This card stays on the phone.';
  }
  if (/sign in required/i.test(msg)) return 'This card is saved. Sign in on this phone first.';
  if (/too many tries/i.test(msg)) return 'Too many tries. Wait a bit, then try the code again.';
  return msg;
}

async function authFetch(path, body) {
  await Ledger.whenReady();
  const base = Ledger.apiBase();
  if (base == null) throw new Error('no scorebook');
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    credentials: Ledger.requestCreds(),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  let data = {};
  try { data = await res.json(); } catch (e) { data = { ok: false, error: 'bad response' }; }
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.data = data;
    throw err;
  }
  return data;
}

function applySignedIn(data) {
  if (data && data.account) Ledger.adoptCloud(data.account, data.progress);
  Ledger.noteDevice({
    authenticated: true,
    protected: !!data.protected,
    passkeys: Array.isArray(data.passkeys) ? data.passkeys.length : Ledger.deviceStatus().passkeys,
    recoveryActive: !!(data.recovery && data.recovery.active),
    recoveryExpires: data.recovery && data.recovery.expiresAt || null,
    needsSignIn: false,
    offline: false,
  });
}

export function showSignIn() {
  flash.panel = 'signin';
  flash.message = '';
  flash.code = '';
}

export function showHome() {
  flash.panel = 'home';
  flash.message = '';
}

export function dismissCode() {
  flash.code = '';
  flash.panel = 'home';
  flash.message = 'That code is not shown again. Pete only had the one copy.';
}

export async function addPasskey() {
  if (flash.busy) return;
  if (!passkeyAvailable()) {
    flash.message = 'This phone cannot make a passkey. A transfer code still works.';
    return;
  }
  flash.busy = true;
  flash.message = '';
  try {
    const account = Ledger.account();
    const options = await authFetch('/v1/auth/passkey/register/options', { accountId: account.id, name: account.name });
    const cred = await navigator.credentials.create({ publicKey: creationOptions(options.publicKey) });
    if (!cred) throw new Error('passkey was not accepted');
    const data = await authFetch('/v1/auth/passkey/register/verify', credToJSON(cred));
    flash.panel = 'home';
    flash.message = 'Passkey saved. This card can sign in with Face ID or Touch ID.';
    applySignedIn(data);
  } catch (e) {
    flash.message = friendly(e);
  } finally {
    flash.busy = false;
  }
}

export async function getRecoveryCode() {
  if (flash.busy) return;
  flash.busy = true;
  flash.message = '';
  try {
    const account = Ledger.account();
    const data = await authFetch('/v1/auth/recovery/generate', { accountId: account.id });
    flash.code = data.code || '';
    flash.panel = 'code';
    flash.message = '';
    applySignedIn(data);
  } catch (e) {
    flash.message = friendly(e);
  } finally {
    flash.busy = false;
  }
}

export async function copyRecoveryCode() {
  if (!flash.code) return false;
  try {
    await navigator.clipboard.writeText(flash.code);
    flash.message = 'Copied. Paste it on the other phone, then put the paper away.';
    return true;
  } catch (e) {
    flash.message = 'Select the code and copy it. This phone blocked the clipboard.';
    return false;
  }
}

export async function signInPasskey() {
  if (flash.busy) return;
  if (!passkeyAvailable()) {
    flash.message = 'This phone cannot use a passkey. Type the transfer code instead.';
    return;
  }
  flash.busy = true;
  flash.message = '';
  try {
    const options = await authFetch('/v1/auth/passkey/login/options', {});
    const cred = await navigator.credentials.get({ publicKey: requestOptions(options.publicKey) });
    if (!cred) throw new Error('passkey was not accepted');
    const data = await authFetch('/v1/auth/passkey/login/verify', credToJSON(cred));
    flash.panel = 'home';
    flash.code = '';
    flash.message = 'Signed in. Unlocks and best scores from both phones are kept.';
    applySignedIn(data);
  } catch (e) {
    flash.message = friendly(e);
  } finally {
    flash.busy = false;
  }
}

export async function redeemRecovery(code) {
  if (flash.busy) return;
  flash.busy = true;
  flash.message = '';
  try {
    const data = await authFetch('/v1/auth/recovery/redeem', { code });
    flash.panel = 'home';
    flash.code = '';
    flash.message = 'That transfer code worked once and is now torn up. Unlocks and best scores were kept.';
    applySignedIn(data);
  } catch (e) {
    flash.message = friendly(e);
  } finally {
    flash.busy = false;
  }
}

export async function signOutDevice() {
  if (flash.busy) return;
  flash.busy = true;
  flash.message = '';
  const saved = !!(Ledger.deviceStatus().protected || Ledger.deviceStatus().authenticated && Ledger.deviceStatus().passkeys);
  const wipe = !!Ledger.deviceStatus().protected;
  try {
    await Ledger.whenReady();
    const base = Ledger.apiBase();
    if (base != null) {
      await fetch(`${base}/v1/auth/logout`, { method: 'POST', credentials: Ledger.requestCreds() });
    }
  } catch (e) { /* the phone still becomes a guest even if the scorebook is quiet */ }
  Ledger.becomeGuest({ wipe });
  flash.panel = 'home';
  flash.code = '';
  flash.busy = false;
  flash.message = wipe || saved
    ? 'Signed out. This phone is a new guest. The cloud card is still there.'
    : 'Signed out of this phone.';
}
