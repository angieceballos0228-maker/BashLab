// Comandos de texto: cat, head, tail, wc, grep, cut, sort, uniq, tr, tee, rev, nl, paste, seq, column, yes.
import type { CommandImpl, CmdCtx } from './types';
import { parseArgs, readInput, lines, q, yieldUI } from './util';
import { posixRegex } from '../shell/pattern';
import { FsError, cmpC, joinPath, type VNode } from '../vfs/vfs';
import { SigPipe } from '../shell/streams';

async function inputs(c: CmdCtx, files: string[], fmt?: (f: string, m: string) => string): Promise<{ name: string; text: string | null }[]> {
  if (!files.length) return [{ name: '-', text: await c.stdin.readAll() }];
  const out: { name: string; text: string | null }[] = [];
  for (const f of files) out.push({ name: f, text: await readInput(c, f, fmt) });
  return out;
}

export const cat: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'nAEbsvT', long: { number: 'n', 'show-all': 'A' } });
  if (typeof p === 'number') return p;
  const files = p.operands.length ? p.operands : ['-'];
  let st = 0;
  let n = 1;
  for (const f of files) {
    if (f === '-' && !p.has('n') && !p.has('A') && !p.has('E') && !p.has('b')) {
      // flujo: copia por trozos (sirve con pipes y terminal)
      for (;;) {
        const ch = await c.stdin.readChunk();
        if (ch === null) break;
        await c.stdout.write(ch);
        await yieldUI(c);
      }
      continue;
    }
    let text = f === '-' ? await c.stdin.readAll() : await readInput(c, f);
    if (text === null) {
      st = 1;
      continue;
    }
    if (p.has('A') || p.has('E') || p.has('T')) {
      text = text.replace(/[^\n]*\n?/g, (line) => {
        if (!line) return line;
        const nl = line.endsWith('\n');
        let body = nl ? line.slice(0, -1) : line;
        if (p.has('A') || p.has('T')) body = body.replace(/\t/g, '^I');
        if (p.has('A')) body = body.replace(/\r/g, '^M').replace(/[\x00-\x08\x0b-\x1f]/g, (ch) => '^' + String.fromCharCode(ch.charCodeAt(0) + 64));
        return body + (nl && (p.has('A') || p.has('E')) ? '$\n' : nl ? '\n' : '');
      });
    }
    if (p.has('n') || p.has('b')) {
      const ls = text.split('\n');
      const last = ls.pop();
      let out = '';
      for (const l of ls) {
        if (p.has('b') && l === '') out += '\n';
        else out += `${String(n++).padStart(6)}\t${l}\n`;
      }
      if (last) out += `${String(n++).padStart(6)}\t${last}`;
      text = out;
    }
    await c.stdout.write(text);
  }
  return st;
};

export const head: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'qv', args: 'nc', numeric: 'n', long: { lines: 'n', bytes: 'c' } });
  if (typeof p === 'number') return p;
  const nS = p.get('n') ?? '10';
  if (!/^-?\d+$/.test(nS)) {
    await c.err(`invalid number of lines: ${q(nS)}`);
    return 1;
  }
  const n = Number(nS);
  const cS = p.get('c');
  let st = 0;
  const files = p.operands;
  const ins = await inputs(c, files, (f, m) => `cannot open ${q(f)} for reading: ${m}`);
  for (let i = 0; i < ins.length; i++) {
    const { name, text } = ins[i];
    if (text === null) {
      st = 1;
      continue;
    }
    if (files.length > 1) await c.stdout.write(`${i ? '\n' : ''}==> ${name === '-' ? 'standard input' : name} <==\n`);
    if (cS !== undefined) {
      await c.stdout.write(text.slice(0, Number(cS)));
      continue;
    }
    const parts = text.split('\n');
    const hasNl = text.endsWith('\n');
    if (hasNl) parts.pop();
    const sel = n >= 0 ? parts.slice(0, n) : parts.slice(0, Math.max(0, parts.length + n));
    let out = sel.join('\n');
    if (sel.length && (sel.length < parts.length || hasNl)) out += '\n';
    await c.stdout.write(out);
  }
  return st;
};

