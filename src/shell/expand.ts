// Expansiones de bash en su orden: llaves, tilde, parámetros/aritmética/comandos,
// división en palabras (IFS), comodines y eliminación de comillas.

import type { ParamPart, Word, WordPart } from './ast';
import type { Shell } from './interpreter';
import { ShellError, ExitSignal, KilledSignal, ReturnSignal, LoopSignal } from './interpreter';
import { ArithError } from './arith';
import { Capture, SigPipe } from './streams';
import { globRegex, hasGlob, quoteGlob, matchGlob } from './pattern';
import { cmpC } from '../vfs/vfs';

interface Seg {
  t: string;
  q: boolean; // entre comillas: ni división ni comodines
  split: boolean; // resultado de expansión sin comillas
}
interface Field {
  segs: Seg[];
  quoted: boolean; // tuvo comillas (aunque quede vacía cuenta como palabra)
}

// ---------------------------------------------------------------- llaves
type Tok = { c: string } | { p: WordPart };

function toToks(parts: WordPart[]): Tok[] {
  const out: Tok[] = [];
  for (const p of parts) {
    if (p.k === 'lit') for (const c of p.v) out.push({ c });
    else out.push({ p });
  }
  return out;
}

function fromToks(toks: Tok[]): WordPart[] {
  const out: WordPart[] = [];
  let lit = '';
  for (const t of toks) {
    if ('c' in t) lit += t.c;
    else {
      if (lit) out.push({ k: 'lit', v: lit });
      lit = '';
      out.push(t.p);
    }
  }
  if (lit) out.push({ k: 'lit', v: lit });
  return out;
}

function isC(t: Tok | undefined, c: string): boolean {
  return !!t && 'c' in t && t.c === c;
}

function seqExpand(inner: Tok[]): string[] | null {
  if (inner.some((t) => !('c' in t))) return null;
  const s = inner.map((t) => (t as { c: string }).c).join('');
  let m = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    let step = Math.abs(Number(m[3] ?? 1)) || 1;
    const width = (m[1].replace('-', '').startsWith('0') && m[1].length > 1) || (m[2].replace('-', '').startsWith('0') && m[2].length > 1) ? Math.max(m[1].length, m[2].length) : 0;
    const out: string[] = [];
    if (a <= b) for (let i = a; i <= b; i += step) out.push(pad(i, width));
    else for (let i = a; i >= b; i -= step) out.push(pad(i, width));
    return out.length > 100000 ? out.slice(0, 100000) : out;
  }
  m = /^([A-Za-z])\.\.([A-Za-z])(?:\.\.(-?\d+))?$/.exec(s);
  if (m) {
    const a = m[1].charCodeAt(0);
    const b = m[2].charCodeAt(0);
    const step = Math.abs(Number(m[3] ?? 1)) || 1;
    const out: string[] = [];
    if (a <= b) for (let i = a; i <= b; i += step) out.push(String.fromCharCode(i));
    else for (let i = a; i >= b; i -= step) out.push(String.fromCharCode(i));
    return out;
  }
  return null;
}

function pad(n: number, w: number): string {
  if (!w) return String(n);
  const neg = n < 0;
  let s = String(Math.abs(n));
  while (s.length < w - (neg ? 1 : 0)) s = '0' + s;
  return (neg ? '-' : '') + s;
}

