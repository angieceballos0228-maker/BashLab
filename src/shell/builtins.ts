// Comandos internos (builtins) de bash.

import type { Assign } from './ast';
import {
  ExitSignal, ReturnSignal, LoopSignal, ShellError, SIGNALS, SIGNAL_NAMES, isIn, cloneVar,
  type IO, type Shell, type Var,
} from './interpreter';
import { formatPrintf, echoEscapes, strftime, shellQuote } from './printf';
import { FsError, normalize, joinPath } from '../vfs/vfs';
import { ArithError } from './arith';
import { In } from './streams';
import { helpText, HELP_LIST } from './docs';
import { expandString } from './expand';

export type Builtin = (sh: Shell, argv: string[], io: IO, decl: (string | { assign: Assign })[] | null) => Promise<number>;

export const SPECIAL_BUILTINS = new Set(['break', ':', '.', 'continue', 'eval', 'exec', 'exit', 'export', 'readonly', 'return', 'set', 'shift', 'trap', 'unset', 'source']);

const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while', 'until', 'do', 'done', 'in', 'function', 'time', '{', '}', '!', '[[', ']]']);

async function out(io: IO, s: string) {
  await io.stdout.write(s);
}

function bErr(sh: Shell, io: IO, name: string, msg: string) {
  return sh.err(`${name}: ${msg}`, io);
}

// ---------------------------------------------------------------- echo / printf
const echo: Builtin = async (_sh, argv, io) => {
  let i = 1;
  let nl = true;
  let esc = false;
  while (i < argv.length && /^-[neE]+$/.test(argv[i])) {
    for (const f of argv[i].slice(1)) {
      if (f === 'n') nl = false;
      else if (f === 'e') esc = true;
      else esc = false;
    }
    i++;
  }
  let s = argv.slice(i).join(' ');
  if (esc) {
    const r = echoEscapes(s);
    s = r.out;
    if (r.stop) {
      await out(io, s);
      return 0;
    }
  }
  await out(io, s + (nl ? '\n' : ''));
  return 0;
};

export const printfBuiltin: Builtin = async (sh, argv, io) => {
  let i = 1;
  let varName: string | undefined;
  if (argv[i] === '-v') {
    varName = argv[i + 1];
    i += 2;
    if (!varName) {
      await bErr(sh, io, 'printf', '-v: option requires an argument');
      return 2;
    }
  }
  if (argv[i] === '--') i++;
  if (i >= argv.length) {
    await sh.err('printf: usage: printf [-v var] format [arguments]', io);
    return 2;
  }
  const r = formatPrintf(argv[i], argv.slice(i + 1), (f, t) => strftime(f || '%a %b %e %H:%M:%S %Z %Y', t));
  for (const e of r.errs) await bErr(sh, io, 'printf', e);
  if (varName) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\[(.*)\])?$/.exec(varName);
    if (!m) {
      await bErr(sh, io, 'printf', `\`${varName}': not a valid identifier`);
      return 2;
    }
    if (m[2] !== undefined) sh.setElem(m[1], sh.isAssoc(m[1]) ? m[2] : String(sh.arith(m[2])), r.out);
    else sh.setScalar(m[1], r.out);
  } else await out(io, r.out);
  return r.errs.length ? 1 : 0;
};

// ---------------------------------------------------------------- read
function splitForRead(line: string, n: number, ifs: string, raw: boolean): string[] {
  // procesa escapes si no es -r
  let chars: { c: string; esc: boolean }[] = [];
  for (let i = 0; i < line.length; i++) {
    if (!raw && line[i] === '\\' && i + 1 < line.length) {
      chars.push({ c: line[i + 1], esc: true });
      i++;
    } else if (!raw && line[i] === '\\') {
      /* barra final: se elimina */
    } else chars.push({ c: line[i], esc: false });
  }
  const isWs = (c: string) => (c === ' ' || c === '\t' || c === '\n') && ifs.includes(c);
  const isIfs = (x: { c: string; esc: boolean }) => !x.esc && ifs.includes(x.c);
  const res: string[] = [];
  let i = 0;
  // quitar IFS blancos al inicio
  while (i < chars.length && !chars[i].esc && isWs(chars[i].c)) i++;
  for (let v = 0; v < n; v++) {
    if (v === n - 1) {
      // el resto (sin blancos IFS al final)
      let rest = chars.slice(i);
      let end = rest.length;
      while (end > 0 && !rest[end - 1].esc && isWs(rest[end - 1].c)) end--;
      rest = rest.slice(0, end);
      // si el resto es "campo + un delimitador no blanco" se quita el delimitador
      let k = 0;
      while (k < rest.length && !isIfs(rest[k])) k++;
      if (k < rest.length) {
        let j = k + 1;
        if (!isWs(rest[k].c)) {
          while (j < rest.length && !rest[j].esc && isWs(rest[j].c)) j++;
        } else {
          while (j < rest.length && !rest[j].esc && isWs(rest[j].c)) j++;
          if (j < rest.length && isIfs(rest[j]) && !isWs(rest[j].c)) {
            j++;
            while (j < rest.length && !rest[j].esc && isWs(rest[j].c)) j++;
          }
        }
        if (j >= rest.length) rest = rest.slice(0, k);
      }
      res.push(rest.map((x) => x.c).join(''));
      break;
    }
    let field = '';
    while (i < chars.length && !isIfs(chars[i])) field += chars[i++].c;
    res.push(field);
    if (i < chars.length) {
      // consumir delimitador: blancos, un no-blanco opcional, blancos
      const wasWs = isWs(chars[i].c);
      i++;
      while (i < chars.length && !chars[i].esc && isWs(chars[i].c)) i++;
      if (wasWs && i < chars.length && isIfs(chars[i]) && !isWs(chars[i].c)) {
        i++;
        while (i < chars.length && !chars[i].esc && isWs(chars[i].c)) i++;
      }
    }
  }
  return res;
}