export const tail: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'qvf', args: 'nc', numeric: 'n', long: { lines: 'n', bytes: 'c', follow: 'f' } });
  if (typeof p === 'number') return p;
  const nS = p.get('n') ?? '10';
  if (!/^[+-]?\d+$/.test(nS)) {
    await c.err(`invalid number of lines: ${q(nS)}`);
    return 1;
  }
  const fromStart = nS.startsWith('+');
  const n = Math.abs(Number(nS));
  let st = 0;
  const files = p.operands;
  const ins = await inputs(c, files, (f, m) => `cannot open ${q(f)} for reading: ${m}`);
  for (let i = 0; i < ins.length; i++) {
    const { name, text } = ins[i];
    if (text === null) {
      st = 1;
      continue;
    }
    if (files.length > 1) await c.stdout.write(`${i ? '\n' : ''}==> ${name === '-' ? 'standard input' : name} <==\n`);
    const cS = p.get('c');
    if (cS !== undefined) {
      await c.stdout.write(text.slice(-Number(cS)));
      continue;
    }
    const parts = text.split('\n');
    const hasNl = text.endsWith('\n');
    if (hasNl) parts.pop();
    const sel = fromStart ? parts.slice(Math.max(0, n - 1)) : n === 0 ? [] : parts.slice(-n);
    let out = sel.join('\n');
    if (sel.length && hasNl) out += '\n';
    await c.stdout.write(out);
  }
  return st;
};

export const wc: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'lwcmL', long: { lines: 'l', words: 'w', bytes: 'c', chars: 'm' } });
  if (typeof p === 'number') return p;
  let which = ['l', 'w', 'c', 'm', 'L'].filter((f) => p.has(f));
  if (!which.length) which = ['l', 'w', 'c'];
  const files = p.operands;
  const ins = await inputs(c, files, (f, m) => `${f}: ${m}`);
  let st = 0;
  const rows: { counts: number[]; name: string }[] = [];
  const total = which.map(() => 0);
  for (const { name, text } of ins) {
    if (text === null) {
      st = 1;
      continue;
    }
    const counts = which.map((f) => {
      switch (f) {
        case 'l': return (text.match(/\n/g) ?? []).length;
        case 'w': return text.split(/[ \t\n\r\f\v]+/).filter(Boolean).length;
        case 'c': return new TextEncoder().encode(text).length;
        case 'm': return [...text].length;
        default: return Math.max(0, ...text.split('\n').map((l) => l.length));
      }
    });
    counts.forEach((v, i) => (total[i] += v));
    rows.push({ counts, name: name === '-' && !files.length ? '' : name });
  }
  if (files.length > 1) rows.push({ counts: total, name: 'total' });
  const stdinOnly = !files.length;
  let width: number;
  if (which.length === 1 && rows.length === 1) width = 0;
  else if (stdinOnly) width = 7;
  else width = Math.max(1, ...rows.map((r) => r.counts.map((x) => String(x).length)).flat());
  if (files.length > 1 || !stdinOnly) {
    // GNU usa el ancho del total de bytes
    const totBytes = String(total[which.indexOf('c')] ?? Math.max(...total)).length;
    if (!(which.length === 1 && rows.length === 1)) width = Math.max(width, totBytes);
  }
  let out = '';
  for (const r of rows) {
    out += r.counts.map((x) => String(x).padStart(width)).join(' ') + (r.name ? ' ' + r.name : '') + '\n';
  }
  await c.stdout.write(out);
  return st;
};

