// WebAuthn registration and assertion checks for Cloudflare Workers.
// Signatures are verified with crypto.subtle. Nothing here trusts the browser's word
// about the signature, the rpId hash, the origin, or the sign counter.
import { b64urlToBytes, bytesToB64url } from './b64url.js';
import { decodeCbor } from './cbor.js';

const P256 = 32;

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(digest);
}

function utf8(s) {
  return new TextEncoder().encode(s);
}

/** DER ECDSA (WebAuthn) or raw r||s (Web Crypto) → raw r||s of `size` bytes each. */
export function ecdsaToRaw(signature, size = P256) {
  const sig = signature instanceof Uint8Array ? signature : new Uint8Array(signature);
  if (sig.length === size * 2) return sig;
  if (sig.length < 8 || sig[0] !== 0x30) return null;
  let i = 1;
  let len = sig[i++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 2 || i + n > sig.length) return null;
    len = 0;
    for (let k = 0; k < n; k++) len = (len << 8) | sig[i++];
  }
  if (i + len > sig.length) return null;
  const end = i + len;
  if (sig[i++] !== 0x02) return null;
  const rlen = sig[i++];
  if (rlen < 1 || i + rlen > end) return null;
  const r = sig.subarray(i, i + rlen);
  i += rlen;
  if (sig[i++] !== 0x02) return null;
  const slen = sig[i++];
  if (slen < 1 || i + slen !== end) return null;
  const s = sig.subarray(i, i + slen);
  function fixed(buf) {
    let start = 0;
    while (start < buf.length - 1 && buf[start] === 0) start++;
    const body = buf.subarray(start);
    if (body.length > size) return null;
    const out = new Uint8Array(size);
    out.set(body, size - body.length);
    return out;
  }
  const rr = fixed(r);
  const ss = fixed(s);
  if (!rr || !ss) return null;
  return concat([rr, ss]);
}

function mapGet(map, key) {
  if (!(map instanceof Map)) return undefined;
  if (map.has(key)) return map.get(key);
  return undefined;
}

export function parseAuthData(authData) {
  if (!(authData instanceof Uint8Array) || authData.length < 37) throw new Error('authData');
  const rpIdHash = authData.subarray(0, 32);
  const flags = authData[32];
  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
  const signCount = view.getUint32(33);
  const userPresent = (flags & 0x01) === 0x01;
  let credentialId = null;
  let cose = null;
  if (flags & 0x40) {
    if (authData.length < 55) throw new Error('authData');
    const credLen = view.getUint16(53);
    const idStart = 55;
    if (credLen < 1 || credLen > 1023 || authData.length < idStart + credLen + 1) throw new Error('authData');
    credentialId = authData.subarray(idStart, idStart + credLen);
    const decoded = decodeCbor(authData.subarray(idStart + credLen));
    cose = decoded.value;
  }
  return { rpIdHash, flags, signCount, userPresent, credentialId, cose };
}

function parseClientData(clientDataJSON) {
  let text;
  try { text = new TextDecoder().decode(clientDataJSON); } catch (e) { throw new Error('clientData'); }
  if (text.length > 16384) throw new Error('clientData');
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('clientData'); }
  if (!data || typeof data !== 'object') throw new Error('clientData');
  return data;
}

function sameChallenge(stored, presented) {
  if (typeof stored !== 'string' || typeof presented !== 'string') return false;
  if (stored === presented) return true;
  try { return equalBytes(b64urlToBytes(stored), b64urlToBytes(presented)); } catch (e) { return false; }
}

async function expectCommon({ clientDataJSON, authData, type, origin, rpId, challenge }) {
  const client = parseClientData(clientDataJSON);
  if (client.type !== type) throw new Error('type');
  if (client.crossOrigin === true) throw new Error('origin');
  if (client.origin !== origin) throw new Error('origin');
  if (!sameChallenge(challenge, client.challenge)) throw new Error('challenge');
  const parsed = parseAuthData(authData);
  if (!parsed.userPresent) throw new Error('user present');
  const expected = await sha256(utf8(rpId));
  if (!equalBytes(expected, parsed.rpIdHash)) throw new Error('rpId');
  const clientHash = await sha256(clientDataJSON);
  return { parsed, clientHash };
}

function unsigned(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length) return null;
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  return bytes.subarray(i);
}

export function coseToJwk(cose) {
  if (!(cose instanceof Map)) throw new Error('public key');
  const kty = mapGet(cose, 1);
  const alg = mapGet(cose, 3);
  if (kty === 2) {
    if (alg !== -7) throw new Error('alg');
    if (mapGet(cose, -1) !== 1) throw new Error('public key');
    const x = mapGet(cose, -2);
    const y = mapGet(cose, -3);
    if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
      throw new Error('public key');
    }
    return {
      alg: -7,
      jwk: { kty: 'EC', crv: 'P-256', x: bytesToB64url(x), y: bytesToB64url(y), ext: true },
    };
  }
  if (kty === 3) {
    if (alg !== -257) throw new Error('alg');
    const n = unsigned(mapGet(cose, -1));
    const e = unsigned(mapGet(cose, -2));
    if (!n || !e || n.length < 128 || e.length < 1) throw new Error('public key');
    return {
      alg: -257,
      jwk: { kty: 'RSA', n: bytesToB64url(n), e: bytesToB64url(e), alg: 'RS256', ext: true },
    };
  }
  throw new Error('alg');
}