const read: Builtin = async (sh, argv, io) => {
  let raw = false, silent = false, arr: string | undefined, delim = '\n', prompt: string | undefined;
  let nchars: number | undefined, exact = false, timeout: number | undefined, fd: number | undefined;
  const names: string[] = [];
  let i = 1;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      i++;
      break;
    }
    if (!a.startsWith('-') || a === '-') break;
    for (let j = 1; j < a.length; j++) {
      const f = a[j];
      const takeArg = () => {
        const v = a.slice(j + 1) || argv[++i];
        j = a.length;
        if (v === undefined) throw new ShellError(`read: -${f}: option requires an argument`, false, 2);
        return v;
      };
      switch (f) {
        case 'r': raw = true; break;
        case 's': silent = true; break;
        case 'e': break;
        case 'a': arr = takeArg(); break;
        case 'd': delim = takeArg(); delim = delim === '' ? '' : delim[0]; break;
        case 'p': prompt = takeArg(); break;
        case 'n': nchars = Number(takeArg()); break;
        case 'N': nchars = Number(takeArg()); exact = true; break;
        case 't': timeout = Number(takeArg()); break;
        case 'u': fd = Number(takeArg()); break;
        default:
          await sh.err(`read: -${f}: invalid option`, io);
          await sh.err('read: usage: read [-ers] [-a array] [-d delim] [-i text] [-n nchars] [-N nchars] [-p prompt] [-t timeout] [-u fd] [name ...]', io);
          return 2;
      }
    }
  }
  names.push(...argv.slice(i));
  for (const n of names) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) {
      await sh.err(`read: \`${n}': not a valid identifier`, io);
      return 1;
    }
  }
  let inp: In = io.stdin;
  if (fd !== undefined) {
    const f = sh.fds[fd];
    if (!isIn(f)) {
      await sh.err(`read: ${fd}: invalid file descriptor: Bad file descriptor`, io);
      return 1;
    }
    inp = f;
  }
  let line: string | null = null;
  let gotDelim = true;
  let status = 0;
  if (inp.isTTY && inp.tty) {
    const r = await inp.tty.readTTY({ silent, n: nchars, timeout, prompt });
    if (sh.proc.pending.length) {
      await sh.checkpoint();
      return 128 + 2;
    }
    if (r === 'timeout') return 142;
    if (r === null) {
      line = null;
    } else {
      line = r;
      if (nchars === undefined) {
        if (line.endsWith('\n')) line = line.slice(0, -1);
        else gotDelim = false;
      }
      if (silent && nchars === undefined) await sh.host.ttyOut?.write('');
    }
  } else {
    if (prompt !== undefined && inp.isTTY) await io.stderr.write(prompt);
    const doRead = async (): Promise<{ text: string; gotDelim: boolean } | null> => {
      if (nchars !== undefined) {
        if (exact) {
          const t = await inp.readN(nchars);
          return t === null ? null : { text: t, gotDelim: t.length === nchars };
        }
        // hasta n caracteres o el delimitador
        let acc = '';
        while (acc.length < nchars) {
          const ch = await inp.readN(1);
          if (ch === null) return acc ? { text: acc, gotDelim: false } : null;
          if (ch === delim) return { text: acc, gotDelim: true };
          acc += ch;
        }
        return { text: acc, gotDelim: true };
      }
      if (raw) return inp.readUntil(delim);
      // sin -r, \ + salto de línea continúa la línea
      let acc = '';
      for (;;) {
        const r = await inp.readUntil(delim);
        if (!r) return acc ? { text: acc, gotDelim: false } : null;
        if (delim === '\n' && /(^|[^\\])(\\\\)*\\$/.test(r.text) && r.gotDelim) {
          acc += r.text.slice(0, -1);
          continue;
        }
        return { text: acc + r.text, gotDelim: r.gotDelim };
      }
    };
    let r: { text: string; gotDelim: boolean } | null;
    if (timeout !== undefined && !inp.eof) {
      if (timeout === 0) {
        return inp.buf.length ? 0 : 1;
      }
      const t = new Promise<'timeout'>((res) => setTimeout(() => res('timeout'), (timeout! * 1000) / (sh.host.speed || 1)));
      const rr = await Promise.race([doRead(), t]);
      if (rr === 'timeout') return 142;
      r = rr;
    } else r = await doRead();
    if (r === null) line = null;
    else {
      line = r.text;
      gotDelim = r.gotDelim;
    }
  }
  if (line === null) {
    status = 1;
    line = '';
  } else if (!gotDelim) status = 1;
  const ifs = sh.ifs();
  if (arr) {
    const parts = line === '' ? [] : splitForRead(line, 1 << 20, ifs, raw).filter((x, idx, a) => !(idx === a.length - 1 && x === ''));
    // con muchos nombres virtuales se separa todo
    const fields = splitAll(line, ifs, raw);
    void parts;
    sh.setArray(arr, fields.map((v) => ({ value: v })));
    return status;
  }
  if (nchars !== undefined && names.length <= 1) {
    sh.setScalar(names[0] ?? 'REPLY', raw ? line : line.replace(/\\(.)/g, '$1'));
    return status;
  }
  if (!names.length) {
    sh.setScalar('REPLY', raw ? line : line.replace(/\\(.)/g, '$1'));
    return status;
  }
  const vals = splitForRead(line, names.length, ifs, raw);
  names.forEach((n, k) => sh.setScalar(n, vals[k] ?? ''));
  return status;
};

