// printf de bash/coreutils y strftime (para date y %(...)T).

export function echoEscapes(s: string): { out: string; stop: boolean } {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = s[++i];
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case 'a': out += '\x07'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case 'v': out += '\v'; break;
      case 'e': case 'E': out += '\x1b'; break;
      case '\\': out += '\\'; break;
      case 'c': return { out, stop: true };
      case '0': {
        const m = /^[0-7]{0,3}/.exec(s.slice(i + 1))!;
        out += String.fromCharCode(parseInt(m[0] || '0', 8));
        i += m[0].length;
        break;
      }
      case 'x': {
        const m = /^[0-9a-fA-F]{1,2}/.exec(s.slice(i + 1));
        if (m) {
          out += String.fromCharCode(parseInt(m[0], 16));
          i += m[0].length;
        } else out += '\\x';
        break;
      }
      case 'u': case 'U': {
        const m = new RegExp(`^[0-9a-fA-F]{1,${n === 'u' ? 4 : 8}}`).exec(s.slice(i + 1));
        if (m) {
          out += String.fromCodePoint(parseInt(m[0], 16));
          i += m[0].length;
        } else out += '\\' + n;
        break;
      }
      case undefined: out += '\\'; break;
      default: out += '\\' + n;
    }
  }
  return { out, stop: false };
}

function printfEscapes(s: string): { out: string; stop: boolean } {
  // como echo -e pero \NNN octal sin 0 inicial también vale
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && /[0-7]/.test(s[i + 1] ?? '')) {
      const m = /^[0-7]{1,3}/.exec(s.slice(i + 1))!;
      out += String.fromCharCode(parseInt(m[0], 8));
      i += m[0].length;
      continue;
    }
    if (c === '\\') {
      const r = echoEscapes(s.slice(i, i + 2 + (s[i + 1] === 'x' ? 2 : s[i + 1] === 'u' ? 4 : 0)));
      // procesa un escape a la vez
      const n = s[i + 1];
      if (n === 'x' || n === 'u' || n === 'U') {
        const len = n === 'x' ? 2 : n === 'u' ? 4 : 8;
        const m = new RegExp(`^[0-9a-fA-F]{1,${len}}`).exec(s.slice(i + 2));
        if (m) {
          out += n === 'x' ? String.fromCharCode(parseInt(m[0], 16)) : String.fromCodePoint(parseInt(m[0], 16));
          i += 1 + m[0].length;
          continue;
        }
      }
      const one = echoEscapes(s.slice(i, i + 2));
      if (one.stop) return { out, stop: true };
      out += one.out;
      i += 1;
      void r;
      continue;
    }
    out += c;
  }
  return { out, stop: false };
}