export const grep: CommandImpl = async (c) => {
  const p = await parseArgs(
    c,
    { flags: 'EFGivcnoqwxlLhHrRs', args: 'efABCm', long: { 'ignore-case': 'i', 'invert-match': 'v', count: 'c', 'line-number': 'n', 'only-matching': 'o', quiet: 'q', silent: 'q', 'word-regexp': 'w', 'line-regexp': 'x', 'extended-regexp': 'E', 'fixed-strings': 'F', 'files-with-matches': 'l', recursive: 'r', regexp: 'e', color: 'K', colour: 'K' } },
    2,
  );
  if (typeof p === 'number') return p;
  const pats = p.all('e');
  const ops = [...p.operands];
  if (!pats.length) {
    if (!ops.length) {
      await c.stderr.write('Usage: grep [OPTION]... PATTERNS [FILE]...\nTry \'grep --help\' for more information.\n');
      return 2;
    }
    pats.push(ops.shift()!);
  }
  const allPats = pats.flatMap((x) => x.split('\n'));
  let res: RegExp[];
  try {
    res = allPats.map((pt) => {
      let src = posixRegex(pt, { extended: p.has('E'), fixed: p.has('F') }).source;
      if (p.has('w')) src = `(?<![A-Za-z0-9_])(?:${src})(?![A-Za-z0-9_])`;
      if (p.has('x')) src = `^(?:${src})$`;
      return new RegExp(src, p.has('i') ? 'i' : '');
    });
  } catch {
    await c.err('Unmatched ( or \\(');
    return 2;
  }
  const color = !!c.stdout.isTTY;
  const files: string[] = [];
  let st = 1;
  let errored = false;
  const recursive = p.has('r') || p.has('R');
  if (recursive && !ops.length) ops.push('.');
  for (const f of ops) {
    if (recursive) {
      const n = c.sh.vfs.tryLookup(c.sh.abs(f));
      if (n?.type === 'dir') {
        const walk = (node: VNode, shown: string) => {
          for (const k of [...node.children!.keys()].sort(cmpC)) {
            const ch = node.children!.get(k)!;
            const s = shown === '.' ? k : joinPath(shown, k);
            if (ch.type === 'dir') walk(ch, s);
            else if (ch.type === 'file') files.push(shown === '.' && f === '.' ? s : s);
          }
        };
        walk(n, f);
        continue;
      }
    }
    files.push(f);
  }
  const multi = (files.length > 1 || recursive) && !p.has('h') || p.has('H');
  const ins = files.length ? files : ['-'];
  const max = p.get('m') !== undefined ? Number(p.get('m')) : Infinity;
  let out = '';
  for (const f of ins) {
    let text: string | null;
    if (f === '-') text = await c.stdin.readAll();
    else {
      const n = c.sh.vfs.tryLookup(c.sh.abs(f));
      if (n?.type === 'dir') {
        if (!p.has('s')) await c.err(`${f}: Is a directory`);
        continue;
      }
      text = await readInput(c, f, (ff, m) => (p.has('s') ? '' : `${ff}: ${m}`));
    }
    if (text === null) {
      errored = true;
      continue;
    }
    const name = f === '-' ? '(standard input)' : f;
    const prefix = (ln: number) => (multi ? (color ? `\x1b[35m${name}\x1b[36m:\x1b[0m` : `${name}:`) : '') + (p.has('n') ? (color ? `\x1b[32m${ln}\x1b[36m:\x1b[0m` : `${ln}:`) : '');
    let count = 0;
    const ls = lines(text);
    for (let i = 0; i < ls.length && count < max; i++) {
      const l = ls[i];
      const matched = res.some((r) => r.test(l));
      if (matched === p.has('v')) continue;
      count++;
      st = 0;
      if (p.has('q')) return 0;
      if (p.has('l') || p.has('c') || p.has('L')) continue;
      if (p.has('o') && !p.has('v')) {
        for (const r of res) {
          const g = new RegExp(r.source, r.flags + 'g');
          let m: RegExpExecArray | null;
          while ((m = g.exec(l))) {
            if (m[0] === '') {
              g.lastIndex++;
              continue;
            }
            out += prefix(i + 1) + (color ? `\x1b[01;31m\x1b[K${m[0]}\x1b[m\x1b[K` : m[0]) + '\n';
          }
        }
        continue;
      }
      let shown = l;
      if (color && !p.has('v')) {
        const g = new RegExp(res.map((r) => `(?:${r.source})`).join('|'), (p.has('i') ? 'i' : '') + 'g');
        shown = l.replace(g, (m) => (m ? `\x1b[01;31m\x1b[K${m}\x1b[m\x1b[K` : m));
      }
      out += prefix(i + 1) + shown + '\n';
      if (out.length > 16384) {
        await c.stdout.write(out);
        out = '';
      }
    }
    if (p.has('c')) out += (multi ? `${name}:` : '') + count + '\n';
    if (p.has('l') && count) out += name + '\n';
    if (p.has('L') && !count) out += name + '\n';
  }
  await c.stdout.write(out);
  if (errored && !p.has('q')) return 2;
  return st;
};