function splitAll(line: string, ifs: string, raw: boolean): string[] {
  const out: string[] = [];
  let s = line;
  if (!raw) s = s.replace(/\\(.)/g, '$1');
  const isWs = (c: string) => (c === ' ' || c === '\t' || c === '\n') && ifs.includes(c);
  let i = 0;
  while (i < s.length && isWs(s[i])) i++;
  let end = s.length;
  while (end > i && isWs(s[end - 1])) end--;
  s = s.slice(i, end);
  if (s === '') return [];
  let cur = '';
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (ifs.includes(c)) {
      out.push(cur);
      cur = '';
      if (isWs(c)) {
        while (k + 1 < s.length && isWs(s[k + 1])) k++;
        if (k + 1 < s.length && ifs.includes(s[k + 1]) && !isWs(s[k + 1])) {
          k++;
          while (k + 1 < s.length && isWs(s[k + 1])) k++;
        }
      } else {
        while (k + 1 < s.length && isWs(s[k + 1])) k++;
      }
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

// ---------------------------------------------------------------- cd / pwd
const cd: Builtin = async (sh, argv, io) => {
  let args = argv.slice(1);
  while (args[0] === '-L' || args[0] === '-P') args = args.slice(1);
  if (args[0] === '--') args = args.slice(1);
  if (args.length > 1) {
    await sh.err('cd: too many arguments', io);
    return 1;
  }
  let target: string | undefined = args[0];
  let print = false;
  if (target === undefined) {
    target = sh.getScalar('HOME');
    if (target === undefined) {
      await sh.err('cd: HOME not set', io);
      return 1;
    }
  } else if (target === '-') {
    target = sh.getScalar('OLDPWD');
    if (target === undefined) {
      await sh.err('cd: OLDPWD not set', io);
      return 1;
    }
    print = true;
  }
  if (target === undefined || target === '') return 0;
  const p = sh.abs(target);
  let node;
  try {
    node = sh.vfs.lookup(p);
  } catch (e) {
    if (e instanceof FsError) {
      await sh.err(`cd: ${target}: ${e.message}`, io);
      return 1;
    }
    throw e;
  }
  if (node.type !== 'dir') {
    await sh.err(`cd: ${target}: Not a directory`, io);
    return 1;
  }
  if (!sh.vfs.can(node, sh.user, 'x')) {
    await sh.err(`cd: ${target}: Permission denied`, io);
    return 1;
  }
  sh.setScalar('OLDPWD', sh.cwd, { export: true });
  sh.cwd = p;
  sh.setScalar('PWD', p);
  sh.host.emit({ type: 'cd', text: p });
  if (print) await out(io, p + '\n');
  return 0;
};

const pwd: Builtin = async (sh, _argv, io) => {
  await out(io, sh.cwd + '\n');
  return 0;
};

// ---------------------------------------------------------------- variables
function parseFlags(argv: string[], allowed: string): { on: Set<string>; off: Set<string>; rest: string[]; bad?: string } {
  const on = new Set<string>();
  const off = new Set<string>();
  let i = 1;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      i++;
      break;
    }
    if (!/^[-+][A-Za-z]+$/.test(a)) break;
    for (const f of a.slice(1)) {
      if (!allowed.includes(f)) return { on, off, rest: [], bad: a[0] + f };
      (a[0] === '-' ? on : off).add(f);
    }
  }
  return { on, off, rest: argv.slice(i), bad: undefined };
}