function braceToks(toks: Tok[]): Tok[][] {
  // busca el primer { con su } que tenga coma o secuencia
  for (let i = 0; i < toks.length; i++) {
    if (!isC(toks[i], '{')) continue;
    if (i > 0 && isC(toks[i - 1], '$')) continue;
    let depth = 0;
    const commas: number[] = [];
    let close = -1;
    for (let j = i + 1; j < toks.length; j++) {
      if (isC(toks[j], '{')) depth++;
      else if (isC(toks[j], '}')) {
        if (depth === 0) {
          close = j;
          break;
        }
        depth--;
      } else if (isC(toks[j], ',') && depth === 0) commas.push(j);
    }
    if (close < 0) return [toks];
    const pre = toks.slice(0, i);
    const post = toks.slice(close + 1);
    const inner = toks.slice(i + 1, close);
    let alts: Tok[][];
    if (commas.length) {
      alts = [];
      let s = i + 1;
      for (const c of [...commas, close]) {
        alts.push(toks.slice(s, c));
        s = c + 1;
      }
    } else {
      const seq = seqExpand(inner);
      if (!seq) {
        // no es expansión: sigue buscando después de esta llave
        const rest = braceToks(toks.slice(i + 1));
        return rest.map((r) => [...toks.slice(0, i + 1), ...r]);
      }
      alts = seq.map((x) => [...x].map((c) => ({ c })));
    }
    const out: Tok[][] = [];
    for (const a of alts) {
      for (const r of braceToks([...pre, ...a, ...post])) out.push(r);
    }
    return out;
  }
  return [toks];
}

export function brace(w: Word): Word[] {
  if (!w.parts.some((p) => p.k === 'lit' && p.v.includes('{'))) return [w];
  const res = braceToks(toToks(w.parts));
  if (res.length === 1) return [w];
  return res.map((t) => ({ parts: fromToks(t), text: w.text }));
}

// ---------------------------------------------------------------- expansión de partes
async function cmdSubst(sh: Shell, part: WordPart & { k: 'cmd' }): Promise<string> {
  const sub = sh.subshell();
  const cap = new Capture();
  sub.fds[1] = cap;
  let st = 0;
  try {
    st = await sub.execList(part.body);
    st = await sub.runExitTrap(st);
  } catch (e) {
    if (e instanceof ExitSignal || e instanceof ReturnSignal) st = e.code;
    else if (e instanceof KilledSignal) {
      st = e.code;
      sh.lastCmdSubStatus = st;
      throw e;
    } else if (e instanceof SigPipe) st = 141;
    else if (e instanceof LoopSignal) st = 0;
    else if (e instanceof ShellError) {
      await sub.err(e.message);
      st = e.status;
    } else throw e;
  } finally {
    sh.host.fg.delete(sub.proc);
    sh.machine.procs.delete(sub.proc.pid);
  }
  sh.lastCmdSubStatus = st;
  sh.lastStatus = st;
  return cap.text.replace(/\n+$/, '');
}

async function arithPart(sh: Shell, w: Word): Promise<string> {
  const s = await expandArithWord(sh, w);
  try {
    return String(sh.arith(s));
  } catch (e) {
    if (e instanceof ArithError) throw new ShellError(e.message, true, 1);
    throw e;
  }
}

export async function expandArithWord(sh: Shell, w: Word): Promise<string> {
  return expandString(sh, w);
}

interface ParamResult {
  values: string[];
  word?: Word;
  multi: boolean; // "$@" o "${a[@]}": cada valor es una palabra
}

function tildeValue(sh: Shell, user: string): string {
  if (user === '') return sh.home();
  if (user === '+') return sh.cwd;
  if (user === '-') return sh.getScalar('OLDPWD') ?? '~-';
  return sh.home(user);
}

async function argString(sh: Shell, w: Word | undefined, inDq: boolean): Promise<string> {
  if (!w) return '';
  // en ${v:-palabra} dentro de comillas dobles, la palabra se trata como entre comillas
  return expandString(sh, w, { dq: inDq });
}

function substr(s: string, off: number, len: number | undefined): string {
  const chars = [...s];
  if (off < 0) off = Math.max(chars.length + off, 0);
  if (off > chars.length) return '';
  if (len === undefined) return chars.slice(off).join('');
  if (len < 0) {
    const end = chars.length + len;
    if (end < off) throw new ShellError(`${len}: substring expression < 0`);
    return chars.slice(off, end).join('');
  }
  return chars.slice(off, off + len).join('');
}

function removePrefix(s: string, pat: string, longest: boolean): string {
  if (longest) {
    for (let i = s.length; i >= 0; i--) if (matchGlob(s.slice(0, i), pat)) return s.slice(i);
  } else {
    for (let i = 0; i <= s.length; i++) if (matchGlob(s.slice(0, i), pat)) return s.slice(i);
  }
  return s;
}

