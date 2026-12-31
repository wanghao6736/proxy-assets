/*
@Name      ChinaMobileAdClean
@Source    https://github.com/imthnio/loon-cmcc/blob/fb61c5c604cf5234ec479a21f2da4e3fd0d4c95e/Scripts/cmcc-ad-clean.js
@Updated   2026-12-31 @wanghao6736
@Version   0.1.0
*/

// Derived from ZenmoFeiShi/Qx cmcc-ad-clean.js (e9449f2c8e145942a420b6b4e4e29b7fc9aa9d12,
// Author: TG@ZenMoFiShi) and imthnio/loon-cmcc (fb61c5c604cf5234ec479a21f2da4e3fd0d4c95e).
// Rewritten for Surge, Quantumult X, and Loon response-body stage with non-reinstall
// DN/init/startInit splash cache overwrite, 12.6.0 popup fields, and host-safe headers.

(() => {
  'use strict';

  const KEY_SPECS = {
    '14': ['52595630684356316c5632354b59564a', '566a465351315a74566b517852546c51'],
    '2': ['47533756656c6b4a6c35495431757751', '39373931303237333431373131383139'],
  };
  const TARGET_URL = /^https?:\/\/(?:client|apm)\.app\.coc\.10086\.cn(?::(?:80|443))?\/biz-orange\/([^?#]+)(?:\?|$)/;
  const PLAINTEXT_APIS = new Set([
    'DN/init/startInit',
    'DN/homepagePopup/getSortInfo',
    'DN/homePage/getPopupInfo',
  ]);
  const CORE_TAB_IDS = new Set(['CT00033', 'CT00113', 'ZF10001']);
  const CORE_TAB_NAMES = new Set(['首页', '通信', '通话', '我的']);
  const FRAMING_HEADERS = /^(?:content-length|content-encoding|transfer-encoding)$/i;

  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  function hexBytes(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  const AES = (() => {
    const S = new Uint8Array(256);
    const I = new Uint8Array(256);
    const d = new Uint8Array(256);
    for (let i = 0; i < 256; i++) d[i] = i < 128 ? i << 1 : (i << 1) ^ 0x11b;
    let x = 0;
    let xi = 0;
    for (let i = 0; i < 256; i++) {
      let s = xi ^ (xi << 1) ^ (xi << 2) ^ (xi << 3) ^ (xi << 4);
      s = (s >>> 8) ^ (s & 255) ^ 0x63;
      S[x] = s;
      I[s] = x;
      const x2 = d[x];
      const x4 = d[x2];
      const x8 = d[x4];
      if (!x) {
        x = 1;
        xi = 1;
      } else {
        x = x2 ^ d[d[d[x8 ^ x2]]];
        xi ^= d[d[xi]];
      }
    }
    const T = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    const U = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < 256; i++) {
      const a = S[i];
      const a2 = d[a];
      const a3 = a2 ^ a;
      const t = ((a2 << 24) | (a << 16) | (a << 8) | a3) >>> 0;
      T[0][i] = t;
      T[1][i] = ((t >>> 8) | (t << 24)) >>> 0;
      T[2][i] = ((t >>> 16) | (t << 16)) >>> 0;
      T[3][i] = ((t >>> 24) | (t << 8)) >>> 0;
      const b = I[i];
      const b2 = d[b];
      const b4 = d[b2];
      const b8 = d[b4];
      const m9 = b8 ^ b;
      const mb = b8 ^ b2 ^ b;
      const md = b8 ^ b4 ^ b;
      const me = b8 ^ b4 ^ b2;
      const u = ((me << 24) | (m9 << 16) | (md << 8) | mb) >>> 0;
      U[0][i] = u;
      U[1][i] = ((u >>> 8) | (u << 24)) >>> 0;
      U[2][i] = ((u >>> 16) | (u << 16)) >>> 0;
      U[3][i] = ((u >>> 24) | (u << 8)) >>> 0;
    }

    function expand(key) {
      const w = new Uint32Array(44);
      let r = 1;
      for (let n = 0; n < 4; n++) {
        w[n] = ((key[n * 4] << 24) | (key[n * 4 + 1] << 16) | (key[n * 4 + 2] << 8) | key[n * 4 + 3]) >>> 0;
      }
      for (let n = 4; n < 44; n++) {
        let v = w[n - 1];
        if (n % 4 === 0) {
          v = ((S[(v >>> 16) & 255] << 24) | (S[(v >>> 8) & 255] << 16) | (S[v & 255] << 8) | S[v >>> 24]) ^ (r << 24);
          r = d[r] & 255;
        }
        w[n] = (w[n - 4] ^ v) >>> 0;
      }
      return w;
    }

    function invExpand(w) {
      const out = new Uint32Array(44);
      for (let r = 0; r <= 10; r++) {
        for (let c = 0; c < 4; c++) {
          const v = w[(10 - r) * 4 + c];
          out[r * 4 + c] = (r === 0 || r === 10)
            ? v
            : (U[0][S[v >>> 24]] ^ U[1][S[(v >>> 16) & 255]] ^ U[2][S[(v >>> 8) & 255]] ^ U[3][S[v & 255]]) >>> 0;
        }
      }
      return out;
    }

    const read32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
    const write32 = (b, p, v) => {
      b[p] = v >>> 24;
      b[p + 1] = (v >>> 16) & 255;
      b[p + 2] = (v >>> 8) & 255;
      b[p + 3] = v & 255;
    };

    const scheduleCache = new Map();
    function schedule(id) {
      let cached = scheduleCache.get(id);
      if (!cached) {
        const spec = hasOwn(KEY_SPECS, id) ? KEY_SPECS[id] : null;
        if (!spec) return null;
        const encWords = expand(hexBytes(spec[0]));
        cached = { encWords, decWords: invExpand(encWords), iv: hexBytes(spec[1]) };
        scheduleCache.set(id, cached);
      }
      return cached;
    }

    function encrypt(pt, { encWords: w, iv }) {
      const pad = 16 - (pt.length % 16);
      const n = pt.length + pad;
      const out = new Uint8Array(n);
      out.set(pt);
      out.fill(pad, pt.length);
      let c0 = read32(iv, 0);
      let c1 = read32(iv, 4);
      let c2 = read32(iv, 8);
      let c3 = read32(iv, 12);
      const [T0, T1, T2, T3] = T;
      for (let p = 0; p < n; p += 16) {
        let a = (read32(out, p) ^ c0 ^ w[0]) >>> 0;
        let b = (read32(out, p + 4) ^ c1 ^ w[1]) >>> 0;
        let c = (read32(out, p + 8) ^ c2 ^ w[2]) >>> 0;
        let e = (read32(out, p + 12) ^ c3 ^ w[3]) >>> 0;
        let k = 4;
        for (let r = 1; r < 10; r++) {
          const a1 = (T0[a >>> 24] ^ T1[(b >>> 16) & 255] ^ T2[(c >>> 8) & 255] ^ T3[e & 255] ^ w[k++]) >>> 0;
          const b1 = (T0[b >>> 24] ^ T1[(c >>> 16) & 255] ^ T2[(e >>> 8) & 255] ^ T3[a & 255] ^ w[k++]) >>> 0;
          const c1x = (T0[c >>> 24] ^ T1[(e >>> 16) & 255] ^ T2[(a >>> 8) & 255] ^ T3[b & 255] ^ w[k++]) >>> 0;
          const e1 = (T0[e >>> 24] ^ T1[(a >>> 16) & 255] ^ T2[(b >>> 8) & 255] ^ T3[c & 255] ^ w[k++]) >>> 0;
          a = a1;
          b = b1;
          c = c1x;
          e = e1;
        }
        c0 = (((S[a >>> 24] << 24) | (S[(b >>> 16) & 255] << 16) | (S[(c >>> 8) & 255] << 8) | S[e & 255]) ^ w[k++]) >>> 0;
        c1 = (((S[b >>> 24] << 24) | (S[(c >>> 16) & 255] << 16) | (S[(e >>> 8) & 255] << 8) | S[a & 255]) ^ w[k++]) >>> 0;
        c2 = (((S[c >>> 24] << 24) | (S[(e >>> 16) & 255] << 16) | (S[(a >>> 8) & 255] << 8) | S[b & 255]) ^ w[k++]) >>> 0;
        c3 = (((S[e >>> 24] << 24) | (S[(a >>> 16) & 255] << 16) | (S[(b >>> 8) & 255] << 8) | S[c & 255]) ^ w[k++]) >>> 0;
        write32(out, p, c0);
        write32(out, p + 4, c1);
        write32(out, p + 8, c2);
        write32(out, p + 12, c3);
      }
      return out;
    }

    function decrypt(ct, { decWords: w, iv }) {
      if (!ct.length || ct.length % 16 !== 0) return null;
      const out = new Uint8Array(ct.length);
      let c0 = read32(iv, 0);
      let c1 = read32(iv, 4);
      let c2 = read32(iv, 8);
      let c3 = read32(iv, 12);
      const [U0, U1, U2, U3] = U;
      for (let p = 0; p < ct.length; p += 16) {
        const n0 = read32(ct, p);
        const n1 = read32(ct, p + 4);
        const n2 = read32(ct, p + 8);
        const n3 = read32(ct, p + 12);
        let a = (n0 ^ w[0]) >>> 0;
        let b = (n1 ^ w[1]) >>> 0;
        let c = (n2 ^ w[2]) >>> 0;
        let e = (n3 ^ w[3]) >>> 0;
        let k = 4;
        for (let r = 1; r < 10; r++) {
          const a1 = (U0[a >>> 24] ^ U1[(e >>> 16) & 255] ^ U2[(c >>> 8) & 255] ^ U3[b & 255] ^ w[k++]) >>> 0;
          const b1 = (U0[b >>> 24] ^ U1[(a >>> 16) & 255] ^ U2[(e >>> 8) & 255] ^ U3[c & 255] ^ w[k++]) >>> 0;
          const c1x = (U0[c >>> 24] ^ U1[(b >>> 16) & 255] ^ U2[(a >>> 8) & 255] ^ U3[e & 255] ^ w[k++]) >>> 0;
          const e1 = (U0[e >>> 24] ^ U1[(c >>> 16) & 255] ^ U2[(b >>> 8) & 255] ^ U3[a & 255] ^ w[k++]) >>> 0;
          a = a1;
          b = b1;
          c = c1x;
          e = e1;
        }
        const o0 = (((I[a >>> 24] << 24) | (I[(e >>> 16) & 255] << 16) | (I[(c >>> 8) & 255] << 8) | I[b & 255]) ^ w[k++]) >>> 0;
        const o1 = (((I[b >>> 24] << 24) | (I[(a >>> 16) & 255] << 16) | (I[(e >>> 8) & 255] << 8) | I[c & 255]) ^ w[k++]) >>> 0;
        const o2 = (((I[c >>> 24] << 24) | (I[(b >>> 16) & 255] << 16) | (I[(a >>> 8) & 255] << 8) | I[e & 255]) ^ w[k++]) >>> 0;
        const o3 = (((I[e >>> 24] << 24) | (I[(c >>> 16) & 255] << 16) | (I[(b >>> 8) & 255] << 8) | I[a & 255]) ^ w[k++]) >>> 0;
        write32(out, p, (o0 ^ c0) >>> 0);
        write32(out, p + 4, (o1 ^ c1) >>> 0);
        write32(out, p + 8, (o2 ^ c2) >>> 0);
        write32(out, p + 12, (o3 ^ c3) >>> 0);
        c0 = n0;
        c1 = n1;
        c2 = n2;
        c3 = n3;
      }
      const pad = out[out.length - 1];
      if (pad < 1 || pad > 16) return null;
      for (let q = out.length - pad; q < out.length; q++) {
        if (out[q] !== pad) return null;
      }
      return out.subarray(0, out.length - pad);
    }

    return { schedule, encrypt, decrypt };
  })();

  const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const B64_MAP = (() => {
    const map = new Int16Array(256).fill(-1);
    for (let i = 0; i < 64; i++) map[B64_ALPHABET.charCodeAt(i)] = i;
    return map;
  })();

  function base64Decode(input) {
    const text = input.replace(/\s+/g, '');
    if (!text.length || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return null;
    const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
    const out = new Uint8Array((text.length / 4) * 3 - pad);
    let p = 0;
    for (let i = 0; i < text.length; i += 4) {
      const c0 = B64_MAP[text.charCodeAt(i)];
      const c1 = B64_MAP[text.charCodeAt(i + 1)];
      const c2 = text.charCodeAt(i + 2) === 61 ? 0 : B64_MAP[text.charCodeAt(i + 2)];
      const c3 = text.charCodeAt(i + 3) === 61 ? 0 : B64_MAP[text.charCodeAt(i + 3)];
      if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null;
      const v = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
      if (p < out.length) out[p++] = v >>> 16;
      if (p < out.length) out[p++] = (v >>> 8) & 255;
      if (p < out.length) out[p++] = v & 255;
    }
    return out;
  }

  function base64Encode(bytes) {
    const parts = [];
    let chunk = [];
    const n = bytes.length;
    for (let i = 0; i < n; i += 3) {
      const a = bytes[i];
      const b = i + 1 < n ? bytes[i + 1] : 0;
      const c = i + 2 < n ? bytes[i + 2] : 0;
      chunk.push(
        B64_ALPHABET.charAt(a >>> 2),
        B64_ALPHABET.charAt(((a & 3) << 4) | (b >>> 4)),
        i + 1 < n ? B64_ALPHABET.charAt(((c & 0) | ((b & 15) << 2) | (c >>> 6))) : '=',
        i + 2 < n ? B64_ALPHABET.charAt(c & 63) : '=',
      );
      if (chunk.length >= 8192) {
        parts.push(chunk.join(''));
        chunk = [];
      }
    }
    parts.push(chunk.join(''));
    return parts.join('');
  }

  function utf8Decode(bytes) {
    const parts = [];
    let chunk = [];
    let i = 0;
    const n = bytes.length;
    while (i < n) {
      const c = bytes[i++];
      let codePoint;
      if (c < 0x80) codePoint = c;
      else if (c < 0xe0) codePoint = ((c & 31) << 6) | (bytes[i++] & 63);
      else if (c < 0xf0) codePoint = ((c & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      else codePoint = ((c & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
      if (codePoint > 0xffff) {
        const offset = codePoint - 0x10000;
        chunk.push(0xd800 + (offset >> 10), 0xdc00 + (offset & 1023));
      } else {
        chunk.push(codePoint);
      }
      if (chunk.length >= 4096) {
        parts.push(String.fromCharCode(...chunk));
        chunk = [];
      }
    }
    parts.push(String.fromCharCode(...chunk));
    return parts.join('');
  }

  function utf8Encode(text) {
    const n = text.length;
    const out = new Uint8Array(n * 3);
    let p = 0;
    for (let i = 0; i < n; i++) {
      let c = text.charCodeAt(i);
      if (c >= 0xd800 && c < 0xdc00 && i + 1 < n) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next < 0xe000) {
          c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
          i++;
        }
      }
      if (c < 0x80) {
        out[p++] = c;
      } else if (c < 0x800) {
        out[p++] = 0xc0 | (c >> 6);
        out[p++] = 0x80 | (c & 63);
      } else if (c < 0x10000) {
        out[p++] = 0xe0 | (c >> 12);
        out[p++] = 0x80 | ((c >> 6) & 63);
        out[p++] = 0x80 | (c & 63);
      } else {
        out[p++] = 0xf0 | (c >> 18);
        out[p++] = 0x80 | ((c >> 12) & 63);
        out[p++] = 0x80 | ((c >> 6) & 63);
        out[p++] = 0x80 | (c & 63);
      }
    }
    return out.subarray(0, p);
  }

  const MD5_K = (() => {
    const table = new Int32Array(64);
    for (let i = 0; i < 64; i++) {
      table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    }
    return table;
  })();
  const MD5_SHIFT = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

  function md5(text) {
    const bytes = utf8Encode(text);
    const n = bytes.length;
    const words = ((n + 8) >>> 6) + 1;
    const X = new Int32Array(words * 16);
    for (let i = 0; i < n; i++) X[i >> 2] |= bytes[i] << ((i % 4) * 8);
    X[n >> 2] |= 0x80 << ((n % 4) * 8);
    const bitLength = n * 8;
    X[words * 16 - 2] = bitLength | 0;
    X[words * 16 - 1] = Math.floor(bitLength / 4294967296) | 0;

    let A = 0x67452301;
    let B = 0xefcdab89 | 0;
    let C = 0x98badcfe | 0;
    let D = 0x10325476;
    for (let offset = 0; offset < X.length; offset += 16) {
      let a = A;
      let b = B;
      let c = C;
      let d = D;
      for (let i = 0; i < 64; i++) {
        const round = i >> 4;
        let f;
        let g;
        if (round === 0) {
          f = (b & c) | (~b & d);
          g = i;
        } else if (round === 1) {
          f = (d & b) | (~d & c);
          g = (5 * i + 1) % 16;
        } else if (round === 2) {
          f = b ^ c ^ d;
          g = (3 * i + 5) % 16;
        } else {
          f = c ^ (b | ~d);
          g = (7 * i) % 16;
        }
        const shift = MD5_SHIFT[round * 4 + (i % 4)];
        const sum = (a + f + MD5_K[i] + X[offset + g]) | 0;
        a = d;
        d = c;
        c = b;
        b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
      }
      A = (A + a) | 0;
      B = (B + b) | 0;
      C = (C + c) | 0;
      D = (D + d) | 0;
    }
    let hex = '';
    for (const word of [A, B, C, D]) {
      for (let j = 0; j < 4; j++) {
        const byte = (word >>> (j * 8)) & 255;
        hex += (byte < 16 ? '0' : '') + byte.toString(16);
      }
    }
    return hex;
  }

  function findHeaderKey(headers, lowerName) {
    if (!isPlainObject(headers)) return null;
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === lowerName) return key;
    }
    return null;
  }

  function clearStrings(target, keys) {
    let changed = false;
    for (const key of keys) {
      if (hasOwn(target, key) && target[key] !== '' && target[key] !== null && target[key] !== undefined) {
        target[key] = '';
        changed = true;
      }
    }
    return changed;
  }

  function zeroFlag(target, key) {
    if (!hasOwn(target, key)) return false;
    const current = target[key];
    if (current === 0 || current === '0') return false;
    target[key] = typeof current === 'number' ? 0 : '0';
    return true;
  }

  function clearBadge(tab) {
    let changed = false;
    for (const key of ['bubble', 'bubbleShow']) {
      if (tab[key] !== '0') {
        tab[key] = '0';
        changed = true;
      }
    }
    for (const key of ['bubbleText1', 'bubbleText2', 'bubbleText3', 'bubbleText4', 'bubbleText5']) {
      if (tab[key] !== '') {
        tab[key] = '';
        changed = true;
      }
    }
    return changed;
  }

  function isCoreTab(tab) {
    if (CORE_TAB_IDS.has(String(tab.navigationId))) return true;
    return CORE_TAB_NAMES.has(String(tab.navigationTitle || tab.navigationName || ''));
  }

  function cleanTabs(list, { requireCore = false } = {}) {
    if (!Array.isArray(list)) return false;
    if (requireCore && !list.some(tab => isPlainObject(tab) && isCoreTab(tab))) return false;
    const kept = [];
    let changed = false;
    for (const tab of list) {
      if (!isPlainObject(tab)) {
        kept.push(tab);
        continue;
      }
      const iconType = String(tab.iconType);
      // Community-proven three-tab layout: keep the core Home / Communication / Me tabs
      // (plus the non-tab iconType 3 AI artwork) and drop only H5 promo tabs and slots 6/7.
      if (!isCoreTab(tab)) {
        if (iconType === '6' || iconType === '7') {
          changed = true;
          continue;
        }
        if ((iconType === '2' || iconType === '4') && String(tab.navigationType) === '1') {
          changed = true;
          continue;
        }
      }
      if (clearBadge(tab)) changed = true;
      kept.push(tab);
    }
    if (kept.length !== list.length) changed = true;
    list.splice(0, list.length, ...kept);
    return changed;
  }

  function wipeContainer(value) {
    if (Array.isArray(value)) {
      if (!value.length) return false;
      value.length = 0;
      return true;
    }
    if (!isPlainObject(value)) return false;
    const keys = Object.keys(value);
    if (!keys.length) return false;
    for (const key of keys) delete value[key];
    return true;
  }

  function clearCorners(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 12) return false;
    let changed = false;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (clearCorners(item, depth + 1)) changed = true;
      }
      return changed;
    }
    if (node.cornerIsShow === '1') {
      node.cornerIsShow = '2';
      if ('cornerMarkType' in node) node.cornerMarkType = '0';
      if ('cornerMarkShow' in node) node.cornerMarkShow = '0';
      if ('cornerMarkShowType' in node) node.cornerMarkShowType = '';
      if ('cornerMark' in node) node.cornerMark = '';
      if ('isCorner' in node) node.isCorner = '0';
      changed = true;
    }
    if (node.vCornerMarkShow === '1' || (typeof node.vCornerMark === 'string' && node.vCornerMark !== '')) {
      node.vCornerMarkShow = '0';
      node.vCornerMark = '';
      changed = true;
    }
    for (const key of Object.keys(node)) {
      if (typeof node[key] === 'object' && clearCorners(node[key], depth + 1)) changed = true;
    }
    return changed;
  }

  const RULES = {
    // Non-reinstall splash cleanup: return a valid signed response with empty splash assets
    // so the client overwrites any cached startup advertisement in local storage while keeping ssv.
    'DN/init/startInit'(b) {
      if (!isPlainObject(b)) return false;
      let changed = clearStrings(b, [
        'startImgurl',
        'actionUrl',
        'marketId',
        'videoUrl',
        'videoMarketId',
        'videoActionUrl',
        'jumpText',
        'markTittle',
      ]);
      if (hasOwn(b, 'sdkAdWaitTime') && (b.sdkAdWaitTime === '' || Number(b.sdkAdWaitTime) !== 0)) {
        b.sdkAdWaitTime = typeof b.sdkAdWaitTime === 'string' ? '0' : 0;
        changed = true;
      }
      for (const listKey of ['adverList', 'startAdverList', 'splashList']) {
        if (Array.isArray(b[listKey]) && b[listKey].length) {
          b[listKey] = [];
          changed = true;
        }
      }
      if (Array.isArray(b.startImgInfo) && b.startImgInfo.length) {
        b.startImgInfo = [];
        changed = true;
      } else if (isPlainObject(b.startImgInfo)) {
        const info = b.startImgInfo;
        if (clearStrings(info, [
          'startImgurl',
          'actionUrl',
          'marketId',
          'videoUrl',
          'videoActionUrl',
          'videoJumpText',
          'videoMarketId',
          'markTittle',
          'jumpText',
          'fullScreenJumpText',
        ])) changed = true;
        if (zeroFlag(info, 'isOrFrequency')) changed = true;
        if (zeroFlag(info, 'showSeconds')) changed = true;
        if (isPlainObject(info.elementMap)) {
          if (clearStrings(info.elementMap, [
            'mobileImage',
            'ipadImage',
            'vLinkUrl',
            'imgId',
            'activityName',
            'vSubject',
            'activityJumpText',
          ])) changed = true;
          if (zeroFlag(info.elementMap, 'showType')) changed = true;
        }
      }
      return changed;
    },
    'DN/init/getNavigation'(b) {
      if (!isPlainObject(b) || !isPlainObject(b.bnavigationService) || !Array.isArray(b.bnavigationService.navigationList)) {
        return false;
      }
      let changed = cleanTabs(b.bnavigationService.navigationList, { requireCore: true });
      if (isPlainObject(b.labelList) && Array.isArray(b.labelList.topTabList) && b.labelList.topTabList.length > 1) {
        b.labelList.topTabList = b.labelList.topTabList.slice(0, 1);
        changed = true;
      }
      return changed;
    },
    'DN/bottomNavigationService/getNavigationInfo'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.configProvinceList)) return false;
      let changed = false;
      for (const item of b.configProvinceList) {
        if (isPlainObject(item) && cleanTabs(item.navigationList)) changed = true;
      }
      return changed;
    },
    'DN/homePage/getTopAreaList'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.areaList)) return false;
      const keep = b.areaList.filter(area =>
        isPlainObject(area) && Array.isArray(area.moduleList) &&
        area.moduleList.some(mod => isPlainObject(mod) && (mod.moduleId === 'XBMB01' || mod.moduleId === 'XBZB01')));
      if (!keep.length) return false;
      const lastAreaId = keep[keep.length - 1].areaId;
      let changed = keep.length !== b.areaList.length || b.lastPage !== true || b.lastAreaId !== lastAreaId;
      b.areaList = keep;
      b.lastPage = true;
      b.lastAreaId = lastAreaId;
      for (const area of keep) {
        for (const mod of area.moduleList) {
          if (isPlainObject(mod) && mod.moduleId === 'XBZB01' && clearCorners(mod, 0)) changed = true;
        }
      }
      return changed;
    },
    'DN/homepagePopup/getSortInfo'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.popupSort) || !b.popupSort.length) return false;
      b.popupSort = [];
      return true;
    },
    'DN/homePage/getPopupInfo'(b) {
      return wipeContainer(b);
    },
    'DN/multipleInterfaces/aggregationData'(b) {
      if (!isPlainObject(b)) return false;
      let changed = false;
      for (const key of ['popUpList', 'drawerOpens']) {
        if (Array.isArray(b[key]) && b[key].length) {
          b[key] = [];
          changed = true;
        }
      }
      for (const key of [
        'systematicNotification',
        'englishPop',
        'esimPopup',
        'premiumPopup',
        'notSufficientFundsAdver',
        'uighurDrop',
        'topPullSecond',
        'lingxiEpiphany',
        'cardPopup',
        'cardReminderPopup',
        'iopBridalGiftPopup',
        'iopBirthdayPopup',
        'userLocationPop',
        'clipboardPop',
      ]) {
        if (wipeContainer(b[key])) changed = true;
      }
      if (isPlainObject(b.suspensionAdver)) {
        for (const key of ['pageList', 'suspensionList', 'liveSuspensionList', 'lingXiPageList', 'floatingWindow']) {
          if (wipeContainer(b.suspensionAdver[key])) changed = true;
        }
      }
      if (isPlainObject(b.cardAdvers) && Array.isArray(b.cardAdvers.dataList) && b.cardAdvers.dataList.length) {
        b.cardAdvers.dataList = [];
        changed = true;
      }
      return changed;
    },
    'DN/myPageNew/getMyPageNew'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.areaList)) return false;
      const isService = area => isPlainObject(area) && /我的服务/.test(String(area.areaName));
      if (!b.areaList.some(isService)) return false;
      let changed = false;
      const keptAreas = b.areaList.filter(area => isService(area) || (isPlainObject(area) && String(area.areaName) === '标题栏服务入口'));
      if (keptAreas.length !== b.areaList.length) {
        b.areaList = keptAreas;
        changed = true;
      }
      if (Array.isArray(b.cubeList)) {
        const keptCubes = b.cubeList.filter(isService);
        if (keptCubes.length !== b.cubeList.length) {
          b.cubeList = keptCubes;
          changed = true;
        }
      }
      for (const area of b.areaList) {
        if (isService(area) && clearCorners(area, 0)) changed = true;
      }
      if (Array.isArray(b.cubeList)) {
        for (const cube of b.cubeList) {
          if (clearCorners(cube, 0)) changed = true;
        }
      }
      return changed;
    },
    'SHS/codeTable/getHomeCodeTableList'(b) {
      if (!Array.isArray(b)) return false;
      let changed = false;
      for (const item of b) {
        if (isPlainObject(item) && item.labe) {
          item.labe = null;
          item.labelState = '1';
          changed = true;
        }
      }
      return changed;
    },
    'SHS/codeTable/getPointConfiqUration'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.myPageDatas)) return false;
      let changed = false;
      for (const group of b.myPageDatas) {
        if (!Array.isArray(group)) continue;
        for (const item of group) {
          if (isPlainObject(item) && (item.showCornerMark || item.cornerMark)) {
            item.showCornerMark = null;
            item.cornerMark = null;
            item.cornerMarkType = null;
            changed = true;
          }
        }
      }
      return changed;
    },
    'DH/toast/august/getToast'(b) {
      if (!isPlainObject(b)) return false;
      const hasActivity = Array.isArray(b.activity) && b.activity.length > 0;
      const hasService = Array.isArray(b.service) && b.service.length > 0;
      if (!hasActivity && !hasService) return false;
      if (Array.isArray(b.activity)) b.activity = [];
      if (Array.isArray(b.service)) b.service = [];
      return true;
    },
    'DH/message_query/index/getLatestPushMsg'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.msgList) || !b.msgList.length) return false;
      b.msgList = [];
      return true;
    },
    'DH/msg/ph/unReadTotal'(b) {
      if (!isPlainObject(b) || (!b.msgunread && !b.actunread)) return false;
      b.msgunread = 0;
      b.actunread = 0;
      return true;
    },
    'DN/searchWord/getSearchWordInfo'(b) {
      if (!isPlainObject(b) || !Array.isArray(b.searchWordList) || !b.searchWordList.length) return false;
      b.searchWordList = [];
      return true;
    },
  };

  function isStatus200(status) {
    if (status === undefined || status === null) return true;
    if (typeof status === 'number') return status === 200;
    if (typeof status === 'string') {
      return status.trim() === '200' || /^HTTP\/\d(?:\.\d)?\s+200(?:\s|$)/i.test(status.trim());
    }
    return false;
  }

  // Framing headers (Content-Length / Content-Encoding / Transfer-Encoding) are recalculated
  // by Surge, Quantumult X, and Loon; never write UTF-16 character counts as byte lengths.
  function buildOutput(outBody, responseHeaders, requestHeaders) {
    const tokenKey = findHeaderKey(responseHeaders, 'r-token');
    if (!tokenKey) return { body: outBody };
    const nonceKey = findHeaderKey(requestHeaders, 'x-nonce');
    const nonce = nonceKey ? requestHeaders[nonceKey] : undefined;
    if (nonce === undefined || nonce === null || String(nonce) === '') return null;
    const headers = {};
    for (const [name, value] of Object.entries(responseHeaders)) {
      if (!FRAMING_HEADERS.test(name)) headers[name] = value;
    }
    headers[tokenKey] = md5(`${String(nonce)}+${outBody}`);
    return { body: outBody, headers };
  }

  function transformResponse({ url, method, requestHeaders, status, responseHeaders, body }) {
    if (typeof url !== 'string' || (typeof method === 'string' && method.toUpperCase() === 'HEAD')) return null;
    if (!isStatus200(status) || typeof body !== 'string' || !body.trim()) return null;

    const match = TARGET_URL.exec(url);
    const api = match?.[1];
    const rule = api && hasOwn(RULES, api) ? RULES[api] : null;
    const emptyWaterfall = api === 'DN/mypage/getMyPageWaterFall';
    if (!rule && !emptyWaterfall) return null;

    const rh = isPlainObject(responseHeaders) ? responseHeaders : {};
    const qh = isPlainObject(requestHeaders) ? requestHeaders : {};
    if (findHeaderKey(rh, 'xd')) return null;

    const penKey = findHeaderKey(rh, 'x-pen');
    if (!penKey) {
      if (!rule || !PLAINTEXT_APIS.has(api) || !/^\s*[\{\[]/.test(body)) return null;
      const parsed = JSON.parse(body);
      if (!parsed || typeof parsed !== 'object') return null;
      const wrapped = isPlainObject(parsed) && hasOwn(parsed, 'rspBody');
      if (wrapped && hasOwn(parsed, 'retCode') && parsed.retCode !== '000000') return null;
      const target = wrapped ? parsed.rspBody : parsed;
      if (!rule(target)) return null;
      return buildOutput(JSON.stringify(parsed), rh, qh);
    }

    const cipherSchedule = AES.schedule(String(rh[penKey]).trim());
    if (!cipherSchedule) return null;
    const ciphertext = base64Decode(body);
    if (!ciphertext) return null;
    const plaintext = AES.decrypt(ciphertext, cipherSchedule);
    if (!plaintext) return null;

    const envelope = JSON.parse(utf8Decode(plaintext));
    if (!isPlainObject(envelope) || envelope.retCode !== '000000' ||
        envelope.rspBody === undefined || envelope.rspBody === null) {
      return null;
    }
    if (emptyWaterfall) {
      if (Array.isArray(envelope.rspBody) && !envelope.rspBody.length) return null;
      envelope.rspBody = [];
    } else if (!rule(envelope.rspBody)) {
      return null;
    }

    const reencrypted = base64Encode(AES.encrypt(utf8Encode(JSON.stringify(envelope)), cipherSchedule));
    return buildOutput(reencrypted, rh, qh);
  }

  let finished = false;
  const finish = (result = {}) => {
    if (finished) return;
    finished = true;
    $done(result);
  };

  try {
    if (typeof $request !== 'object' || !$request || typeof $response !== 'object' || !$response) {
      return finish();
    }
    const output = transformResponse({
      url: $request.url,
      method: $request.method,
      requestHeaders: $request.headers,
      status: $response.statusCode ?? $response.status,
      responseHeaders: $response.headers,
      body: $response.body,
    });
    finish(output || {});
  } catch (_) {
    finish();
  }
})();