function declLine(name: string, v: Var): string {
  let flags = '';
  if (v.kind === 'a') flags += 'a';
  if (v.kind === 'A') flags += 'A';
  if (v.integer) flags += 'i';
  if (v.lower) flags += 'l';
  if (v.nameref) flags += 'n';
  if (v.readonly) flags += 'r';
  if (v.upper) flags += 'u';
  if (v.exported) flags += 'x';
  const f = flags ? '-' + flags : '--';
  const q = (s: string) => '"' + s.replace(/(["\\$`])/g, '\\$1') + '"';
  if (v.kind === 'a') {
    const items = [...v.a!.keys()].sort((a, b) => a - b).map((k) => `[${k}]=${q(v.a!.get(k)!)}`);
    return `declare ${f} ${name}=(${items.join(' ')})`;
  }
  if (v.kind === 'A') {
    const items = [...v.A!.keys()].map((k) => `[${k}]=${q(v.A!.get(k)!)} `);
    return `declare ${f} ${name}=(${items.join('')})`;
  }
  if (v.s === undefined) return `declare ${f} ${name}`;
  return `declare ${f} ${name}=${q(v.s)}`;
}

function makeDeclare(kind: 'declare' | 'local' | 'export' | 'readonly'): Builtin {
  return async (sh, argv, io, decl) => {
    const allowed = kind === 'export' ? 'fnp' : kind === 'readonly' ? 'aAfp' : 'aAfFgilnprtuxI';
    const { on, off, rest, bad } = parseFlags(argv, allowed);
    if (bad) {
      await sh.err(`${kind}: ${bad}: invalid option`, io);
      return 2;
    }
    const restDecl: (string | { assign: Assign })[] = decl ? decl.slice(argv.length - rest.length) : rest;
    const isLocal = kind === 'local' || (kind === 'declare' && sh.frames.length > 0 && !on.has('g'));
    if (kind === 'local' && !sh.frames.length) {
      await sh.err('local: can only be used in a function', io);
      return 1;
    }
    if (on.has('f') || on.has('F')) {
      if (!rest.length) {
        for (const [n, f] of sh.funcs) await out(io, on.has('F') ? `declare -f ${n}\n` : f.src + '\n');
        return 0;
      }
      let st = 0;
      for (const n of rest) {
        const f = sh.funcs.get(n);
        if (!f) st = 1;
        else await out(io, on.has('F') ? n + '\n' : f.src + '\n');
      }
      return st;
    }
    if ((on.has('p') || (!rest.length && kind !== 'local')) && !restDecl.some((x) => typeof x !== 'string')) {
      const names = rest.length ? rest : [...sh.vars.keys()].sort();
      let st = 0;
      for (const n of names) {
        const v = sh.getVar(n);
        if (!v) {
          if (rest.length) {
            await sh.err(`${kind === 'export' || kind === 'readonly' ? 'declare' : kind}: ${n}: not found`, io);
            st = 1;
          }
          continue;
        }
        if (kind === 'export' && !v.exported) continue;
        if (kind === 'readonly' && !v.readonly) continue;
        await out(io, declLine(n, v) + '\n');
      }
      return st;
    }
    let st = 0;
    for (const item of restDecl) {
      let name: string;
      let assign: Assign | undefined;
      if (typeof item === 'string') {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)(\+?=)([\s\S]*)$/.exec(item);
        if (m) {
          name = m[1];
          assign = { name, append: m[2] === '+=', value: { parts: [{ k: 'sq', v: m[3] }], text: m[3] }, text: item };
        } else name = item;
      } else {
        assign = item.assign;
        name = assign.name;
      }
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        await sh.err(`${kind}: \`${typeof item === 'string' ? item : item.assign.text}': not a valid identifier`, io);
        st = 1;
        continue;
      }
      try {
        if (isLocal) sh.declareLocal(name);
        let v = sh.vars.get(sh.resolveName(name));
        const wantA = on.has('a') || (assign?.array && !on.has('A') && v?.kind !== 'A');
        const wantAA = on.has('A');
        if (!v) {
          v = { kind: wantAA ? 'A' : wantA ? 'a' : 's', a: wantA && !wantAA ? new Map() : undefined, A: wantAA ? new Map() : undefined };
          if (!wantA && !wantAA && !assign) v.s = undefined;
          sh.vars.set(on.has('n') ? name : sh.resolveName(name), v);
        } else if (wantAA && v.kind !== 'A') {
          v.kind = 'A';
          v.A = new Map();
          if (v.s !== undefined) v.A.set('0', v.s);
          v.s = undefined;
        } else if (wantA && v.kind === 's') {
          v.kind = 'a';
          v.a = new Map();
          if (v.s !== undefined) v.a.set(0, v.s);
          v.s = undefined;
        }
        if (on.has('i')) v.integer = true;
        if (off.has('i')) v.integer = false;
        if (on.has('u')) { v.upper = true; v.lower = false; }
        if (on.has('l')) { v.lower = true; v.upper = false; }
        if (on.has('n')) v.nameref = true;
        if (on.has('x') || kind === 'export') v.exported = true;
        if (off.has('x') || (kind === 'export' && on.has('n'))) v.exported = false;
        if (assign) {
          if (v.readonly) throw new ShellError(`${name}: readonly variable`);
          if (v.nameref && !assign.array) {
            v.s = assign.value ? await expandString(sh, assign.value, { assignment: true }) : '';
          } else await sh.doAssign(assign);
        }
        if (on.has('r') || kind === 'readonly') sh.vars.get(sh.resolveName(name))!.readonly = true;
      } catch (e) {
        if (e instanceof ShellError) {
          await sh.err(`${kind === 'local' ? 'local: ' : kind === 'declare' ? 'declare: ' : ''}${e.message}`, io);
          st = 1;
        } else if (e instanceof ArithError) {
          await sh.err(e.message, io);
          st = 1;
        } else throw e;
      }
    }
    return st;
  };
}

const unset: Builtin = async (sh, argv, io) => {
  let mode: 'v' | 'f' | 'any' = 'any';
  let i = 1;
  for (; i < argv.length && /^-[vfn]+$/.test(argv[i]); i++) {
    if (argv[i].includes('f')) mode = 'f';
    if (argv[i].includes('v')) mode = 'v';
  }
  let st = 0;
  for (const n of argv.slice(i)) {
    if (mode === 'f') {
      sh.funcs.delete(n);
      continue;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*(\[.*\])?$/.test(n)) {
      await sh.err(`unset: \`${n}': not a valid identifier`, io);
      st = 1;
      continue;
    }
    try {
      if (mode === 'any' && !sh.getVar(n.replace(/\[.*$/, '')) && sh.funcs.has(n)) sh.funcs.delete(n);
      else sh.unsetVar(n);
    } catch (e) {
      if (e instanceof ShellError) {
        await sh.err(`unset: ${e.message}`, io);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

const shift: Builtin = async (sh, argv, io) => {
  const n = argv[1] === undefined ? 1 : Number(argv[1]);
  if (!Number.isInteger(n) || n < 0) {
    await sh.err(`shift: ${argv[1]}: numeric argument required`, io);
    return 1;
  }
  if (n > sh.positional.length) return 1;
  sh.positional = sh.positional.slice(n);
  return 0;
};

const letB: Builtin = async (sh, argv, io) => {
  if (argv.length < 2) {
    await sh.err('let: expression expected', io);
    return 1;
  }
  let v = 0;
  for (const e of argv.slice(1)) {
    try {
      v = sh.arith(e);
    } catch (err) {
      if (err instanceof ArithError) {
        await sh.err(`let: ${err.message}`, io);
        return 1;
      }
      throw err;
    }
  }
  return v !== 0 ? 0 : 1;
};

// ---------------------------------------------------------------- control
const exitB: Builtin = async (sh, argv, io) => {
  if (sh.interactive) await io.stderr.write('exit\n');
  let code = sh.lastStatus;
  if (argv[1] !== undefined) {
    if (!/^-?[0-9]+$/.test(argv[1])) {
      await sh.err(`exit: ${argv[1]}: numeric argument required`, io);
      code = 2;
    } else code = ((Number(argv[1]) % 256) + 256) % 256;
  }
  throw new ExitSignal(code);
};

const returnB: Builtin = async (sh, argv, io) => {
  if (!sh.frames.length && !(sh as any).sourcing) {
    await sh.err('return: can only `return\' from a function or sourced script', io);
    return 2;
  }
  let code = sh.lastStatus;
  if (argv[1] !== undefined) {
    if (!/^-?[0-9]+$/.test(argv[1])) {
      await sh.err(`return: ${argv[1]}: numeric argument required`, io);
      code = 2;
    } else code = ((Number(argv[1]) % 256) + 256) % 256;
  }
  throw new ReturnSignal(code);
};

function loopB(kind: 'break' | 'continue'): Builtin {
  return async (sh, argv, io) => {
    const n = argv[1] === undefined ? 1 : Number(argv[1]);
    if (!Number.isInteger(n) || n < 1) {
      await sh.err(`${kind}: ${argv[1]}: loop count out of range`, io);
      return 1;
    }
    throw new LoopSignal(kind, n);
  };
}

const source: Builtin = async (sh, argv, io) => {
  const file = argv[1];
  if (file === undefined) {
    await sh.err(`${argv[0]}: filename argument required`, io);
    await sh.err(`${argv[0]}: usage: ${argv[0]} filename [arguments]`, io);
    return 2;
  }
  let path = sh.abs(file);
  if (!file.includes('/')) {
    const found = sh.findInPath(file);
    if (found && sh.vfs.tryLookup(found)?.type === 'file') path = found;
  }
  let content: string;
  try {
    const n = sh.vfs.lookup(path);
    if (n.type === 'dir') {
      await sh.err(`${file}: is a directory`, io);
      return 1;
    }
    content = sh.vfs.readFile(path, sh.user);
  } catch (e) {
    if (e instanceof FsError) {
      await sh.err(`${file}: ${e.message}`, io);
      return 1;
    }
    throw e;
  }
  const savedPos = sh.positional;
  const savedArgv0 = sh.argv0;
  const savedMsg = sh.msgInteractive;
  if (argv.length > 2) sh.positional = argv.slice(2);
  const prevSourcing = (sh as any).sourcing;
  (sh as any).sourcing = true;
  const savedLine = sh.line;
  let st = 0;
  try {
    const { Parser, ParseError } = await import('./parser');
    const p = new Parser(content, {});
    if (!sh.msgInteractive) sh.argv0 = file;
    sh.msgInteractive = false;
    sh.argv0 = file;
    for (;;) {
      let list;
      try {
        list = p.nextCommand();
      } catch (e) {
        if (e instanceof ParseError) {
          sh.line = e.line;
          for (const l of e.lines) await sh.err(l, io);
          st = 2;
          break;
        }
        throw e;
      }
      if (!list) break;
      st = await sh.execList(list);
    }
  } catch (e) {
    if (e instanceof ReturnSignal) st = e.code;
    else throw e;
  } finally {
    (sh as any).sourcing = prevSourcing;
    if (argv.length > 2) sh.positional = savedPos;
    sh.argv0 = savedArgv0;
    sh.msgInteractive = savedMsg;
    sh.line = savedLine;
  }
  return st;
};

const evalB: Builtin = async (sh, argv) => {
  const src = argv.slice(1).join(' ');
  if (!src.trim()) return 0;
  return sh.evalString(src);
};

// ---------------------------------------------------------------- set / trap / kill
const OPT_NAMES: Record<string, keyof Shell['opts']> = { e: 'errexit', u: 'nounset', x: 'xtrace', f: 'noglob', C: 'noclobber' };

const setB: Builtin = async (sh, argv, io) => {
  if (argv.length === 1) {
    const names = [...sh.vars.keys()].sort();
    for (const n of names) {
      const v = sh.vars.get(n)!;
      if (v.kind === 's' && v.s !== undefined) await out(io, `${n}=${shellQuote(v.s)}\n`);
      else if (v.kind !== 's') await out(io, declLine(n, v).replace(/^declare -\w+ /, '') + '\n');
    }
    for (const [, f] of sh.funcs) await out(io, f.src + '\n');
    return 0;
  }
  let i = 1;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      sh.positional = argv.slice(i + 1);
      return 0;
    }
    if (a === '-o' || a === '+o') {
      const name = argv[++i];
      if (name === undefined) {
        for (const [k, v] of Object.entries(sh.opts)) await out(io, a === '-o' ? `${k.padEnd(15)}\t${v ? 'on' : 'off'}\n` : `set ${v ? '-o' : '+o'} ${k}\n`);
        continue;
      }
      if (!(name in sh.opts)) {
        await sh.err(`set: ${name}: invalid option name`, io);
        return 1;
      }
      (sh.opts as any)[name] = a === '-o';
      continue;
    }
    if (/^[-+][euxfCvbhmBHT]+$/.test(a)) {
      for (const f of a.slice(1)) {
        const k = OPT_NAMES[f];
        if (k) (sh.opts as any)[k] = a[0] === '-';
      }
      continue;
    }
    if (a === '-' || a === '+') {
      i++;
      break;
    }
    if (/^[-+]/.test(a)) {
      await sh.err(`set: ${a}: invalid option`, io);
      return 2;
    }
    break;
  }
  if (i < argv.length) sh.positional = argv.slice(i);
  return 0;
};

function sigName(s: string): string | null {
  if (/^[0-9]+$/.test(s)) {
    const n = Number(s);
    if (n === 0) return 'EXIT';
    return SIGNAL_NAMES[n] ?? null;
  }
  const u = s.toUpperCase().replace(/^SIG/, '');
  if (u === 'EXIT' || u === 'ERR' || u === 'DEBUG' || u === 'RETURN') return u;
  return u in SIGNALS ? u : null;
}

const trap: Builtin = async (sh, argv, io) => {
  let args = argv.slice(1);
  if (args[0] === '--') args = args.slice(1);
  const show = async (names?: string[]) => {
    for (const [k, v] of sh.traps) {
      if (names && !names.includes(k)) continue;
      await out(io, `trap -- ${shellQuote(v) === v && v !== '' ? `'${v}'` : `'${v.replace(/'/g, "'\\''")}'`} ${k === 'EXIT' || k === 'ERR' || k === 'DEBUG' || k === 'RETURN' ? k : 'SIG' + k}\n`);
    }
  };
  if (!args.length || args[0] === '-p') {
    await show(args.length > 1 ? args.slice(1).map((s) => sigName(s) ?? s) : undefined);
    return 0;
  }
  if (args[0] === '-l') {
    const list = Object.entries(SIGNALS).sort((a, b) => a[1] - b[1]).map(([k, v]) => `${String(v).padStart(2)}) SIG${k}`);
    await out(io, list.join('\t') + '\n');
    return 0;
  }
  let action: string | null = args[0];
  let sigs = args.slice(1);
  if (sigName(args[0]) && args.length === 1) {
    action = null;
    sigs = args;
  } else if (args[0] === '-') action = null;
  let st = 0;
  for (const s of sigs) {
    const n = sigName(s);
    if (!n) {
      await sh.err(`trap: ${s}: invalid signal specification`, io);
      st = 1;
      continue;
    }
    if (action === null) {
      sh.traps.delete(n);
      sh.ignored.delete(n);
    } else sh.traps.set(n, action);
  }
  return st;
};

const kill: Builtin = async (sh, argv, io) => {
  let sig = 'TERM';
  let i = 1;
  if (argv[1] === '-l' || argv[1] === '-L') {
    if (argv[2]) {
      const n = Number(argv[2]);
      await out(io, (SIGNAL_NAMES[n > 128 ? n - 128 : n] ?? '?') + '\n');
      return 0;
    }
    await out(io, Object.entries(SIGNALS).sort((a, b) => a[1] - b[1]).map(([k, v]) => `${String(v).padStart(2)}) SIG${k}`).join('\t') + '\n');
    return 0;
  }
  if (argv[1] === '-s' || argv[1] === '-n') {
    const n = sigName(argv[2] ?? '');
    if (!n) {
      await sh.err(`kill: ${argv[2]}: invalid signal specification`, io);
      return 1;
    }
    sig = n;
    i = 3;
  } else if (argv[1]?.startsWith('-') && argv[1] !== '--') {
    const n = sigName(argv[1].slice(1));
    if (!n) {
      await sh.err(`kill: ${argv[1].slice(1)}: invalid signal specification`, io);
      return 1;
    }
    sig = n;
    i = 2;
  }
  if (argv[i] === '--') i++;
  if (i >= argv.length) {
    await sh.err('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]', io);
    return 2;
  }
  let st = 0;
  for (const t of argv.slice(i)) {
    let proc;
    if (t.startsWith('%')) {
      const job = sh.jobs.find((j) => String(j.id) === t.slice(1) || (t === '%%' || t === '%+') && j === sh.jobs[sh.jobs.length - 1]);
      proc = job?.proc;
      if (!proc) {
        await sh.err(`kill: ${t}: no such job`, io);
        st = 1;
        continue;
      }
    } else {
      if (!/^-?[0-9]+$/.test(t)) {
        await sh.err(`kill: ${t}: arguments must be process or job IDs`, io);
        st = 1;
        continue;
      }
      proc = sh.machine.procs.get(Number(t));
      if (!proc && Number(t) === sh.rootPid()) proc = sh.proc;
    }
    if (!proc) {
      await sh.err(`kill: (${t}) - No such process`, io);
      st = 1;
      continue;
    }
    if (proc.user !== sh.user.name && sh.user.uid !== 0) {
      await sh.err(`kill: (${t}) - Operation not permitted`, io);
      st = 1;
      continue;
    }
    proc.deliver(sig);
  }
  await sh.checkpoint();
  return st;
};

const wait: Builtin = async (sh, argv) => {
  const targets = argv.slice(1);
  let st = 0;
  if (!targets.length) {
    for (const j of [...sh.jobs]) st = await j.promise;
    sh.jobs = [];
    return 0;
  }
  for (const t of targets) {
    const j = sh.jobs.find((x) => String(x.proc.pid) === t || '%' + x.id === t);
    if (!j) {
      await sh.err(`wait: pid ${t} is not a child of this shell`);
      st = 127;
      continue;
    }
    st = await j.promise;
    sh.jobs = sh.jobs.filter((x) => x !== j);
  }
  return st;
};

const jobs: Builtin = async (sh, _argv, io) => {
  for (const j of sh.jobs) {
    await out(io, `[${j.id}]${j === sh.jobs[sh.jobs.length - 1] ? '+' : '-'}  ${j.proc.done ? 'Done' : 'Running'}                 ${j.cmd}\n`);
  }
  sh.jobs = sh.jobs.filter((j) => !j.proc.done);
  return 0;
};

// ---------------------------------------------------------------- test
async function testImpl(sh: Shell, args: string[], io: IO, name: string): Promise<number> {
  const err = async (m: string) => {
    await sh.err(`${name}: ${m}`, io);
    return 2;
  };
  const UN = new Set(['-a', '-b', '-c', '-d', '-e', '-f', '-g', '-h', '-k', '-p', '-r', '-s', '-t', '-u', '-w', '-x', '-O', '-G', '-L', '-S', '-N', '-z', '-n', '-v', '-R', '-o']);
  const BIN = new Set(['=', '==', '!=', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef']);
  let pos = 0;
  const bin = (a: string, op: string, b: string): boolean => sh.binaryTest(op, a, b, false);
  const primary = (): boolean => {
    const a = args[pos];
    if (a === '!') {
      pos++;
      return !primary();
    }
    if (a === '(') {
      pos++;
      const r = orE();
      if (args[pos] !== ')') throw new ShellError(`${name}: \`)' expected`, false, 2);
      pos++;
      return r;
    }
    if (pos + 2 < args.length + 1 && BIN.has(args[pos + 1] ?? '') && pos + 2 < args.length) {
      const r = bin(a, args[pos + 1], args[pos + 2]);
      pos += 3;
      return r;
    }
    if (UN.has(a) && pos + 1 < args.length) {
      pos += 2;
      if (a === '-t') return sh.unaryTest('-t', args[pos - 1]);
      return sh.unaryTest(a, args[pos - 1]);
    }
    if (UN.has(a) && pos + 1 >= args.length) {
      pos++;
      return true; // un solo argumento: no vacío
    }
    if (a !== undefined && a.startsWith('-') && a.length > 1 && pos + 1 < args.length && !BIN.has(args[pos + 1])) {
      throw new ShellError(`${name}: ${a}: unary operator expected`, false, 2);
    }
    pos++;
    return a !== undefined && a !== '';
  };
  const andE = (): boolean => {
    let r = primary();
    while (args[pos] === '-a') {
      pos++;
      const b = primary();
      r = r && b;
    }
    return r;
  };
  const orE = (): boolean => {
    let r = andE();
    while (args[pos] === '-o') {
      pos++;
      const b = andE();
      r = r || b;
    }
    return r;
  };
  try {
    const n = args.length;
    if (n === 0) return 1;
    if (n === 1) return args[0] !== '' ? 0 : 1;
    if (n === 2) {
      if (args[0] === '!') return args[1] !== '' ? 1 : 0;
      if (UN.has(args[0])) return sh.unaryTest(args[0], args[1]) ? 0 : 1;
      return err(`${args[0]}: unary operator expected`);
    }
    if (n === 3) {
      if (BIN.has(args[1])) return bin(args[0], args[1], args[2]) ? 0 : 1;
      if (args[0] === '!') return (await testImpl(sh, args.slice(1), io, name)) === 0 ? 1 : 0;
      if (args[0] === '(' && args[2] === ')') return args[1] !== '' ? 0 : 1;
      if (args[1] === '-a' || args[1] === '-o') {
        const r = args[1] === '-a' ? args[0] !== '' && args[2] !== '' : args[0] !== '' || args[2] !== '';
        return r ? 0 : 1;
      }
      return err(`${args[1]}: binary operator expected`);
    }
    if (n === 4 && args[0] === '!') {
      const r = await testImpl(sh, args.slice(1), io, name);
      return r === 2 ? 2 : r === 0 ? 1 : 0;
    }
    const r = orE();
    if (pos < args.length) return err('too many arguments');
    return r ? 0 : 1;
  } catch (e) {
    if (e instanceof ShellError) return err(e.message);
    if (e instanceof ArithError) return err(e.message);
    throw e;
  }
}

const testB: Builtin = async (sh, argv, io) => testImpl(sh, argv.slice(1), io, 'test');
const bracketB: Builtin = async (sh, argv, io) => {
  if (argv[argv.length - 1] !== ']') {
    await sh.err("[: missing `]'", io);
    return 2;
  }
  return testImpl(sh, argv.slice(1, -1), io, '[');
};

// ---------------------------------------------------------------- type / command
async function describe(sh: Shell, name: string, mode: 'type' | 't' | 'v' | 'V' | 'p'): Promise<string | null> {
  if (sh.aliases.has(name)) {
    if (mode === 't') return 'alias';
    if (mode === 'v') return `alias ${name}='${sh.aliases.get(name)}'`;
    return `${name} is aliased to \`${sh.aliases.get(name)}'`;
  }
  if (KEYWORDS.has(name)) {
    if (mode === 't') return 'keyword';
    if (mode === 'v') return name;
    return `${name} is a shell keyword`;
  }
  const f = sh.funcs.get(name);
  if (f) {
    if (mode === 't') return 'function';
    if (mode === 'v') return name;
    return `${name} is a function\n${f.src}`;
  }
  if (BUILTINS[name]) {
    if (mode === 't') return 'builtin';
    if (mode === 'v') return name;
    return `${name} is a shell builtin`;
  }
  const p = sh.findInPath(name);
  if (p && sh.vfs.tryLookup(p)) {
    if (mode === 't') return 'file';
    if (mode === 'v' || mode === 'p') return p;
    return `${name} is ${p}`;
  }
  return null;
}

const typeB: Builtin = async (sh, argv, io) => {
  let mode: 'type' | 't' | 'p' = 'type';
  let i = 1;
  for (; i < argv.length && argv[i].startsWith('-'); i++) {
    if (argv[i].includes('t')) mode = 't';
    if (argv[i].includes('p') || argv[i].includes('P')) mode = 'p';
  }
  let st = 0;
  for (const n of argv.slice(i)) {
    const d = await describe(sh, n, mode);
    if (d === null) {
      if (mode === 'type') await sh.err(`type: ${n}: not found`, io);
      st = 1;
    } else await out(io, d + '\n');
  }
  return st;
};

const commandB: Builtin = async (sh, argv, io) => {
  let i = 1;
  let mode: 'v' | 'V' | null = null;
  for (; i < argv.length && argv[i].startsWith('-') && argv[i] !== '-'; i++) {
    if (argv[i] === '--') {
      i++;
      break;
    }
    if (argv[i].includes('v')) mode = 'v';
    if (argv[i].includes('V')) mode = 'V';
  }
  const rest = argv.slice(i);
  if (!rest.length) return 0;
  if (mode) {
    let st = 0;
    for (const n of rest) {
      const d = await describe(sh, n, mode === 'v' ? 'v' : 'type');
      if (d === null) {
        if (mode === 'V') await sh.err(`command: ${n}: not found`, io);
        st = 1;
      } else await out(io, d + '\n');
    }
    return st;
  }
  const bi = BUILTINS[rest[0]];
  if (bi) return bi(sh, rest, io, null);
  return sh.runExternal(rest, new Map());
};

// ---------------------------------------------------------------- otros
const history: Builtin = async (sh, argv, io) => {
  if (argv[1] === '-c') {
    sh.host.history.length = 0;
    return 0;
  }
  const h = sh.host.history;
  const n = argv[1] && /^[0-9]+$/.test(argv[1]) ? Number(argv[1]) : h.length;
  const start = Math.max(0, h.length - n);
  let s = '';
  for (let i = start; i < h.length; i++) s += `${String(i + 1).padStart(5)}  ${h[i]}\n`;
  await out(io, s);
  return 0;
};

const alias: Builtin = async (sh, argv, io) => {
  if (argv.length === 1 || argv[1] === '-p') {
    for (const [k, v] of [...sh.aliases].sort()) await out(io, `alias ${k}='${v.replace(/'/g, "'\\''")}'\n`);
    return 0;
  }
  let st = 0;
  for (const a of argv.slice(1)) {
    const m = /^([^=]+)=([\s\S]*)$/.exec(a);
    if (m) sh.aliases.set(m[1], m[2]);
    else if (sh.aliases.has(a)) await out(io, `alias ${a}='${sh.aliases.get(a)}'\n`);
    else {
      await sh.err(`alias: ${a}: not found`, io);
      st = 1;
    }
  }
  return st;
};

const unalias: Builtin = async (sh, argv, io) => {
  if (argv[1] === '-a') {
    sh.aliases.clear();
    return 0;
  }
  let st = 0;
  for (const a of argv.slice(1)) {
    if (!sh.aliases.delete(a)) {
      await sh.err(`unalias: ${a}: not found`, io);
      st = 1;
    }
  }
  return st;
};

const getopts: Builtin = async (sh, argv, io) => {
  const optstring = argv[1];
  const name = argv[2];
  if (optstring === undefined || name === undefined) {
    await sh.err('getopts: usage: getopts optstring name [arg ...]', io);
    return 2;
  }
  const args = argv.length > 3 ? argv.slice(3) : sh.positional;
  const silent = optstring.startsWith(':');
  let optind = Number(sh.getScalar('OPTIND') ?? '1') || 1;
  let sub = Number((sh as any).getoptsSub ?? 0);
  if ((sh as any).getoptsLast !== optind) sub = 0;
  const arg = args[optind - 1];
  const done = () => {
    sh.setScalar(name, '?');
    (sh as any).getoptsSub = 0;
    return 1;
  };
  if (arg === undefined || !arg.startsWith('-') || arg === '-') return done();
  if (arg === '--') {
    sh.setScalar('OPTIND', String(optind + 1));
    return done();
  }
  if (sub === 0) sub = 1;
  const ch = arg[sub];
  const idx = optstring.replace(/^:/, '').indexOf(ch);
  const spec = optstring.replace(/^:/, '');
  const advance = () => {
    if (sub + 1 >= arg.length) {
      optind++;
      sub = 0;
    } else sub++;
  };
  if (idx < 0 || ch === ':') {
    advance();
    if (silent) {
      sh.setScalar(name, '?');
      sh.setScalar('OPTARG', ch);
    } else {
      await io.stderr.write(`${sh.argv0}: illegal option -- ${ch}\n`);
      sh.setScalar(name, '?');
      sh.unsetVar('OPTARG');
    }
  } else if (spec[idx + 1] === ':') {
    if (sub + 1 < arg.length) {
      sh.setScalar('OPTARG', arg.slice(sub + 1));
      optind++;
      sub = 0;
    } else if (args[optind] !== undefined) {
      sh.setScalar('OPTARG', args[optind]);
      optind += 2;
      sub = 0;
    } else {
      optind++;
      sub = 0;
      if (silent) {
        sh.setScalar(name, ':');
        sh.setScalar('OPTARG', ch);
      } else {
        await io.stderr.write(`${sh.argv0}: option requires an argument -- ${ch}\n`);
        sh.setScalar(name, '?');
      }
      sh.setScalar('OPTIND', String(optind));
      (sh as any).getoptsSub = sub;
      (sh as any).getoptsLast = optind;
      return 0;
    }
    sh.setScalar(name, ch);
  } else {
    advance();
    sh.setScalar(name, ch);
    sh.unsetVar('OPTARG');
  }
  sh.setScalar('OPTIND', String(optind));
  (sh as any).getoptsSub = sub;
  (sh as any).getoptsLast = optind;
  return 0;
};

const mapfile: Builtin = async (sh, argv, io) => {
  let i = 1;
  let trim = false;
  let delim = '\n';
  let fd: number | undefined;
  for (; i < argv.length && argv[i].startsWith('-'); i++) {
    if (argv[i] === '-t') trim = true;
    else if (argv[i] === '-d') delim = argv[++i] || '\0';
    else if (argv[i] === '-u') fd = Number(argv[++i]);
  }
  const name = argv[i] ?? 'MAPFILE';
  const inp = fd !== undefined && isIn(sh.fds[fd]) ? (sh.fds[fd] as In) : io.stdin;
  const items: { value: string }[] = [];
  for (;;) {
    const r = await inp.readUntil(delim);
    if (!r) break;
    items.push({ value: trim || !r.gotDelim ? r.text : r.text + delim });
  }
  sh.setArray(name, items);
  return 0;
};

const help: Builtin = async (sh, argv, io) => {
  if (argv.length === 1) {
    await out(io, HELP_LIST);
    return 0;
  }
  let st = 0;
  for (const n of argv.slice(1)) {
    const t = helpText(n);
    if (!t) {
      await sh.err(`help: no help topics match \`${n}'.  Try \`help help' or \`man -k ${n}' or \`info ${n}'.`, io);
      st = 1;
    } else await out(io, t);
  }
  return st;
};

const execB: Builtin = async (sh, argv) => {
  if (argv.length === 1) return 0; // las redirecciones ya se aplicaron de forma permanente (ver dispatch)
  const st = await sh.runExternal(argv.slice(1), new Map());
  throw new ExitSignal(st);
};

const umask: Builtin = async (_sh, argv, io) => {
  if (argv.length === 1) await out(io, '0022\n');
  return 0;
};

const timesB: Builtin = async (_sh, _argv, io) => {
  await out(io, '0m0.010s 0m0.004s\n0m0.000s 0m0.000s\n');
  return 0;
};

const shopt: Builtin = async () => 0;
const hash: Builtin = async () => 0;
const trueB: Builtin = async () => 0;
const falseB: Builtin = async () => 1;

export const BUILTINS: Record<string, Builtin> = {
  echo,
  printf: printfBuiltin,
  read,
  cd,
  pwd,
  declare: makeDeclare('declare'),
  typeset: makeDeclare('declare'),
  local: makeDeclare('local'),
  export: makeDeclare('export'),
  readonly: makeDeclare('readonly'),
  unset,
  shift,
  let: letB,
  exit: exitB,
  logout: exitB,
  return: returnB,
  break: loopB('break'),
  continue: loopB('continue'),
  source,
  '.': source,
  eval: evalB,
  set: setB,
  trap,
  kill,
  wait,
  jobs,
  test: testB,
  '[': bracketB,
  type: typeB,
  command: commandB,
  history,
  alias,
  unalias,
  getopts,
  mapfile,
  readarray: mapfile,
  help,
  exec: execB,
  umask,
  times: timesB,
  shopt,
  hash,
  true: trueB,
  false: falseB,
  ':': trueB,
};

// util para otros módulos
export { normalize, joinPath, cloneVar };