function removeSuffix(s: string, pat: string, longest: boolean): string {
  if (longest) {
    for (let i = 0; i <= s.length; i++) if (matchGlob(s.slice(i), pat)) return s.slice(0, i);
  } else {
    for (let i = s.length; i >= 0; i--) if (matchGlob(s.slice(i), pat)) return s.slice(0, i);
  }
  return s;
}

function replacePat(s: string, pat: string, rep: string, mode: string): string {
  if (pat === '') return s;
  if (mode === '/#') {
    for (let i = s.length; i >= 0; i--) if (matchGlob(s.slice(0, i), pat)) return rep + s.slice(i);
    return s;
  }
  if (mode === '/%') {
    for (let i = 0; i <= s.length; i++) if (matchGlob(s.slice(i), pat)) return s.slice(0, i) + rep;
    return s;
  }
  let out = '';
  let i = 0;
  let done = false;
  while (i < s.length) {
    let matched = -1;
    if (!done) {
      for (let j = s.length; j > i; j--) {
        if (matchGlob(s.slice(i, j), pat)) {
          matched = j;
          break;
        }
      }
    }
    if (matched > 0) {
      out += rep;
      i = matched;
      if (mode === '/') done = true;
    } else {
      out += s[i];
      i++;
    }
  }
  return out;
}

function caseMod(s: string, op: string, pat: string): string {
  const test = (ch: string) => pat === '' || matchGlob(ch, pat);
  const chars = [...s];
  if (op === '^^') return chars.map((c) => (test(c) ? c.toUpperCase() : c)).join('');
  if (op === ',,') return chars.map((c) => (test(c) ? c.toLowerCase() : c)).join('');
  if (op === '^') return chars.length && test(chars[0]) ? chars[0].toUpperCase() + chars.slice(1).join('') : s;
  if (op === ',') return chars.length && test(chars[0]) ? chars[0].toLowerCase() + chars.slice(1).join('') : s;
  return s;
}