function parseNum(a: string, errs: string[]): number {
  const t = a.trim();
  if (t === '') return 0;
  if (/^['"]/.test(t)) return t.length > 1 ? t.codePointAt(1)! : 0;
  if (/^[-+]?0[xX][0-9a-fA-F]+$/.test(t)) return parseInt(t, 16);
  if (/^[-+]?0[0-7]+$/.test(t)) return parseInt(t, 8);
  if (/^[-+]?[0-9]+$/.test(t)) return Number(t);
  const m = /^[-+]?[0-9]+/.exec(t);
  errs.push(`${a}: invalid number`);
  return m ? Number(m[0]) : 0;
}

function parseFloatArg(a: string, errs: string[]): number {
  const t = a.trim();
  if (t === '') return 0;
  if (/^['"]/.test(t)) return t.length > 1 ? t.codePointAt(1)! : 0;
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return Number(t);
  if (/^[-+]?0[xX][0-9a-fA-F]+$/.test(t)) return parseInt(t, 16);
  const m = /^[-+]?(\d+\.?\d*|\.\d+)/.exec(t);
  errs.push(`${a}: invalid number`);
  return m ? Number(m[0]) : 0;
}

function padStr(s: string, width: number, left: boolean, zero: boolean): string {
  if (s.length >= width) return s;
  if (left) return s + ' '.repeat(width - s.length);
  if (zero) {
    const neg = /^[-+ ]/.test(s) ? s[0] : '';
    const body = neg ? s.slice(1) : s;
    return neg + '0'.repeat(width - s.length) + body;
  }
  return ' '.repeat(width - s.length) + s;
}

export function shellQuote(s: string): string {
  if (s === '') return "''";
  if (/^[A-Za-z0-9_\/.,:+@%=-]+$/.test(s)) return s;
  if (/[\x00-\x1f\x7f]/.test(s)) {
    return "$'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\x1b/g, '\\E') + "'";
  }
  return s.replace(/[^A-Za-z0-9_\/.,:+@%=-]/g, '\\$&');
}

export function formatPrintf(fmt: string, args: string[], strftimeFn?: (f: string, t: number) => string): { out: string; errs: string[] } {
  const errs: string[] = [];
  let out = '';
  let ai = 0;
  let first = true;
  while (first || ai < args.length) {
    first = false;
    let consumed = false;
    for (let i = 0; i < fmt.length; i++) {
      const c = fmt[i];
      if (c === '\\') {
        const r = printfEscapes(fmt.slice(i));
        // procesar solo un escape
        let j = i + 1;
        if (/[0-7]/.test(fmt[j] ?? '')) {
          const m = /^[0-7]{1,3}/.exec(fmt.slice(j))!;
          j += m[0].length;
        } else if (fmt[j] === 'x') {
          const m = /^[0-9a-fA-F]{0,2}/.exec(fmt.slice(j + 1))!;
          j += 1 + m[0].length;
        } else if (fmt[j] === 'u' || fmt[j] === 'U') {
          const m = new RegExp(`^[0-9a-fA-F]{0,${fmt[j] === 'u' ? 4 : 8}}`).exec(fmt.slice(j + 1))!;
          j += 1 + m[0].length;
        } else j += 1;
        const one = printfEscapes(fmt.slice(i, j));
        if (one.stop) return { out, errs };
        out += one.out;
        i = j - 1;
        void r;
        continue;
      }
      if (c !== '%') {
        out += c;
        continue;
      }
      if (fmt[i + 1] === '%') {
        out += '%';
        i++;
        continue;
      }
      const m = /^%([-+ #0]*)(\*|\d+)?(?:\.(\*|\d*))?(?:\(([^)]*)\))?([diouxXeEfFgGcsbqT])/.exec(fmt.slice(i));
      if (!m) {
        const bad = fmt.slice(i, i + 2);
        errs.push(`\`${bad.slice(1) || '%'}': invalid format character`);
        return { out, errs };
      }
      i += m[0].length - 1;
      const flags = m[1];
      let width = 0;
      if (m[2] === '*') {
        width = parseNum(args[ai++] ?? '0', errs);
        consumed = true;
      } else if (m[2]) width = Number(m[2]);
      let prec: number | undefined;
      if (m[3] !== undefined) {
        if (m[3] === '*') {
          prec = parseNum(args[ai++] ?? '0', errs);
          consumed = true;
        } else prec = Number(m[3] || '0');
      }
      const conv = m[5];
      const left = flags.includes('-') || width < 0;
      if (width < 0) width = -width;
      const zero = flags.includes('0') && !left;
      const arg = args[ai];
      if (ai < args.length) consumed = true;
      ai++;
      let s = '';
      switch (conv) {
        case 's': {
          s = arg ?? '';
          if (prec !== undefined) s = s.slice(0, prec);
          out += padStr(s, width, left, false);
          break;
        }
        case 'b': {
          const r = echoEscapes(arg ?? '');
          s = r.out;
          if (prec !== undefined) s = s.slice(0, prec);
          out += padStr(s, width, left, false);
          if (r.stop) return { out, errs };
          break;
        }
        case 'q': {
          out += padStr(shellQuote(arg ?? ''), width, left, false);
          break;
        }
        case 'c': {
          out += padStr((arg ?? '').charAt(0), width, left, false);
          break;
        }
        case 'd': case 'i': {
          const n = Math.trunc(parseNum(arg ?? '0', errs));
          let body = String(Math.abs(n));
          if (prec !== undefined) body = body.padStart(prec, '0');
          let sign = n < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
          out += padStr(sign + body, width, left, zero && prec === undefined);
          break;
        }
        case 'o': case 'u': case 'x': case 'X': {
          let n = Math.trunc(parseNum(arg ?? '0', errs));
          if (n < 0) n = Number(BigInt.asUintN(64, BigInt(n)));
          let body = conv === 'o' ? n.toString(8) : conv === 'u' ? String(n) : n.toString(16);
          if (conv === 'X') body = body.toUpperCase();
          if (prec !== undefined) body = body.padStart(prec, '0');
          if (flags.includes('#') && n !== 0) body = (conv === 'o' ? '0' : conv === 'x' ? '0x' : conv === 'X' ? '0X' : '') + body;
          out += padStr(body, width, left, zero && prec === undefined);
          break;
        }
        case 'f': case 'F': case 'e': case 'E': case 'g': case 'G': {
          const n = parseFloatArg(arg ?? '0', errs);
          const p = prec ?? 6;
          let body: string;
          if (conv === 'f' || conv === 'F') body = fixedEven(Math.abs(n), p);
          else if (conv === 'e' || conv === 'E') body = expo(Math.abs(n), p);
          else body = gfmt(Math.abs(n), p === 0 ? 1 : p, flags.includes('#'));
          if (conv === 'E' || conv === 'G') body = body.toUpperCase();
          const sign = n < 0 || Object.is(n, -0) ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
          out += padStr(sign + body, width, left, zero);
          break;
        }
        case 'T': {
          const t = arg === undefined || arg === '' || arg === '-1' ? Date.now() : arg === '-2' ? Date.now() : Number(arg) * 1000;
          const f = m[4] ?? '';
          s = strftimeFn ? strftimeFn(f, t) : String(t);
          out += padStr(s, width, left, false);
          break;
        }
      }
    }
    if (!consumed) break;
  }
  return { out, errs };
}

function expo(n: number, p: number): string {
  const s = n.toExponential(p);
  return s.replace(/e([+-])(\d)$/, 'e$10$2');
}

function gfmt(n: number, p: number, alt: boolean): string {
  if (n === 0) return '0';
  const exp = Math.floor(Math.log10(n));
  let s: string;
  if (exp < -4 || exp >= p) {
    s = expo(n, p - 1);
    if (!alt) s = s.replace(/\.?0+e/, 'e');
  } else {
    s = fixedEven(n, Math.max(0, p - 1 - exp));
    if (!alt && s.includes('.')) s = s.replace(/\.?0+$/, '');
  }
  return s;
}

// ---------------------------------------------------------------- strftime
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function p2(n: number, w = 2, c = '0') {
  return String(n).padStart(w, c);
}

export function strftime(fmt: string, t: number, utc = false): string {
  const d = new Date(t);
  const Y = utc ? d.getUTCFullYear() : d.getFullYear();
  const mo = utc ? d.getUTCMonth() : d.getMonth();
  const D = utc ? d.getUTCDate() : d.getDate();
  const H = utc ? d.getUTCHours() : d.getHours();
  const Mi = utc ? d.getUTCMinutes() : d.getMinutes();
  const S = utc ? d.getUTCSeconds() : d.getSeconds();
  const wd = utc ? d.getUTCDay() : d.getDay();
  const start = utc ? Date.UTC(Y, 0, 1) : new Date(Y, 0, 1).getTime();
  const yday = Math.floor((t - start) / 86400000) + 1;
  const tzMin = utc ? 0 : -d.getTimezoneOffset();
  const tz = (tzMin >= 0 ? '+' : '-') + p2(Math.floor(Math.abs(tzMin) / 60)) + p2(Math.abs(tzMin) % 60);
  let out = '';
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c !== '%') {
      out += c;
      continue;
    }
    let f = fmt[++i];
    let noPad = false;
    if (f === '-') {
      noPad = true;
      f = fmt[++i];
    }
    const P = (n: number, w = 2) => (noPad ? String(n) : p2(n, w));
    switch (f) {
      case 'Y': out += Y; break;
      case 'y': out += P(Y % 100); break;
      case 'C': out += P(Math.floor(Y / 100)); break;
      case 'm': out += P(mo + 1); break;
      case 'd': out += P(D); break;
      case 'e': out += noPad ? String(D) : p2(D, 2, ' '); break;
      case 'H': out += P(H); break;
      case 'I': out += P(H % 12 || 12); break;
      case 'M': out += P(Mi); break;
      case 'S': out += P(S); break;
      case 'p': out += H < 12 ? 'AM' : 'PM'; break;
      case 'P': out += H < 12 ? 'am' : 'pm'; break;
      case 'F': out += `${Y}-${p2(mo + 1)}-${p2(D)}`; break;
      case 'T': out += `${p2(H)}:${p2(Mi)}:${p2(S)}`; break;
      case 'R': out += `${p2(H)}:${p2(Mi)}`; break;
      case 'D': out += `${p2(mo + 1)}/${p2(D)}/${p2(Y % 100)}`; break;
      case 'a': out += DAYS[wd].slice(0, 3); break;
      case 'A': out += DAYS[wd]; break;
      case 'b': case 'h': out += MONTHS[mo].slice(0, 3); break;
      case 'B': out += MONTHS[mo]; break;
      case 'j': out += P(yday, 3); break;
      case 'u': out += wd === 0 ? 7 : wd; break;
      case 'w': out += wd; break;
      case 's': out += Math.floor(t / 1000); break;
      case 'N': out += p2((t % 1000) * 1000000, 9); break;
      case 'z': out += tz; break;
      case 'Z': out += utc ? 'UTC' : 'CST'; break;
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'c': out += `${DAYS[wd].slice(0, 3)} ${MONTHS[mo].slice(0, 3)} ${p2(D, 2, ' ')} ${p2(H)}:${p2(Mi)}:${p2(S)} ${Y}`; break;
      case 'x': out += `${p2(mo + 1)}/${p2(D)}/${p2(Y % 100)}`; break;
      case 'X': out += `${p2(H)}:${p2(Mi)}:${p2(S)}`; break;
      case '%': out += '%'; break;
      case undefined: out += '%'; break;
      default: out += '%' + f;
    }
  }
  return out;
}

/** toFixed con redondeo "mitad al par" sobre el valor binario exacto (como glibc). */
export function fixedEven(x: number, p: number): string {
  if (!isFinite(x) || p > 60 || Math.abs(x) >= 1e21) return x.toFixed(Math.min(p, 100));
  const exact = Math.abs(x).toFixed(Math.min(100, p + 60));
  const dot = exact.indexOf('.');
  const rest = exact.slice(dot + 1 + p);
  if (/^50*$/.test(rest)) {
    // empate exacto: redondear al par
    const trunc = exact.slice(0, p ? dot + 1 + p : dot);
    const lastDigit = Number(trunc.replace('.', '').slice(-1));
    if (lastDigit % 2 === 0) return (x < 0 ? '-' : '') + trunc;
  }
  return x.toFixed(p);
}
