import { LIMITS } from './contracts.js';

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Bytes(data: Uint8Array): string {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;

  const view = new DataView(buf.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function sha256Utf8(text: string): string {
  return sha256Bytes(new TextEncoder().encode(text));
}

/** Compact deterministic UTF-8 JSON. The integer-only pinned KG fixtures match
 * Python's canonical digest; arbitrary fractional plot values use ECMAScript
 * shortest round-trip number formatting (not a Python-float compatibility claim). */
export function canonicalJson(value: unknown): string {
  const stack = new Set<object>();
  let count = 0;
  let bytes = 0;
  const encoder = new TextEncoder();
  const emit = (v: string) => {
    // ASCII tokens have exactly one UTF-8 byte per code unit; reuse the encoder for non-ASCII.
    bytes += /^[\x00-\x7f]*$/.test(v) ? v.length : encoder.encode(v).byteLength;
    if (bytes > LIMITS.MAX_PAYLOAD_BYTES) throw Error('PAYLOAD_OVERSIZE');
    return v;
  };
  const join = (parts: string[]) => {
    bytes += Math.max(0,parts.length-1);
    if (bytes > LIMITS.MAX_PAYLOAD_BYTES) throw Error('PAYLOAD_OVERSIZE');
    return parts.join(',');
  };
  const quote = (v: string) => {
    if (v.length > LIMITS.MAX_PAYLOAD_BYTES) throw Error('PAYLOAD_OVERSIZE');
    if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(v)) throw Error('INVALID_UNICODE');
    return emit(JSON.stringify(v));
  };
  function visit(v: unknown, depth: number): string {
    if (++count > 200_000 || depth > 64) throw Error('JSON_COMPLEXITY_LIMIT');
    if (v === null) return emit('null');
    if (typeof v === 'boolean') return emit(v ? 'true' : 'false');
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v))) throw Error('NONFINITE_OR_UNSAFE_NUMBER');
      return emit(String(v));
    }
    if (typeof v === 'string') return quote(v);
    if (depth>=64) throw Error('JSON_COMPLEXITY_LIMIT');
    if (typeof v !== 'object' || stack.has(v)) throw Error('UNSUPPORTED_JSON_TYPE_OR_CYCLE');
    stack.add(v);
    try {
      if (Array.isArray(v)) {
        if (v.length > 200_000) throw Error('JSON_COMPLEXITY_LIMIT');
        const parts: string[] = [];
        for (let i=0;i<v.length;i++) {
          const d=Object.getOwnPropertyDescriptor(v,String(i));
          if (!d || !('value' in d)) throw Error('INVALID_ARRAY');
          parts.push(visit(d.value,depth+1));
        }
        return emit('[')+join(parts)+emit(']');
      }
      if (Object.getPrototypeOf(v)!==Object.prototype && Object.getPrototypeOf(v)!==null) throw Error('NON_PLAIN_JSON_OBJECT');
      const keys=Object.keys(v).sort((a,b)=>a<b?-1:a>b?1:0);
      if (keys.length > 200_000) throw Error('JSON_COMPLEXITY_LIMIT');
      const parts: string[]=[];
      for (const k of keys) {
        const d=Object.getOwnPropertyDescriptor(v,k);
        if (!d || !('value' in d)) throw Error('JSON_ACCESSOR');
        parts.push(quote(k)+emit(':')+visit(d.value,depth+1));
      }
      return emit('{')+join(parts)+emit('}');
    } finally { stack.delete(v); }
  }
  const result=visit(value,0);
  if (encoder.encode(result).byteLength>LIMITS.MAX_PAYLOAD_BYTES) throw Error('PAYLOAD_OVERSIZE');
  return result;
}

export function digestCanonicalObject(value: unknown): string {
  return sha256Utf8(canonicalJson(value));
}

/**
 * Strict raw JSON parser enforcing:
 * - UTF-8 byte length <= 1,000,000 bytes
 * - No duplicate object keys at any nesting level
 * - No non-finite numeric literals (NaN, Infinity, -Infinity)
 */