function parseList(spec: string): ((n: number) => boolean) | null {
  const parts = spec.split(',');
  const ranges: [number, number][] = [];
  for (const part of parts) {
    const m = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!m || (m[1] === '' && m[3] === '') || (!m[2] && m[1] === '')) return null;
    const a = m[1] ? Number(m[1]) : 1;
    const b = m[2] ? (m[3] ? Number(m[3]) : Infinity) : a;
    if (a === 0) return null;
    ranges.push([a, b]);
  }
  return (n) => ranges.some(([a, b]) => n >= a && n <= b);
}

export const cut: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 's', args: 'dfcb', long: { delimiter: 'd', fields: 'f', characters: 'c', 'only-delimited': 's', 'output-delimiter': 'O' } });
  if (typeof p === 'number') return p;
  const d = p.get('d') ?? '\t';
  if (d.length !== 1) {
    await c.err('the delimiter must be a single character');
    await c.stderr.write(`Try 'cut --help' for more information.\n`);
    return 1;
  }
  const f = p.get('f');
  const ch = p.get('c') ?? p.get('b');
  if (!f && !ch) {
    await c.err('you must specify a list of bytes, characters, or fields');
    await c.stderr.write(`Try 'cut --help' for more information.\n`);
    return 1;
  }
  const sel = parseList((f ?? ch)!);
  if (!sel) {
    await c.err(`invalid field value ${q((f ?? ch)!)}`);
    return 1;
  }
  const od = p.get('O') ?? d;
  let st = 0;
  let out = '';
  for (const { text } of await inputs(c, p.operands)) {
    if (text === null) {
      st = 1;
      continue;
    }
    for (const l of lines(text)) {
      if (ch) {
        out += [...l].filter((_, i) => sel(i + 1)).join('') + '\n';
        continue;
      }
      if (!l.includes(d)) {
        if (!p.has('s')) out += l + '\n';
        continue;
      }
      out += l.split(d).filter((_, i) => sel(i + 1)).join(od) + '\n';
    }
  }
  await c.stdout.write(out);
  return st;
};

interface SortKey {
  f1: number;
  c1: number;
  f2: number;
  c2: number;
  n: boolean;
  r: boolean;
  f: boolean;
  b: boolean;
  h: boolean;
}

function parseKey(spec: string, global: Partial<SortKey>): SortKey | null {
  const m = /^(\d+)(?:\.(\d+))?([nrfbhg]*)(?:,(\d+)(?:\.(\d+))?([nrfbhg]*))?$/.exec(spec);
  if (!m) return null;
  const flags = (m[3] ?? '') + (m[6] ?? '');
  const hasFlags = flags.length > 0;
  return {
    f1: Number(m[1]),
    c1: m[2] ? Number(m[2]) : 1,
    f2: m[4] ? Number(m[4]) : Infinity,
    c2: m[5] ? Number(m[5]) : 0,
    n: hasFlags ? flags.includes('n') || flags.includes('g') : !!global.n,
    r: hasFlags ? flags.includes('r') : !!global.r,
    f: hasFlags ? flags.includes('f') : !!global.f,
    b: hasFlags ? flags.includes('b') : !!global.b,
    h: hasFlags ? flags.includes('h') : !!global.h,
  };
}

function numVal(s: string): number {
  const m = /^\s*([-+]?\d*\.?\d+)/.exec(s);
  return m ? Number(m[1]) : 0;
}

function humanVal(s: string): number {
  const m = /^\s*([-+]?\d*\.?\d+)([KMGT]?)/i.exec(s);
  if (!m) return 0;
  const mult: Record<string, number> = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
  return Number(m[1]) * mult[m[2].toUpperCase()];
}