async function expandParam(sh: Shell, p: ParamPart, inDq: boolean): Promise<ParamResult> {
  let name = p.name;
  const isAt = name === '@' || name === '*' || p.index === '@' || p.index === '*';
  const star = name === '*' || p.index === '*';

  if (p.op === 'len') {
    if (name === '@' || name === '*' || name === '#') return { values: [String(name === '#' ? String(sh.positional.length).length : sh.positional.length)], multi: false };
    if (p.index === '@' || p.index === '*') return { values: [String(sh.arrayValues(name).length)], multi: false };
    let v: string | undefined;
    if (p.index) {
      const k = sh.isAssoc(name) ? await expandString(sh, p.index) : String(sh.arith(await expandString(sh, p.index)));
      v = sh.getElem(name, k);
    } else v = sh.getScalar(name);
    if (v === undefined && sh.opts.nounset) throw new ShellError(`${name}: unbound variable`, true);
    return { values: [String([...(v ?? '')].length)], multi: false };
  }
  if (p.op === 'keys') {
    return { values: sh.arrayKeys(name), multi: !(star && inDq) ? true : false };
  }
  if (p.op === 'indirect') {
    const ref = sh.getScalar(name) ?? '';
    const m = /^([A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!])(?:\[(.*)\])?$/.exec(ref);
    if (!m) {
      if (ref === '') throw new ShellError(`${name}: invalid indirect expansion`);
      throw new ShellError(`${ref}: invalid variable name`);
    }
    name = m[1];
    if (m[2] !== undefined) {
      if (m[2] === '@' || m[2] === '*') return { values: sh.arrayValues(name), multi: true };
      const v = sh.getElem(name, sh.isAssoc(name) ? m[2] : String(sh.arith(m[2])));
      return { values: [v ?? ''], multi: false };
    }
    const v = sh.getScalar(name);
    return { values: [v ?? ''], multi: false };
  }

  // valores base
  let values: string[];
  let isSet: boolean;
  if (name === '@' || name === '*') {
    values = [...sh.positional];
    isSet = values.length > 0;
  } else if (p.index === '@' || p.index === '*') {
    values = sh.arrayValues(name);
    isSet = values.length > 0;
  } else if (p.index) {
    const k = sh.isAssoc(name) ? await expandString(sh, p.index) : String(sh.arith(await expandString(sh, p.index)));
    const v = sh.getElem(name, k);
    values = [v ?? ''];
    isSet = v !== undefined;
  } else {
    const v = sh.getScalar(name);
    values = [v ?? ''];
    isSet = v !== undefined;
  }

  const joined = () => (star ? values.join(inDq ? sh.ifs().charAt(0) : ' ') : values.join(' '));
  const isNull = () => !isSet || (isAt ? values.length === 0 || (values.length === 1 && values[0] === '') : values[0] === '');
  const result = (vals: string[]): ParamResult => {
    if (isAt) {
      if (star && inDq) return { values: [vals.join(sh.ifs().charAt(0))], multi: false };
      return { values: vals, multi: true };
    }
    return { values: vals, multi: false };
  };

  const op = p.op;
  if (!op) {
    if (!isSet && sh.opts.nounset && !isAt && !['@', '*'].includes(name)) throw new ShellError(`${p.index ? `${name}[${p.index === '@' || p.index === '*' ? p.index : p.index.text}]` : name}: unbound variable`, true);
    return result(values);
  }
  switch (op) {
    case ':-': case '-': {
      const use = op === ':-' ? isNull() : !isSet;
      if (use) return !inDq && p.arg ? { values: [], multi: false, word: p.arg } : { values: [await argString(sh, p.arg, inDq)], multi: false };
      return result(values);
    }
    case ':=': case '=': {
      const use = op === ':=' ? isNull() : !isSet;
      if (use) {
        if (isAt || /^[0-9]/.test(name)) throw new ShellError(`$${name}: cannot assign in this way`);
        const v = await argString(sh, p.arg, inDq);
        if (p.index && p.index !== '@' && p.index !== '*') sh.setElem(name, sh.isAssoc(name) ? await expandString(sh, p.index) : String(sh.arith(await expandString(sh, p.index))), v);
        else sh.setScalar(name, v);
        return { values: [v], multi: false };
      }
      return result(values);
    }
    case ':+': case '+': {
      const use = op === ':+' ? !isNull() : isSet;
      if (use) return !inDq && p.arg ? { values: [], multi: false, word: p.arg } : { values: [await argString(sh, p.arg, inDq)], multi: false };
      return { values: [], multi: inDq ? false : true };
    }
    case ':?': case '?': {
      const bad = op === ':?' ? isNull() : !isSet;
      if (bad) {
        const msg = p.arg && p.arg.parts.length ? await argString(sh, p.arg, inDq) : op === ':?' ? 'parameter null or not set' : 'parameter not set';
        throw new ShellError(`${name}: ${msg}`, true);
      }
      return result(values);
    }
    case ':': {
      const offS = await expandString(sh, p.arg!);
      const off = sh.arith(offS || '0');
      const len = p.arg2 ? sh.arith((await expandString(sh, p.arg2)) || '0') : undefined;
      if (isAt) {
        let arr = name === '@' || name === '*' ? [sh.argv0, ...values] : values;
        let o = off;
        if (name === '@' || name === '*') {
          if (o === 0) arr = [sh.argv0, ...values];
          else arr = values, (o = o - 1);
        }
        if (o < 0) o = Math.max(arr.length + o, 0);
        const sl = len === undefined ? arr.slice(o) : arr.slice(o, o + len);
        return result(sl);
      }
      return { values: [substr(values[0], off, len)], multi: false };
    }
    case '#': case '##': case '%': case '%%': {
      const pat = await expandPattern(sh, p.arg!);
      const f = (s: string) => (op[0] === '#' ? removePrefix(s, pat, op === '##') : removeSuffix(s, pat, op === '%%'));
      return result(values.map(f));
    }
    case '/': case '//': case '/#': case '/%': {
      const pat = await expandPattern(sh, p.arg!);
      const rep = p.arg2 ? await expandString(sh, p.arg2) : '';
      return result(values.map((s) => replacePat(s, pat, rep, op)));
    }
    case '^^': case '^': case ',,': case ',': {
      const pat = p.arg && p.arg.parts.length ? await expandPattern(sh, p.arg) : '';
      return result(values.map((s) => caseMod(s, op, pat)));
    }
  }
  void joined;
  return result(values);
}