async function importJwk(jwk, alg) {
  if (alg === -7) {
    return crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
  }
  if (alg === -257) {
    return crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  }
  throw new Error('alg');
}

async function verifySig(alg, key, data, signature) {
  const sig = signature instanceof Uint8Array ? signature : new Uint8Array(signature);
  if (alg === -7) {
    const raw = ecdsaToRaw(sig, P256);
    if (!raw) return false;
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, raw, data);
  }
  if (alg === -257) {
    return crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, sig, data);
  }
  return false;
}

/**
 * Check a registration response.
 * fmt "packed" self-attestation (no x5c) must verify ES256 or RS256 over
 * authenticatorData || SHA-256(clientDataJSON). fmt "none" has no signature
 * in the WebAuthn spec (Face ID / Touch ID when attestation is "none"); the
 * structural checks still run, and every later sign-in assertion is verified.
 */
export async function verifyRegistration({ attestationObject, clientDataJSON, rawId, origin, rpId, challenge }) {
  if (!(attestationObject instanceof Uint8Array) || attestationObject.length < 40 || attestationObject.length > 65536) {
    throw new Error('attestation');
  }
  if (!(clientDataJSON instanceof Uint8Array) || !(rawId instanceof Uint8Array) || rawId.length < 1) {
    throw new Error('attestation');
  }
  let decoded;
  try { decoded = decodeCbor(attestationObject); } catch (e) { throw new Error('attestation'); }
  if (decoded.end !== attestationObject.length) throw new Error('attestation');
  const obj = decoded.value;
  if (!(obj instanceof Map)) throw new Error('attestation');
  const fmt = mapGet(obj, 'fmt');
  const authData = mapGet(obj, 'authData');
  const attStmt = mapGet(obj, 'attStmt');
  if (typeof fmt !== 'string' || !(authData instanceof Uint8Array) || !(attStmt instanceof Map)) {
    throw new Error('attestation');
  }
  const { parsed, clientHash } = await expectCommon({
    clientDataJSON, authData, type: 'webauthn.create', origin, rpId, challenge,
  });
  if (!parsed.credentialId || !parsed.cose) throw new Error('attestation');
  if (!equalBytes(parsed.credentialId, rawId)) throw new Error('attestation');
  const { alg, jwk } = coseToJwk(parsed.cose);
  const key = await importJwk(jwk, alg);
  if (fmt === 'packed') {
    if (attStmt.has('x5c')) throw new Error('attestation');
    const stmtAlg = mapGet(attStmt, 'alg');
    const sig = mapGet(attStmt, 'sig');
    if (stmtAlg !== alg || !(sig instanceof Uint8Array) || sig.length < 8) throw new Error('signature');
    const ok = await verifySig(alg, key, concat([authData, clientHash]), sig);
    if (!ok) throw new Error('signature');
  } else if (fmt === 'none') {
    if (attStmt.size !== 0) throw new Error('attestation');
  } else {
    throw new Error('format');
  }
  return {
    credentialId: parsed.credentialId,
    publicKeyJwk: jwk,
    alg,
    signCount: parsed.signCount,
  };
}

/** Check a sign-in assertion. ES256 and RS256 only. signCount must move forward when both sides count. */
export async function verifyAssertion({ authenticatorData, clientDataJSON, signature, origin, rpId, challenge, publicKeyJwk, prevCounter }) {
  if (!(authenticatorData instanceof Uint8Array) || !(clientDataJSON instanceof Uint8Array) || !(signature instanceof Uint8Array)) {
    throw new Error('assertion');
  }
  if (signature.length < 8 || signature.length > 1024) throw new Error('signature');
  const { parsed, clientHash } = await expectCommon({
    clientDataJSON, authData: authenticatorData, type: 'webauthn.get', origin, rpId, challenge,
  });
  const alg = publicKeyJwk && publicKeyJwk.kty === 'RSA' ? -257 : -7;
  if (alg === -7 && publicKeyJwk.crv !== 'P-256') throw new Error('alg');
  const key = await importJwk(publicKeyJwk, alg);
  const ok = await verifySig(alg, key, concat([authenticatorData, clientHash]), signature);
  if (!ok) throw new Error('signature');
  const prev = prevCounter | 0;
  if (parsed.signCount > 0 && prev > 0 && parsed.signCount <= prev) throw new Error('counter');
  return { signCount: parsed.signCount };
}