export const sort: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'nrufbhsgV', args: 'tko', long: { numeric: 'n', reverse: 'r', unique: 'u', 'ignore-case': 'f', 'field-separator': 't', key: 'k', output: 'o', 'human-numeric-sort': 'h' } });
  if (typeof p === 'number') return p;
  const t = p.get('t');
  if (t !== undefined && t.length !== 1) {
    await c.err(t === '' ? 'empty tab' : `multi-character tab ${q(t)}`);
    return 2;
  }
  const global = { n: p.has('n') || p.has('g'), r: p.has('r'), f: p.has('f'), b: p.has('b'), h: p.has('h') };
  const keys: SortKey[] = [];
  for (const k of p.all('k')) {
    const key = parseKey(k, global);
    if (!key || key.f1 === 0) {
      await c.err(`invalid number at field start: invalid count at start of ${q(k)}`);
      return 2;
    }
    keys.push(key);
  }
  let all: string[] = [];
  let st = 0;
  for (const { text } of await inputs(c, p.operands, (f, m) => `cannot read: ${f}: ${m}`)) {
    if (text === null) {
      st = 2;
      continue;
    }
    all.push(...lines(text));
  }
  if (st) return st;
  const fields = (l: string): { s: number; e: number }[] => {
    const res: { s: number; e: number }[] = [];
    if (t !== undefined) {
      let s = 0;
      for (let i = 0; i <= l.length; i++) {
        if (i === l.length || l[i] === t) {
          res.push({ s, e: i });
          s = i + 1;
        }
      }
    } else {
      // campos separados por transición de blanco a no blanco (los blancos iniciales son parte del campo)
      let i = 0;
      while (i < l.length) {
        const s = i;
        while (i < l.length && (l[i] === ' ' || l[i] === '\t')) i++;
        while (i < l.length && l[i] !== ' ' && l[i] !== '\t') i++;
        res.push({ s, e: i });
      }
    }
    return res;
  };
  const extract = (l: string, k: SortKey): string => {
    const fs = fields(l);
    const a = fs[k.f1 - 1];
    if (!a) return '';
    let start = a.s;
    if (k.b || t === undefined && k.c1 > 1) while (start < a.e && (l[start] === ' ' || l[start] === '\t')) start++;
    start = Math.min(start + k.c1 - 1, l.length);
    let end: number;
    if (k.f2 === Infinity) end = l.length;
    else {
      const b = fs[k.f2 - 1];
      if (!b) end = l.length;
      else end = k.c2 ? Math.min(b.s + k.c2, b.e) : b.e;
    }
    let s = l.slice(start, Math.max(start, end));
    if (k.b) s = s.replace(/^[ \t]+/, '');
    return s;
  };
  const cmpVals = (a: string, b: string, k: { n: boolean; f: boolean; h: boolean }): number => {
    if (k.n) {
      const d = numVal(a) - numVal(b);
      if (d !== 0) return d < 0 ? -1 : 1;
      return 0;
    }
    if (k.h) {
      const d = humanVal(a) - humanVal(b);
      return d < 0 ? -1 : d > 0 ? 1 : 0;
    }
    if (k.f) return cmpC(a.toUpperCase(), b.toUpperCase());
    return cmpC(a, b);
  };
  const cmp = (a: string, b: string): number => {
    if (keys.length) {
      for (const k of keys) {
        const r = cmpVals(extract(a, k), extract(b, k), k);
        if (r !== 0) return k.r ? -r : r;
      }
      if (p.has('s') || p.has('u')) return 0;
      const r = cmpC(a, b);
      return global.r ? -r : r;
    }
    let r = cmpVals(a, b, global);
    if (r === 0 && !p.has('s') && !p.has('u') && (global.n || global.f || global.h)) r = cmpC(a, b);
    return global.r ? -r : r;
  };
  all = all.map((x, i) => [x, i] as const).sort((a, b) => cmp(a[0], b[0]) || a[1] - b[1]).map((x) => x[0]);
  if (p.has('u')) {
    const u: string[] = [];
    for (const l of all) if (!u.length || cmp(u[u.length - 1], l) !== 0) u.push(l);
    all = u;
  }
  const text = all.map((l) => l + '\n').join('');
  const o = p.get('o');
  if (o) {
    c.sh.vfs.writeFile(c.sh.abs(o), text, { user: c.sh.user });
    return 0;
  }
  await c.stdout.write(text);
  return 0;
};