export function parseStrictJson(raw: string | Uint8Array): unknown {
  const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw;
  if (bytes.byteLength > LIMITS.MAX_PAYLOAD_BYTES) {
    throw new Error(`PAYLOAD_OVERSIZE: ${bytes.byteLength} bytes exceeds ${LIMITS.MAX_PAYLOAD_BYTES}`);
  }
  const text = typeof raw === 'string' ? raw : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let pos = 0;
  const len = text.length;

  function skipWs(): void {
    while (pos < len) {
      const ch = text.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        pos++;
      } else {
        break;
      }
    }
  }

  let valueCount = 0;
  function parseValue(depth = 0): unknown {
    if (++valueCount > 200_000 || depth > 64) throw new Error("JSON_COMPLEXITY_LIMIT");
    skipWs();
    if (pos >= len) throw new Error('SYNTAX_ERROR: unexpected end of JSON');
    const ch = text[pos];
    if(depth>=64 && (ch==='{'||ch==='['))throw Error('JSON_COMPLEXITY_LIMIT');
    if (ch === '{') return parseObject(depth);
    if (ch === '[') return parseArray(depth);
    if (ch === '"') return parseString();
    if (ch === 't') {
      if (text.slice(pos, pos + 4) === 'true') {
        pos += 4;
        return true;
      }
      throw new Error('SYNTAX_ERROR: invalid literal');
    }
    if (ch === 'f') {
      if (text.slice(pos, pos + 5) === 'false') {
        pos += 5;
        return false;
      }
      throw new Error('SYNTAX_ERROR: invalid literal');
    }
    if (ch === 'n') {
      if (text.slice(pos, pos + 4) === 'null') {
        pos += 4;
        return null;
      }
      throw new Error('SYNTAX_ERROR: invalid literal');
    }
    if (ch === '-' || (ch! >= '0' && ch! <= '9')) {
      return parseNumber();
    }
    if (
      text.slice(pos, pos + 3) === 'NaN' ||
      text.slice(pos, pos + 8) === 'Infinity' ||
      text.slice(pos, pos + 9) === '-Infinity'
    ) {
      throw new Error('NONFINITE_NUMBER: NaN/Infinity forbidden');
    }
    throw new Error(`SYNTAX_ERROR: unexpected token at position ${pos}`);
  }

  function parseString(): string {
    const start = pos;
    pos++; // skip opening quote
    while (pos < len) {
      const ch = text[pos];
      if (ch === '\\') {
        pos += 2;
      } else if (ch === '"') {
        pos++;
        const value=JSON.parse(text.slice(start,pos)) as string;
        if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)) throw Error('INVALID_UNICODE');
        return value;
      } else {
        pos++;
      }
    }
    throw new Error('SYNTAX_ERROR: unterminated string');
  }

  function parseNumber(): number {
    if (text.slice(pos,pos+9)==='-Infinity') throw Error('NONFINITE_NUMBER');
    const numberPattern=/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    numberPattern.lastIndex=pos;
    const match=numberPattern.exec(text);
    if (!match) throw Error('SYNTAX_ERROR: invalid number');
    pos=numberPattern.lastIndex;
    if (pos<len && !/[\s,}\]]/.test(text[pos]!)) throw Error('SYNTAX_ERROR: invalid number delimiter');
    const num=Number(match[0]);
    if (!Number.isFinite(num)) throw Error('NONFINITE_NUMBER');
    if (Number.isInteger(num) && !Number.isSafeInteger(num)) throw Error('UNSAFE_INTEGER');
    return num;
  }

  function parseArray(depth: number): unknown[] {
    pos++; // '['
    const arr: unknown[] = [];
    skipWs();
    if (text[pos] === ']') {
      pos++;
      return arr;
    }
    while (true) {
      arr.push(parseValue(depth+1));
      skipWs();
      if (text[pos] === ',') {
        pos++;
        continue;
      }
      if (text[pos] === ']') {
        pos++;
        return arr;
      }
      throw new Error(`SYNTAX_ERROR: expected ',' or ']' at ${pos}`);
    }
  }

  function parseObject(depth: number): Record<string, unknown> {
    pos++; // '{'
    const obj: Record<string, unknown> = Object.create(null);
    const seen = new Set<string>();
    skipWs();
    if (text[pos] === '}') {
      pos++;
      return { ...obj };
    }
    while (true) {
      skipWs();
      if (text[pos] !== '"') throw new Error(`SYNTAX_ERROR: expected string key at ${pos}`);
      const key = parseString();
      if (seen.has(key)) {
        throw new Error(`DUPLICATE_KEY: duplicate object key "${key}"`);
      }
      seen.add(key);
      skipWs();
      if (text[pos] !== ':') throw new Error(`SYNTAX_ERROR: expected ':' at ${pos}`);
      pos++;
      obj[key] = parseValue(depth+1);
      skipWs();
      if (text[pos] === ',') {
        pos++;
        continue;
      }
      if (text[pos] === '}') {
        pos++;
        return { ...obj };
      }
      throw new Error(`SYNTAX_ERROR: expected ',' or '}' at ${pos}`);
    }
  }

  const parsed = parseValue();
  skipWs();
  if (pos !== len) {
    throw new Error(`SYNTAX_ERROR: trailing characters at position ${pos}`);
  }
  return parsed;
}