// ---------------------------------------------------------------- campos
async function buildFields(sh: Shell, parts: WordPart[], ctx: { dq: boolean }): Promise<Field[]> {
  const fields: Field[] = [{ segs: [], quoted: false }];
  const cur = () => fields[fields.length - 1];
  const add = async (p: WordPart, inDq: boolean, inArg = false) => {
    switch (p.k) {
      case 'lit':
        cur().segs.push({ t: p.v, q: inDq, split: inArg && !inDq });
        break;
      case 'sq':
      case 'ansi':
      case 'esc':
        cur().segs.push({ t: p.v, q: true, split: false });
        cur().quoted = true;
        break;
      case 'tilde':
        cur().segs.push({ t: tildeValue(sh, p.user), q: true, split: false });
        break;
      case 'dq': {
        const onlyAt = p.parts.length === 1 && p.parts[0].k === 'param' && (p.parts[0].name === '@' || p.parts[0].index === '@') && !p.parts[0].op;
        if (!onlyAt) cur().quoted = true;
        for (const x of p.parts) await add(x, true);
        break;
      }
      case 'param': {
        const r = await expandParam(sh, p, inDq);
        if (r.word) {
          for (const x of r.word.parts) await add(x, false, true);
          break;
        }
        if (r.multi) {
          r.values.forEach((v, i) => {
            if (i > 0) fields.push({ segs: [], quoted: inDq });
            else if (inDq) cur().quoted = true;
            cur().segs.push({ t: v, q: inDq, split: !inDq });
          });
        } else {
          cur().segs.push({ t: r.values[0] ?? '', q: inDq, split: !inDq });
        }
        break;
      }
      case 'cmd': {
        const out = await cmdSubst(sh, p);
        cur().segs.push({ t: out, q: inDq, split: !inDq });
        break;
      }
      case 'arith': {
        const v = await arithPart(sh, p.expr);
        cur().segs.push({ t: v, q: inDq, split: !inDq });
        break;
      }
    }
  };
  for (const p of parts) await add(p, ctx.dq);
  return fields;
}

interface Out {
  text: string;
  glob: boolean[]; // carácter activo para comodines
  keep: boolean;
}

function splitField(f: Field, ifs: string, doSplit: boolean): Out[] {
  const out: Out[] = [];
  let text = '';
  let glob: boolean[] = [];
  let has = f.quoted;
  let pending = false;
  const ws: string[] = [...ifs].filter((c) => c === ' ' || c === '\t' || c === '\n');
  const isWs = (c: string) => ws.includes(c);
  const isIfs = (c: string) => ifs.includes(c);
  const emit = () => {
    out.push({ text, glob, keep: true });
    text = '';
    glob = [];
    has = false;
  };
  for (const s of f.segs) {
    if (!s.split || !doSplit || ifs === '') {
      if (s.t.length || s.q) {
        if (pending) {
          emit();
          pending = false;
        }
      }
      for (const c of s.t) {
        text += c;
        glob.push(!s.q);
      }
      if (s.t.length) has = true;
      continue;
    }
    for (const c of s.t) {
      if (isIfs(c)) {
        if (isWs(c)) {
          if (text.length || has) pending = true;
        } else {
          out.push({ text, glob, keep: true });
          text = '';
          glob = [];
          has = false;
          pending = false;
        }
        continue;
      }
      if (pending) {
        emit();
        pending = false;
      }
      text += c;
      glob.push(true);
      has = true;
    }
  }
  if (text.length || has) out.push({ text, glob, keep: true });
  return out;
}

function globExpand(sh: Shell, o: Out): string[] {
  if (sh.opts.noglob) return [o.text];
  let pat = '';
  let active = false;
  for (let i = 0; i < o.text.length; i++) {
    const c = o.text[i];
    if (o.glob[i]) {
      if (c === '*' || c === '?' || c === '[') active = true;
      pat += c === '\\' ? '\\\\' : c;
    } else pat += quoteGlob(c);
  }
  if (!active || !hasGlob(pat)) return [o.text];
  const matches = globPaths(sh, pat);
  return matches.length ? matches : [o.text];
}