export const uniq: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'cdui', args: 'f', long: { count: 'c', repeated: 'd', unique: 'u', 'ignore-case': 'i' } });
  if (typeof p === 'number') return p;
  const [inF, outF] = p.operands;
  const text = inF && inF !== '-' ? await readInput(c, inF) : await c.stdin.readAll();
  if (text === null) return 1;
  const ls = lines(text);
  const eq = (a: string, b: string) => (p.has('i') ? a.toLowerCase() === b.toLowerCase() : a === b);
  let out = '';
  for (let i = 0; i < ls.length; ) {
    let j = i + 1;
    while (j < ls.length && eq(ls[j], ls[i])) j++;
    const n = j - i;
    const show = p.has('d') ? n > 1 : p.has('u') ? n === 1 : true;
    if (show) out += (p.has('c') ? `${String(n).padStart(7)} ` : '') + ls[i] + '\n';
    i = j;
  }
  if (outF) c.sh.vfs.writeFile(c.sh.abs(outF), out, { user: c.sh.user });
  else await c.stdout.write(out);
  return 0;
};

function expandTrSet(s: string): string[] | null {
  const out: string[] = [];
  const classes: Record<string, string> = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digit: '0123456789',
    space: ' \t\n\r\f\v',
    blank: ' \t',
    punct: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
  };
  classes.alpha = classes.upper + classes.lower;
  classes.alnum = classes.alpha + classes.digit;
  let i = 0;
  const chars: string[] = [];
  // primero decodifica escapes
  while (i < s.length) {
    if (s[i] === '[' && s[i + 1] === ':') {
      const e = s.indexOf(':]', i);
      if (e > 0 && classes[s.slice(i + 2, e)] !== undefined) {
        chars.push('\u0000CLASS:' + s.slice(i + 2, e));
        i = e + 2;
        continue;
      }
    }
    if (s[i] === '\\' && i + 1 < s.length) {
      const n = s[i + 1];
      const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', f: '\f', v: '\v', a: '\x07', b: '\b' };
      if (/[0-7]/.test(n)) {
        const m = /^[0-7]{1,3}/.exec(s.slice(i + 1))!;
        chars.push(String.fromCharCode(parseInt(m[0], 8)));
        i += 1 + m[0].length;
        continue;
      }
      chars.push(map[n] ?? n);
      i += 2;
      continue;
    }
    chars.push(s[i]);
    i++;
  }
  for (let k = 0; k < chars.length; k++) {
    const ch = chars[k];
    if (ch.startsWith('\u0000CLASS:')) {
      out.push(...classes[ch.slice(7)]);
      continue;
    }
    if (chars[k + 1] === '-' && k + 2 < chars.length) {
      const a = ch.charCodeAt(0);
      const b = chars[k + 2].charCodeAt(0);
      if (b < a) return null;
      for (let x = a; x <= b; x++) out.push(String.fromCharCode(x));
      k += 2;
      continue;
    }
    out.push(ch);
  }
  return out;
}

export const tr: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'dscC', long: { delete: 'd', 'squeeze-repeats': 's', complement: 'c' } });
  if (typeof p === 'number') return p;
  const [s1, s2] = p.operands;
  if (s1 === undefined) {
    await c.err('missing operand');
    await c.stderr.write(`Try 'tr --help' for more information.\n`);
    return 1;
  }
  if (!p.has('d') && !p.has('s') && s2 === undefined) {
    await c.err(`missing operand after ${q(s1)}`);
    await c.stderr.write('Two strings must be given when translating.\n');
    await c.stderr.write(`Try 'tr --help' for more information.\n`);
    return 1;
  }
  const a = expandTrSet(s1);
  const b = s2 !== undefined ? expandTrSet(s2) : [];
  if (!a || !b) {
    await c.err('range-endpoints are in reverse collating sequence order');
    return 1;
  }
  const comp = p.has('c') || p.has('C');
  const inA = (ch: string) => (comp ? !a.includes(ch) : a.includes(ch));
  const text = await c.stdin.readAll();
  let out = '';
  let last = '';
  const squeezeSet = p.has('d') ? b : s2 !== undefined ? b : a;
  for (const ch of text) {
    let o = ch;
    if (p.has('d')) {
      if (inA(ch)) continue;
    } else if (s2 !== undefined) {
      if (inA(ch)) {
        const idx = comp ? b.length - 1 : a.indexOf(ch);
        o = b[Math.min(idx, b.length - 1)] ?? ch;
      }
    }
    if (p.has('s') && o === last && squeezeSet.includes(o)) continue;
    out += o;
    last = o;
  }
  await c.stdout.write(out);
  return 0;
};

