// Just enough CBOR for WebAuthn attestation objects and COSE keys.
// Maps keep their original key types (integers for COSE, strings for attestation).

function readUint(data, i, ai) {
  if (ai < 24) return { n: ai, i };
  if (ai === 24) {
    if (i >= data.length) throw new Error('cbor truncated');
    return { n: data[i], i: i + 1 };
  }
  if (ai === 25) {
    if (i + 2 > data.length) throw new Error('cbor truncated');
    return { n: (data[i] << 8) | data[i + 1], i: i + 2 };
  }
  if (ai === 26) {
    if (i + 4 > data.length) throw new Error('cbor truncated');
    const n = ((data[i] * 2 ** 24) + (data[i + 1] << 16) + (data[i + 2] << 8) + data[i + 3]) >>> 0;
    return { n, i: i + 4 };
  }
  if (ai === 27) {
    if (i + 8 > data.length) throw new Error('cbor truncated');
    let n = 0;
    for (let k = 0; k < 8; k++) n = n * 256 + data[i + k];
    return { n, i: i + 8 };
  }
  throw new Error('cbor bad int');
}

function decodeAt(data, i) {
  if (i >= data.length) throw new Error('cbor truncated');
  const ib = data[i];
  i += 1;
  const major = ib >> 5;
  const ai = ib & 31;
  if (ai === 31) throw new Error('cbor indefinite');
  if (major === 0) {
    const u = readUint(data, i, ai);
    return { value: u.n, i: u.i };
  }
  if (major === 1) {
    const u = readUint(data, i, ai);
    return { value: -1 - u.n, i: u.i };
  }
  if (major === 2 || major === 3) {
    const u = readUint(data, i, ai);
    if (u.i + u.n > data.length) throw new Error('cbor truncated');
    const slice = data.subarray(u.i, u.i + u.n);
    const value = major === 2 ? slice : new TextDecoder().decode(slice);
    return { value, i: u.i + u.n };
  }
  if (major === 4) {
    const u = readUint(data, i, ai);
    i = u.i;
    const arr = [];
    for (let k = 0; k < u.n; k++) {
      const item = decodeAt(data, i);
      arr.push(item.value);
      i = item.i;
    }
    return { value: arr, i };
  }
  if (major === 5) {
    const u = readUint(data, i, ai);
    i = u.i;
    const map = new Map();
    for (let k = 0; k < u.n; k++) {
      const key = decodeAt(data, i);
      const val = decodeAt(data, key.i);
      map.set(key.value, val.value);
      i = val.i;
    }
    return { value: map, i };
  }
  if (major === 6) {
    const u = readUint(data, i, ai);
    return decodeAt(data, u.i);
  }
  if (major === 7 && ai === 20) return { value: false, i };
  if (major === 7 && ai === 21) return { value: true, i };
  if (major === 7 && ai === 22) return { value: null, i };
  throw new Error('cbor unsupported');
}

export function decodeCbor(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = decodeAt(data, 0);
  return { value: out.value, end: out.i };
}

function head(major, n) {
  if (n < 24) return Uint8Array.of((major << 5) | n);
  if (n < 256) return Uint8Array.of((major << 5) | 24, n);
  if (n < 65536) return Uint8Array.of((major << 5) | 25, (n >> 8) & 255, n & 255);
  const b = new Uint8Array(5);
  b[0] = (major << 5) | 26;
  new DataView(b.buffer).setUint32(1, n >>> 0);
  return b;
}

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function encodeCbor(value) {
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) throw new Error('cbor int');
    if (value >= 0) return head(0, value);
    return head(1, -1 - value);
  }
  if (typeof value === 'string') {
    const b = new TextEncoder().encode(value);
    return concat([head(3, b.length), b]);
  }
  if (value instanceof Uint8Array) return concat([head(2, value.length), value]);
  if (value instanceof Map) {
    const parts = [head(5, value.size)];
    for (const [k, v] of value) parts.push(encodeCbor(k), encodeCbor(v));
    return concat(parts);
  }
  if (Array.isArray(value)) {
    const parts = [head(4, value.length)];
    for (const item of value) parts.push(encodeCbor(item));
    return concat(parts);
  }
  throw new Error('cbor encode');
}