/** Expande un patrón de rutas (con / ) sobre el VFS. */
export function globPaths(sh: Shell, pat: string): string[] {
  const absolute = pat.startsWith('/');
  const comps = pat.split('/').filter((c, i) => c !== '' || i === 0);
  let bases: string[] = [absolute ? '/' : ''];
  const start = absolute ? 1 : 0;
  for (let i = start; i < comps.length; i++) {
    const comp = comps[i];
    const last = i === comps.length - 1;
    const next: string[] = [];
    for (const b of bases) {
      const dirPath = sh.abs(b === '' ? '.' : b);
      if (!hasGlob(comp)) {
        const lit = comp.replace(/\\(.)/g, '$1');
        const cand = b === '' ? lit : b.endsWith('/') ? b + lit : b + '/' + lit;
        if (sh.vfs.tryLookup(sh.abs(cand))) next.push(cand);
        continue;
      }
      let node;
      try {
        node = sh.vfs.lookup(dirPath);
      } catch {
        continue;
      }
      if (node.type !== 'dir' || !sh.vfs.can(node, sh.user, 'r')) continue;
      const re = globRegex(comp, true);
      const names = [...node.children!.keys()].sort(cmpC);
      for (const n of names) {
        if (n.startsWith('.') && !comp.startsWith('.') && !comp.startsWith('\\.')) continue;
        if (!re.test(n)) continue;
        const cand = b === '' ? n : b.endsWith('/') ? b + n : b + '/' + n;
        if (!last) {
          const cn = sh.vfs.tryLookup(sh.abs(cand));
          if (!cn || cn.type !== 'dir') continue;
        }
        next.push(cand);
      }
    }
    bases = next;
    if (!bases.length) break;
  }
  if (pat.endsWith('/') && pat !== '/') {
    bases = bases.filter((b) => sh.vfs.tryLookup(sh.abs(b))?.type === 'dir').map((b) => (b.endsWith('/') ? b : b + '/'));
  }
  return bases.filter((b) => b !== '' && b !== '/' || pat === '/');
}

// ---------------------------------------------------------------- API
/** Expansión completa de una lista de palabras (argumentos de un comando). */
export async function expandWords(sh: Shell, words: Word[]): Promise<string[]> {
  const out: string[] = [];
  const ifs = sh.ifs();
  for (const w0 of words) {
    for (const w of brace(w0)) {
      const fields = await buildFields(sh, w.parts, { dq: false });
      for (const f of fields) {
        for (const o of splitField(f, ifs, true)) {
          out.push(...globExpand(sh, o));
        }
      }
    }
  }
  return out;
}

/** Expansión sin división ni comodines (asignaciones, [[ ]], case, here-docs). */
export async function expandString(sh: Shell, w: Word, opts: { dq?: boolean; assignment?: boolean } = {}): Promise<string> {
  const fields = await buildFields(sh, w.parts, { dq: !!opts.dq });
  return fields.map((f) => f.segs.map((s) => s.t).join('')).join(' ');
}

/** Para patrones: lo que venía entre comillas se vuelve literal. */
export async function expandPattern(sh: Shell, w: Word): Promise<string> {
  const fields = await buildFields(sh, w.parts, { dq: false });
  return fields
    .map((f) => f.segs.map((s) => (s.q ? quoteGlob(s.t) : s.t)).join(''))
    .join(' ');
}

/** Para =~ : lo que venía entre comillas se vuelve literal en la regex. */
export async function expandRegex(sh: Shell, w: Word): Promise<string> {
  const { ereToJs } = await import('./pattern');
  const fields = await buildFields(sh, w.parts, { dq: false });
  return fields
    .map((f) =>
      f.segs
        .map((s) => (s.q ? s.t.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&') : ereToJs(s.t)))
        .join(''),
    )
    .join(' ');
}