export const tee: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'ai', long: { append: 'a' } });
  if (typeof p === 'number') return p;
  const nodes: VNode[] = [];
  let st = 0;
  for (const f of p.operands) {
    try {
      const n = c.sh.vfs.writeFile(c.sh.abs(f), '', { append: true, user: c.sh.user });
      if (!p.has('a')) n.content = '';
      nodes.push(n);
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`${f}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  for (;;) {
    const ch = await c.stdin.readChunk();
    if (ch === null) break;
    for (const n of nodes) n.content = (n.content ?? '') + ch;
    try {
      await c.stdout.write(ch);
    } catch (e) {
      if (!(e instanceof SigPipe)) throw e;
    }
  }
  return st;
};

export const rev: CommandImpl = async (c) => {
  let st = 0;
  let out = '';
  for (const { text } of await inputs(c, c.argv.slice(1))) {
    if (text === null) {
      st = 1;
      continue;
    }
    for (const l of lines(text)) out += [...l].reverse().join('') + '\n';
  }
  await c.stdout.write(out);
  return st;
};

export const nl: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: '', args: 'bswv' });
  if (typeof p === 'number') return p;
  const all = p.get('b') === 'a';
  const sep = p.get('s') ?? '\t';
  const w = Number(p.get('w') ?? 6);
  let n = Number(p.get('v') ?? 1);
  let st = 0;
  let out = '';
  for (const { text } of await inputs(c, p.operands)) {
    if (text === null) {
      st = 1;
      continue;
    }
    for (const l of lines(text)) {
      if (l === '' && !all) out += ' '.repeat(w) + ' '.repeat(sep.length) + '\n';
      else out += String(n++).padStart(w) + sep + l + '\n';
    }
  }
  await c.stdout.write(out);
  return st;
};

export const paste: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 's', args: 'd' });
  if (typeof p === 'number') return p;
  const d = p.get('d') ?? '\t';
  const ins = await inputs(c, p.operands.length ? p.operands : ['-']);
  if (ins.some((x) => x.text === null)) return 1;
  const cols = ins.map((x) => lines(x.text!));
  let out = '';
  const delim = (i: number) => (d === '' ? '' : d[i % d.length]);
  if (p.has('s')) {
    for (const col of cols) out += col.map((v, i) => (i ? delim(i - 1) : '') + v).join('') + '\n';
  } else {
    const n = Math.max(...cols.map((x) => x.length));
    for (let r = 0; r < n; r++) out += cols.map((col, i) => (i ? delim(i - 1) : '') + (col[r] ?? '')).join('') + '\n';
  }
  await c.stdout.write(out);
  return 0;
};

export const seq: CommandImpl = async (c) => {
  const args = c.argv.slice(1);
  let sep = '\n';
  let w = false;
  let fmt: string | undefined;
  const nums: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-s') sep = args[++i] ?? '\n';
    else if (a.startsWith('-s')) sep = a.slice(2);
    else if (a === '-w') w = true;
    else if (a === '-f') fmt = args[++i];
    else nums.push(a);
  }
  if (!nums.length) {
    await c.err('missing operand');
    await c.stderr.write(`Try 'seq --help' for more information.\n`);
    return 1;
  }
  for (const n of nums) {
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(n)) {
      await c.err(`invalid floating point argument: ${q(n)}`);
      await c.stderr.write(`Try 'seq --help' for more information.\n`);
      return 1;
    }
  }
  const [first, step, last] = nums.length === 1 ? ['1', '1', nums[0]] : nums.length === 2 ? [nums[0], '1', nums[1]] : nums;
  const dec = Math.max(...[first, step].map((x) => (x.includes('.') ? x.split('.')[1].length : 0)));
  const a = Number(first), s = Number(step), b = Number(last);
  if (s === 0) {
    await c.err(`invalid Zero increment value: ${q(step)}`);
    return 1;
  }
  const out: string[] = [];
  const width = w ? Math.max(...[a, b].map((x) => x.toFixed(dec).length)) : 0;
  for (let i = 0; ; i++) {
    const v = a + i * s;
    if (s > 0 ? v > b + 1e-9 : v < b - 1e-9) break;
    let t = fmt ? fmt.replace(/%[-0-9.]*[gfde]/, v.toFixed(dec)) : v.toFixed(dec);
    if (w) t = t.padStart(width, '0');
    out.push(t);
    if (out.length > 200000) break;
    if (i % 1000 === 0) await yieldUI(c);
  }
  if (out.length) await c.stdout.write(out.join(sep) + '\n');
  return 0;
};

export const column: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 't', args: 'so' });
  if (typeof p === 'number') return p;
  const sepChars = p.get('s');
  let st = 0;
  const rows: string[][] = [];
  for (const { text } of await inputs(c, p.operands)) {
    if (text === null) {
      st = 1;
      continue;
    }
    for (const l of lines(text)) {
      if (!p.has('t')) {
        rows.push([l]);
        continue;
      }
      if (l.trim() === '') continue;
      rows.push(sepChars ? l.split(new RegExp(`[${sepChars.replace(/[\]\\^-]/g, '\\$&')}]`)) : l.trim().split(/\s+/));
    }
  }
  const outSep = p.get('o') ?? '  ';
  const widths: number[] = [];
  for (const r of rows) r.forEach((v, i) => (widths[i] = Math.max(widths[i] ?? 0, v.length)));
  let out = '';
  for (const r of rows) out += r.map((v, i) => (i === r.length - 1 ? v : v.padEnd(widths[i]))).join(outSep) + '\n';
  await c.stdout.write(out);
  return st;
};

export const yes: CommandImpl = async (c) => {
  const s = (c.argv.slice(1).join(' ') || 'y') + '\n';
  const chunk = s.repeat(Math.max(1, Math.floor(4096 / s.length)));
  for (;;) {
    await c.stdout.write(chunk);
    await yieldUI(c);
    if (!c.stdout.isTTY) continue;
    await new Promise((r) => setTimeout(r, 30));
  }
};

export const less: CommandImpl = async (c) => {
  // en la simulación, less/more muestran el archivo completo
  return cat({ ...c, argv: ['cat', ...c.argv.slice(1).filter((a) => !a.startsWith('-'))] });
};

export const od: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'cbx', args: 'tAN', long: {} });
  if (typeof p === 'number') return p;
  const text = p.operands.length ? await readInput(c, p.operands[0]) : await c.stdin.readAll();
  if (text === null) return 1;
  const bytes = [...new TextEncoder().encode(text)];
  const type = p.has('c') ? 'c' : p.get('t') === 'x1' || p.has('x') ? 'x1' : 'o2';
  const noAddr = p.get('A') === 'n';
  const named: Record<number, string> = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };
  let out = '';
  for (let off = 0; off < bytes.length; off += 16) {
    const row = bytes.slice(off, off + 16);
    let line = noAddr ? '' : off.toString(8).padStart(7, '0');
    if (type === 'c') line += row.map((b) => (named[b] ?? (b >= 32 && b < 127 ? String.fromCharCode(b) : b.toString(8).padStart(3, '0'))).padStart(4)).join('');
    else if (type === 'x1') line += row.map((b) => ' ' + b.toString(16).padStart(2, '0')).join('');
    else {
      for (let i = 0; i < row.length; i += 2) line += ' ' + ((row[i + 1] ?? 0) * 256 + row[i]).toString(8).padStart(6, '0');
    }
    out += line + '\n';
  }
  if (!noAddr) out += bytes.length.toString(8).padStart(7, '0') + '\n';
  await c.stdout.write(out);
  return 0;
};
