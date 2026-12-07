// Intérprete asíncrono de Bash sobre el VFS.

import type { AndOr, Assign, Command, Compound, CondExpr, FuncDef, List, Pipeline, Redir, SimpleCmd, Word } from './ast';
import { ParseError, Parser } from './parser';
import { ArithError, evalArith } from './arith';
import { In, Out, Pipe, Capture, SigPipe, NullOut, type TtyInput } from './streams';
import { VFS, FsError, normalize, joinPath, type User, type VNode, now } from '../vfs/vfs';
import { expandWords, expandString, expandPattern, expandRegex, expandArithWord, brace } from './expand';
import { matchGlob } from './pattern';
import { BUILTINS, SPECIAL_BUILTINS } from './builtins';
import type { CommandImpl } from '../commands/types';
import { shellQuote } from './printf';

// ---------------------------------------------------------------- señales de control
export class ExitSignal {
  constructor(public code: number) {}
}
export class ReturnSignal {
  constructor(public code: number) {}
}
export class LoopSignal {
  constructor(public kind: 'break' | 'continue', public n: number) {}
}
export class KilledSignal {
  constructor(public sig: string, public code: number) {}
}
/** Error de expansión (mensaje ya formateado). fatal = sale si no es interactivo. */
export class ShellError extends Error {
  constructor(msg: string, public fatal = false, public status = 1) {
    super(msg);
  }
}

export const SIGNALS: Record<string, number> = { HUP: 1, INT: 2, QUIT: 3, KILL: 9, TERM: 15, USR1: 10, USR2: 12, PIPE: 13, ALRM: 14, STOP: 19, TSTP: 20, CONT: 18, CHLD: 17 };
export const SIGNAL_NAMES: Record<number, string> = Object.fromEntries(Object.entries(SIGNALS).map(([k, v]) => [v, k]));

export interface Var {
  kind: 's' | 'a' | 'A';
  s?: string;
  a?: Map<number, string>;
  A?: Map<string, string>;
  exported?: boolean;
  readonly?: boolean;
  integer?: boolean;
  upper?: boolean;
  lower?: boolean;
  nameref?: boolean;
}

export function cloneVar(v: Var): Var {
  return { ...v, a: v.a ? new Map(v.a) : undefined, A: v.A ? new Map(v.A) : undefined };
}

// ---------------------------------------------------------------- procesos
let nextPid = 2400;
export class Proc {
  pid = nextPid++;
  pending: string[] = [];
  wakers = new Set<() => void>();
  done = false;
  exitCode = 0;
  killedBy?: string;
  finished: Promise<number>;
  resolveFinished!: (n: number) => void;
  constructor(public name: string, public args: string[], public user: string, public parent?: Proc) {
    this.finished = new Promise((r) => (this.resolveFinished = r));
  }
  deliver(sig: string) {
    this.pending.push(sig);
    for (const w of [...this.wakers]) w();
  }
}

export interface TerminalHooks {
  openEditor?(path: string, content: string, opts?: { readonly?: boolean }): Promise<string | null>;
  clear?(): void;
  cols?(): number;
  rows?(): number;
}

export interface HostEvent {
  type: 'error' | 'command' | 'cd' | 'rm' | 'exit' | 'notice';
  text?: string;
  argv?: string[];
}

/** Una "máquina" con su VFS, usuarios y tabla de procesos. */
export class Machine {
  procs = new Map<number, Proc>();
  commands: Record<string, CommandImpl> = {};
  db?: unknown;
  extra: Record<string, unknown> = {};
  constructor(public hostname: string, public vfs: VFS, public users: Record<string, User>, public ip = '127.0.0.1') {}
}

/** Contexto compartido por todos los shells de una sesión de terminal. */
export class Host {
  fg = new Set<Proc>();
  history: string[] = [];
  speed = 1; // multiplicador para sleep (lecciones aceleradas)
  startTime = now();
  events: HostEvent[] = [];
  listeners = new Set<(e: HostEvent) => void>();
  terminal: TerminalHooks = {};
  world?: any;
  constructor(public tty: TtyInput | null, public ttyOut: Out | null) {}
  emit(e: HostEvent) {
    this.events.push(e);
    if (this.events.length > 500) this.events.shift();
    for (const l of this.listeners) l(e);
  }
  interrupt(sig = 'INT') {
    for (const p of this.fg) p.deliver(sig);
  }
}

export type Fd = In | Out;
export function isIn(f: Fd | undefined | null): f is In {
  return f instanceof In;
}

export interface IO {
  stdin: In;
  stdout: Out;
  stderr: Out;
}

// ---------------------------------------------------------------- archivo como salida
export class FileOut implements Out {
  constructor(public node: VNode) {}
  write(s: string) {
    this.node.content = (this.node.content ?? '') + s;
    this.node.mtime = now();
  }
}

const DEFAULT_IFS = ' \t\n';

export interface ShellOpts {
  machine: Machine;
  host: Host;
  user: User;
  cwd?: string;
  env?: Map<string, string>;
  argv0?: string;
  args?: string[];
  interactive?: boolean;
  parentProc?: Proc;
  procName?: string;
  proc?: Proc;
}

export class Shell {
  machine: Machine;
  host: Host;
  user: User;
  vars = new Map<string, Var>();
  frames: Map<string, Var | undefined>[] = [];
  funcs = new Map<string, FuncDef>();
  aliases = new Map<string, string>();
  cwd: string;
  positional: string[] = [];
  argv0 = 'bash';
  opts = { errexit: false, nounset: false, xtrace: false, pipefail: false, noglob: false, noclobber: false };
  traps = new Map<string, string>();
  ignored = new Set<string>(); // señales heredadas como ignoradas
  lastStatus = 0;
  lastBg = 0;
  fds: (Fd | undefined)[] = [];
  interactive: boolean;
  msgInteractive: boolean; // formato de mensajes "bash: ..." vs "script: line N: ..."
  line = 0;
  proc: Proc;
  funcDepth = 0;
  funcNames: string[] = [];
  errexitOff = 0;
  inTrap = false;
  jobs: { id: number; proc: Proc; cmd: string; promise: Promise<number> }[] = [];
  randomState = (now() & 0x7fff) || 1;
  secondsBase: number;
  pipestatus: number[] = [0];
  lastCmdSubStatus: number | null = null;
  steps = 0;
  remote?: { exitMessage?: string };

  constructor(o: ShellOpts) {
    this.machine = o.machine;
    this.host = o.host;
    this.user = o.user;
    this.cwd = o.cwd ?? o.user.home;
    this.interactive = !!o.interactive;
    this.msgInteractive = this.interactive;
    this.argv0 = o.argv0 ?? 'bash';
    this.positional = o.args ?? [];
    this.proc = o.proc ?? new Proc(o.procName ?? 'bash', [this.argv0, ...this.positional], o.user.name, o.parentProc);
    this.pid0 = this.proc.pid;
    this.machine.procs.set(this.proc.pid, this.proc);
    this.secondsBase = now();
    if (o.env) for (const [k, v] of o.env) this.vars.set(k, { kind: 's', s: v, exported: true });
    const defaults: Record<string, string> = {
      IFS: DEFAULT_IFS,
      PS2: '> ',
      PS4: '+ ',
      OPTIND: '1',
      BASH: '/bin/bash',
      BASH_VERSION: '5.2.21(1)-release',
      HOSTNAME: this.machine.hostname,
      UID: String(o.user.uid),
      EUID: String(o.user.uid),
      PPID: String(o.parentProc?.pid ?? 1),
    };
    for (const [k, v] of Object.entries(defaults)) if (!this.vars.has(k)) this.vars.set(k, { kind: 's', s: v });
    if (!this.vars.has('PWD')) this.vars.set('PWD', { kind: 's', s: this.cwd, exported: true });
    else this.vars.get('PWD')!.s = this.cwd;
  }

  get vfs(): VFS {
    return this.machine.vfs;
  }

  // ------------------------------------------------------------ subshell
  subshell(): Shell {
    const s = Object.create(Shell.prototype) as Shell;
    Object.assign(s, this);
    s.vars = new Map();
    for (const [k, v] of this.vars) s.vars.set(k, cloneVar(v));
    s.frames = this.frames.map((f) => new Map(f));
    s.funcs = new Map(this.funcs);
    s.aliases = new Map(this.aliases);
    s.positional = [...this.positional];
    s.opts = { ...this.opts };
    s.traps = new Map();
    s.ignored = new Set(this.ignored);
    for (const [k, v] of this.traps) if (v === '') s.ignored.add(k);
    s.fds = [...this.fds];
    s.interactive = false;
    s.jobs = [];
    s.funcNames = [...this.funcNames];
    s.proc = new Proc('bash', ['bash'], this.user.name, this.proc);
    this.machine.procs.set(s.proc.pid, s.proc);
    if (this.host.fg.has(this.proc)) this.host.fg.add(s.proc);
    return s;
  }

  endProc(p: Proc, code: number) {
    p.done = true;
    p.exitCode = code;
    this.host.fg.delete(p);
    this.machine.procs.delete(p.pid);
    p.resolveFinished(code);
  }

  // ------------------------------------------------------------ mensajes
  errPrefix(): string {
    if (this.msgInteractive) return 'bash: ';
    return `${this.argv0}: line ${this.line}: `;
  }

  async err(msg: string, io?: IO) {
    const e = io?.stderr ?? this.stderr();
    this.host.emit({ type: 'error', text: msg });
    await e.write(this.errPrefix() + msg + '\n');
  }

  stdin(): In {
    const f = this.fds[0];
    return isIn(f) ? f : In.empty();
  }
  stdout(): Out {
    const f = this.fds[1];
    return f && !isIn(f) ? f : NullOut;
  }
  stderr(): Out {
    const f = this.fds[2];
    return f && !isIn(f) ? f : NullOut;
  }
  io(): IO {
    return { stdin: this.stdin(), stdout: this.stdout(), stderr: this.stderr() };
  }

  // ------------------------------------------------------------ variables
  resolveName(name: string, depth = 0): string {
    const v = this.vars.get(name);
    if (v?.nameref && v.s && depth < 10) {
      const target = v.s.replace(/\[.*$/, '');
      return this.resolveName(target, depth + 1);
    }
    return name;
  }

  getVar(name: string): Var | undefined {
    return this.vars.get(this.resolveName(name));
  }

  special(name: string): string | undefined {
    switch (name) {
      case '?': return String(this.lastStatus);
      case '#': return String(this.positional.length);
      case '$': return String(this.rootPid());
      case '!': return this.lastBg ? String(this.lastBg) : undefined;
      case '0': return this.argv0;
      case '-': {
        let f = 'hB';
        if (this.opts.errexit) f += 'e';
        if (this.opts.nounset) f += 'u';
        if (this.opts.xtrace) f += 'x';
        if (this.interactive) f += 'i';
        return f;
      }
      case '@': case '*': return this.positional.join(name === '*' ? this.ifs().charAt(0) : ' ');
      case 'RANDOM': {
        this.randomState = (this.randomState * 1103515245 + 12345) & 0x7fffffff;
        return String((this.randomState >> 16) & 0x7fff);
      }
      case 'SECONDS': return String(Math.floor((now() - this.secondsBase) / 1000) + (this.vars.get('SECONDS')?.s ? Number(this.vars.get('SECONDS')!.s) || 0 : 0));
      case 'LINENO': return String(this.line);
      case 'BASHPID': return String(this.proc.pid);
      case 'EPOCHSECONDS': return String(Math.floor(now() / 1000));
    }
    if (/^[1-9][0-9]*$/.test(name)) return this.positional[Number(name) - 1];
    return undefined;
  }

  pid0 = 0;
  rootPid(): number {
    return this.pid0;
  }

  /** Mensaje que bash imprime cuando un hijo en primer plano muere por una señal. */
  async reportKilled(p: Proc, argv: string[]) {
    const sig = p.killedBy;
    if (!sig || sig === 'INT' || sig === 'PIPE' || this.interactive) return;
    const NAMES: Record<string, string> = { TERM: 'Terminated', HUP: 'Hangup', KILL: 'Killed', QUIT: 'Quit', USR1: 'User defined signal 1', USR2: 'User defined signal 2', ALRM: 'Alarm clock' };
    const n = NAMES[sig] ?? sig;
    if (sig === 'TERM') await this.stderr().write(n + '\n');
    else await this.stderr().write(`${this.errPrefix()}${String(p.pid).padStart(5)} ${n.padEnd(24)}${argv.map(quoteForTrace).join(' ')}\n`);
  }

  /** Valor escalar de una variable (o elemento 0 de un arreglo). undefined = no existe. */
  getScalar(name: string): string | undefined {
    const sp = this.special(name);
    if (sp !== undefined || /^[0-9@*#?$!\-]$|^[1-9][0-9]*$/.test(name) || ['RANDOM', 'SECONDS', 'LINENO', 'BASHPID', 'EPOCHSECONDS'].includes(name)) return sp;
    if (name === 'PIPESTATUS') return String(this.pipestatus[0]);
    if (name === 'FUNCNAME') return this.funcNames[this.funcNames.length - 1];
    const v = this.getVar(name);
    if (!v) return undefined;
    if (v.kind === 's') return v.s;
    if (v.kind === 'a') return v.a!.get(0);
    return v.A!.get('0');
  }

  ifs(): string {
    const v = this.vars.get('IFS');
    return v ? v.s ?? '' : DEFAULT_IFS;
  }

  arrayValues(name: string): string[] {
    if (name === 'PIPESTATUS') return this.pipestatus.map(String);
    if (name === 'FUNCNAME') return [...this.funcNames].reverse();
    if (name === 'BASH_REMATCH' && !this.vars.get('BASH_REMATCH')) return [];
    const v = this.getVar(name);
    if (!v) return [];
    if (v.kind === 's') return v.s === undefined ? [] : [v.s];
    if (v.kind === 'a') return [...v.a!.keys()].sort((x, y) => x - y).map((k) => v.a!.get(k)!);
    return [...v.A!.values()];
  }

  arrayKeys(name: string): string[] {
    if (name === 'PIPESTATUS') return this.pipestatus.map((_, i) => String(i));
    const v = this.getVar(name);
    if (!v) return [];
    if (v.kind === 's') return v.s === undefined ? [] : ['0'];
    if (v.kind === 'a') return [...v.a!.keys()].sort((x, y) => x - y).map(String);
    return [...v.A!.keys()];
  }

  getElem(name: string, key: string): string | undefined {
    if (name === 'PIPESTATUS') return this.pipestatus[Number(key)]?.toString();
    if (name === 'FUNCNAME') return [...this.funcNames].reverse()[Number(key)];
    const v = this.getVar(name);
    if (!v) return undefined;
    if (v.kind === 'A') return v.A!.get(key);
    let i = Number(key);
    if (v.kind === 's') return i === 0 ? v.s : undefined;
    if (i < 0) {
      const keys = [...v.a!.keys()];
      const max = keys.length ? Math.max(...keys) : -1;
      i = max + 1 + i;
    }
    return v.a!.get(i);
  }

  isAssoc(name: string): boolean {
    return this.getVar(name)?.kind === 'A';
  }

  checkReadonly(name: string): void {
    const v = this.getVar(name);
    if (v?.readonly) throw new ShellError(`${name}: readonly variable`);
  }

  private transform(v: Var, value: string, name: string, append: boolean, old?: string): string {
    if (v.integer) {
      const n = this.arith(append ? `${old || 0}+(${value})` : value || '0');
      return String(n);
    }
    let r = append ? (old ?? '') + value : value;
    if (v.upper) r = r.toUpperCase();
    if (v.lower) r = r.toLowerCase();
    void name;
    return r;
  }

  setScalar(name: string, value: string, opts: { append?: boolean; export?: boolean } = {}) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new ShellError(`\`${name}': not a valid identifier`);
    const real = this.resolveName(name);
    this.checkReadonly(real);
    if (real === 'SECONDS') {
      this.secondsBase = now();
      this.vars.set('SECONDS', { kind: 's', s: value });
      return;
    }
    if (real === 'RANDOM') {
      this.randomState = Number(value) || 1;
      return;
    }
    let v = this.vars.get(real);
    if (!v) {
      v = { kind: 's' };
      this.vars.set(real, v);
    }
    if (v.kind === 's') {
      v.s = this.transform(v, value, real, !!opts.append, v.s);
    } else if (v.kind === 'a') {
      v.a!.set(0, this.transform(v, value, real, !!opts.append, v.a!.get(0)));
    } else {
      v.A!.set('0', this.transform(v, value, real, !!opts.append, v.A!.get('0')));
    }
    if (opts.export) v.exported = true;
    if (real === 'PWD') this.cwd = value;
  }

  setElem(name: string, key: string, value: string, append = false) {
    const real = this.resolveName(name);
    this.checkReadonly(real);
    let v = this.vars.get(real);
    if (!v) {
      v = { kind: 'a', a: new Map() };
      this.vars.set(real, v);
    }
    if (v.kind === 's') {
      const old = v.s;
      v.kind = 'a';
      v.a = new Map();
      if (old !== undefined) v.a.set(0, old);
      v.s = undefined;
    }
    if (v.kind === 'A') {
      v.A!.set(key, this.transform(v, value, real, append, v.A!.get(key)));
    } else {
      let i = this.arith(key);
      if (i < 0) {
        const keys = [...v.a!.keys()];
        const max = keys.length ? Math.max(...keys) : -1;
        i = max + 1 + i;
        if (i < 0) throw new ShellError(`${name}[${key}]: bad array subscript`);
      }
      v.a!.set(i, this.transform(v, value, real, append, v.a!.get(i)));
    }
  }

  setArray(name: string, items: { key?: string; value: string }[], append = false, assoc?: boolean) {
    const real = this.resolveName(name);
    this.checkReadonly(real);
    let v = this.vars.get(real);
    const isA = assoc ?? v?.kind === 'A';
    if (!v || !append || v.kind === 's') {
      const prev = v;
      v = { kind: isA ? 'A' : 'a', a: isA ? undefined : new Map(), A: isA ? new Map() : undefined, exported: prev?.exported, integer: prev?.integer };
      if (append && prev?.kind === 's' && prev.s !== undefined && !isA) v.a!.set(0, prev.s);
      this.vars.set(real, v);
    }
    if (v.kind === 'A') {
      for (const it of items) {
        if (it.key === undefined) throw new ShellError(`${name}: ${it.value}: must use subscript when assigning associative array`);
        v.A!.set(it.key, it.value);
      }
    } else {
      let next = v.a!.size ? Math.max(...v.a!.keys()) + 1 : 0;
      for (const it of items) {
        if (it.key !== undefined) next = this.arith(it.key);
        v.a!.set(next, this.transform(v, it.value, real, false));
        next++;
      }
    }
  }

  unsetVar(name: string) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\[(.*)\]$/.exec(name);
    if (m) {
      const v = this.getVar(m[1]);
      if (!v) return;
      if (v.readonly) throw new ShellError(`${m[1]}: cannot unset: readonly variable`);
      if (m[2] === '@' || m[2] === '*') {
        this.vars.delete(this.resolveName(m[1]));
        return;
      }
      if (v.kind === 'A') v.A!.delete(m[2]);
      else if (v.kind === 'a') v.a!.delete(this.arith(m[2]));
      else if (this.arith(m[2]) === 0) v.s = undefined;
      return;
    }
    const real = this.resolveName(name);
    const v = this.vars.get(real);
    if (v?.readonly) throw new ShellError(`${name}: cannot unset: readonly variable`);
    this.vars.delete(real);
    // si es local de una función, bash deja la variable "sin valor" en ese ámbito
  }

  declareLocal(name: string) {
    const frame = this.frames[this.frames.length - 1];
    if (!frame) throw new ShellError('local: can only be used in a function');
    if (!frame.has(name)) {
      const old = this.vars.get(name);
      frame.set(name, old ? cloneVar(old) : undefined);
      this.vars.delete(name);
    }
  }

  exportedEnv(extra?: Map<string, string>): Map<string, string> {
    const env = new Map<string, string>();
    for (const [k, v] of this.vars) {
      if (v.exported && v.kind === 's' && v.s !== undefined) env.set(k, v.s);
    }
    if (extra) for (const [k, v] of extra) env.set(k, v);
    return env;
  }

  arith(expr: string): number {
    return evalArith(expr, {
      get: (name, idx) => {
        if (idx !== undefined) return this.getElem(name, idx) ?? '';
        const v = this.getScalar(name);
        if (v === undefined && this.opts.nounset) throw new ShellError(`${name}: unbound variable`, true);
        return v ?? '';
      },
      set: (name, value, idx) => {
        if (idx !== undefined) this.setElem(name, this.isAssoc(name) ? idx : String(idx), String(value));
        else this.setScalar(name, String(value));
      },
      isAssoc: (name) => this.isAssoc(name),
    });
  }

  // ------------------------------------------------------------ rutas
  abs(p: string): string {
    if (p === '') return this.cwd;
    if (p.startsWith('/')) return normalize(p);
    return normalize(joinPath(this.cwd, p));
  }

  home(user?: string): string {
    if (!user) return this.getScalar('HOME') ?? this.user.home;
    const u = this.machine.users[user];
    return u ? u.home : '~' + user;
  }

  // ------------------------------------------------------------ señales
  async checkpoint() {
    if (++this.steps % 200 === 0) await new Promise((r) => setTimeout(r, 0));
    while (this.proc.pending.length) {
      const sig = this.proc.pending.shift()!;
      await this.handleSignal(sig);
    }
  }

  async handleSignal(sig: string) {
    const t = this.traps.get(sig);
    if (t === '' || this.ignored.has(sig)) return;
    if (t !== undefined) {
      if (this.inTrap) return;
      this.inTrap = true;
      const saved = this.lastStatus;
      try {
        await this.evalString(t, 'trap');
      } finally {
        this.inTrap = false;
      }
      this.lastStatus = saved;
      return;
    }
    if (sig === 'CHLD' || sig === 'CONT') return;
    const code = 128 + (SIGNALS[sig] ?? 15);
    this.proc.killedBy = sig;
    throw new KilledSignal(sig, code);
  }

  /** Espera ms (cancelable por señales). */
  async sleep(ms: number) {
    ms = ms / (this.host.speed || 1);
    if (this.proc.pending.length) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.proc.wakers.delete(done);
        resolve();
      };
      const t = setTimeout(done, Math.max(0, ms));
      this.proc.wakers.add(done);
    });
  }

  // ------------------------------------------------------------ ejecución de texto
  /** Ejecuta un texto completo (script o -c) de forma incremental como bash. */
  async runSource(src: string, opts: { name?: string } = {}): Promise<number> {
    if (opts.name) this.argv0 = opts.name;
    const parser = new Parser(src, { interactive: false });
    let status = 0;
    try {
      for (;;) {
        let list: List | null;
        try {
          list = parser.nextCommand();
        } catch (e) {
          if (e instanceof ParseError) {
            this.line = e.line;
            for (const l of e.lines) await this.err(l);
            if (e.token !== undefined && !this.msgInteractive) {
              await this.stderr().write(`${this.argv0}: line ${e.line}: \`${parser.lineText(e.line)}'\n`);
            }
            status = 2;
            this.lastStatus = 2;
            break;
          }
          throw e;
        }
        if (!list) break;
        status = await this.execList(list);
      }
    } catch (e) {
      if (e instanceof ExitSignal) status = e.code;
      else if (e instanceof KilledSignal) {
        status = e.code;
        await this.runExitTrap();
        throw e;
      } else if (e instanceof ShellError) {
        await this.err(e.message);
        status = e.status;
      } else if (e instanceof ReturnSignal) {
        status = e.code;
      } else throw e;
    }
    this.lastStatus = status;
    status = await this.runExitTrap(status);
    return status;
  }

  /**
   * Ejecuta lo que la persona escribió en la terminal (modo interactivo).
   * Regresa 'incomplete' si falta texto (PS2), o el código de salida.
   */
  async runInteractive(src: string): Promise<{ status: number; incomplete?: boolean; exit?: number }> {
    let list: List;
    try {
      list = new Parser(src, { interactive: true, lineBase: 1 }).parseAll();
    } catch (e) {
      if (e instanceof ParseError) {
        if (e.kind === 'incomplete') return { status: 0, incomplete: true };
        for (const l of e.lines) await this.stderr().write(`bash: ${l}\n`);
        this.lastStatus = 2;
        return { status: 2 };
      }
      throw e;
    }
    this.line = 1;
    try {
      const st = await this.execList(list);
      this.lastStatus = st;
      return { status: st };
    } catch (e) {
      if (e instanceof ExitSignal) {
        const code = await this.runExitTrap(e.code);
        return { status: code, exit: code };
      }
      if (e instanceof KilledSignal) {
        this.lastStatus = e.code;
        return { status: e.code };
      }
      if (e instanceof ShellError) {
        await this.err(e.message);
        this.lastStatus = e.status;
        return { status: e.status };
      }
      if (e instanceof ReturnSignal || e instanceof LoopSignal) return { status: this.lastStatus };
      throw e;
    }
  }

  async runExitTrap(status = this.lastStatus): Promise<number> {
    const t = this.traps.get('EXIT');
    if (t) {
      this.traps.delete('EXIT');
      this.lastStatus = status;
      try {
        await this.evalString(t, 'trap');
      } catch (e) {
        if (e instanceof ExitSignal) return e.code;
        if (!(e instanceof ShellError)) throw e;
      }
    }
    return status;
  }

  /** eval / trap / source: analiza y ejecuta en este shell. */
  async evalString(src: string, kind = 'eval'): Promise<number> {
    let list: List;
    try {
      list = new Parser(src, { interactive: false, lineBase: this.line || 1 }).parseAll();
    } catch (e) {
      if (e instanceof ParseError) {
        for (const l of e.lines) await this.err(`${kind === 'eval' ? 'eval: ' : ''}${l}`);
        return 2;
      }
      throw e;
    }
    return this.execList(list);
  }

  // ------------------------------------------------------------ listas
  async execList(list: List): Promise<number> {
    let status = this.lastStatus;
    for (const item of list.items) {
      if (item.bg) {
        status = this.startBackground(item.cmd);
        continue;
      }
      status = await this.execAndOr(item.cmd);
    }
    return status;
  }

  startBackground(cmd: AndOr): number {
    const sub = this.subshell();
    this.host.fg.delete(sub.proc);
    sub.fds = [...this.fds];
    if (!this.interactive) sub.fds[0] = In.empty();
    const id = (this.jobs.length ? this.jobs[this.jobs.length - 1].id : 0) + 1;
    const text = '';
    const promise = (async () => {
      let st = 0;
      try {
        st = await sub.execAndOr(cmd);
      } catch (e) {
        if (e instanceof ExitSignal) st = e.code;
        else if (e instanceof KilledSignal) st = e.code;
        else if (e instanceof SigPipe) st = 141;
        else if (e instanceof ShellError) st = e.status;
        else throw e;
      }
      sub.endProc(sub.proc, st);
      return st;
    })();
    this.jobs.push({ id, proc: sub.proc, cmd: text, promise });
    this.lastBg = sub.proc.pid;
    if (this.interactive) void this.stderr().write(`[${id}] ${sub.proc.pid}\n`);
    return 0;
  }

  async execAndOr(ao: AndOr): Promise<number> {
    const n = ao.rest.length;
    if (n) this.errexitOff++;
    let status: number;
    try {
      status = await this.execPipeline(ao.first);
      for (let i = 0; i < n; i++) {
        const { op, p } = ao.rest[i];
        if ((op === '&&' && status === 0) || (op === '||' && status !== 0)) {
          if (i === n - 1) this.errexitOff--;
          try {
            status = await this.execPipeline(p);
          } finally {
            if (i === n - 1) this.errexitOff++;
          }
        }
      }
    } finally {
      if (n) this.errexitOff--;
    }
    this.lastStatus = status;
    return status;
  }

  async execPipeline(p: Pipeline): Promise<number> {
    if (p.negate) this.errexitOff++;
    let status: number;
    try {
      if (p.cmds.length === 1) {
        status = await this.execCommand(p.cmds[0]);
        this.pipestatus = [status];
      } else {
        status = await this.runPipe(p.cmds);
      }
    } finally {
      if (p.negate) this.errexitOff--;
    }
    if (p.negate) status = status === 0 ? 1 : 0;
    this.lastStatus = status;
    if (status !== 0 && this.opts.errexit && this.errexitOff === 0 && !p.negate) {
      throw new ExitSignal(status);
    }
    return status;
  }

  async runPipe(cmds: Command[]): Promise<number> {
    const n = cmds.length;
    const pipes = Array.from({ length: n - 1 }, () => new Pipe());
    const runs = cmds.map(async (c, i) => {
      const sub = this.subshell();
      if (i > 0) sub.fds[0] = pipes[i - 1].reader;
      if (i < n - 1) sub.fds[1] = pipes[i].writer;
      let st = 0;
      try {
        st = await sub.execCommand(c);
      } catch (e) {
        st = this.statusFromError(e);
        if (e instanceof ShellError) await sub.err(e.message);
      } finally {
        if (i < n - 1) pipes[i].closeWrite();
        if (i > 0) pipes[i - 1].closeRead();
        sub.endProc(sub.proc, st);
      }
      return st;
    });
    const statuses = await Promise.all(runs);
    this.pipestatus = statuses;
    if (this.opts.pipefail) {
      for (let i = statuses.length - 1; i >= 0; i--) if (statuses[i] !== 0) return statuses[i];
      return 0;
    }
    return statuses[n - 1];
  }

  statusFromError(e: unknown): number {
    if (e instanceof ExitSignal) return e.code;
    if (e instanceof KilledSignal) return e.code;
    if (e instanceof SigPipe) return 141;
    if (e instanceof ReturnSignal) return e.code;
    if (e instanceof ShellError) return e.status;
    if (e instanceof LoopSignal) return 0;
    throw e;
  }

  // ------------------------------------------------------------ comandos
  async execCommand(c: Command): Promise<number> {
    await this.checkpoint();
    switch (c.t) {
      case 'simple': return this.execSimple(c);
      case 'func':
        this.funcs.set(c.name, c);
        return 0;
      default: return this.execCompound(c);
    }
  }

  async withRedirs<T>(redirs: Redir[], fn: () => Promise<T>, permanent = false): Promise<T | null> {
    if (!redirs.length) return fn();
    const saved = this.fds;
    const fds = [...this.fds];
    const ok = await this.applyRedirs(redirs, fds);
    if (!ok) return null;
    this.fds = fds;
    try {
      return await fn();
    } finally {
      if (!permanent) this.fds = saved;
    }
  }

  async execCompound(c: Compound): Promise<number> {
    this.line = c.line;
    const r = await this.withRedirs(c.redirs, () => this.execCompoundBody(c));
    if (r === null) {
      this.lastStatus = 1;
      return 1;
    }
    this.lastStatus = r;
    return r;
  }

  async execCompoundBody(c: Compound): Promise<number> {
    switch (c.t) {
      case 'group': return this.execList(c.body);
      case 'subshell': {
        const sub = this.subshell();
        let st: number;
        try {
          st = await sub.execList(c.body);
          st = await sub.runExitTrap(st);
        } catch (e) {
          if (e instanceof ShellError) {
            await sub.err(e.message);
            st = e.status;
          } else st = this.statusFromError(e);
          if (e instanceof KilledSignal) throw e;
        } finally {
          this.host.fg.delete(sub.proc);
          this.machine.procs.delete(sub.proc.pid);
        }
        return st;
      }
      case 'if': {
        for (const cl of c.clauses) {
          this.errexitOff++;
          let cs: number;
          try {
            cs = await this.execList(cl.cond);
          } finally {
            this.errexitOff--;
          }
          if (cs === 0) return this.execList(cl.body);
        }
        if (c.else) return this.execList(c.else);
        return 0;
      }
      case 'while': {
        let st = 0;
        for (;;) {
          await this.checkpoint();
          this.errexitOff++;
          let cs: number;
          try {
            cs = await this.execList(c.cond);
          } finally {
            this.errexitOff--;
          }
          if (c.until ? cs === 0 : cs !== 0) break;
          try {
            st = await this.execList(c.body);
          } catch (e) {
            if (e instanceof LoopSignal) {
              if (e.n > 1) throw new LoopSignal(e.kind, e.n - 1);
              if (e.kind === 'break') break;
              continue;
            }
            throw e;
          }
        }
        return st;
      }
      case 'for':
      case 'select': {
        const items = c.words ? await expandWords(this, c.words) : [...this.positional];
        let st = 0;
        if (c.t === 'select') return this.runSelect(c.name, items, c.body);
        for (const it of items) {
          await this.checkpoint();
          this.setScalar(c.name, it);
          try {
            st = await this.execList(c.body);
          } catch (e) {
            if (e instanceof LoopSignal) {
              if (e.n > 1) throw new LoopSignal(e.kind, e.n - 1);
              if (e.kind === 'break') break;
              continue;
            }
            throw e;
          }
        }
        return st;
      }
      case 'cfor': {
        let st = 0;
        const ev = async (w: Word, dflt: number) => {
          const s = await expandString(this, w);
          if (s.trim() === '') return dflt;
          return this.arithOrErr(s, '((');
        };
        await ev(c.init, 0);
        for (;;) {
          await this.checkpoint();
          const cv = await ev(c.cond, 1);
          if (cv === null || cv === 0) break;
          try {
            st = await this.execList(c.body);
          } catch (e) {
            if (e instanceof LoopSignal) {
              if (e.n > 1) throw new LoopSignal(e.kind, e.n - 1);
              if (e.kind === 'break') break;
              await ev(c.step, 0);
              continue;
            }
            throw e;
          }
          await ev(c.step, 0);
        }
        return st;
      }
      case 'case': {
        const w = await expandString(this, c.word);
        for (let i = 0; i < c.items.length; i++) {
          const it = c.items[i];
          let matched = false;
          for (const p of it.patterns) {
            if (matchGlob(w, await expandPattern(this, p))) {
              matched = true;
              break;
            }
          }
          if (!matched) continue;
          let st = await this.execList(it.body);
          let term = it.term;
          while (term === ';&' && i + 1 < c.items.length) {
            i++;
            st = await this.execList(c.items[i].body);
            term = c.items[i].term;
          }
          if (term === ';;&') continue;
          return st;
        }
        return 0;
      }
      case 'arithcmd': {
        const s = await expandString(this, c.expr);
        if (this.opts.xtrace) await this.stderr().write(`${this.ps4()}(( ${s.trim()} ))\n`);
        const v = this.arithOrErr(s.replace(/^\s+/, ''), '((');
        if (v === null) return 1;
        return v !== 0 ? 0 : 1;
      }
      case 'cond': {
        try {
          return (await this.evalCond(c.expr)) ? 0 : 1;
        } catch (e) {
          if (e instanceof ShellError) {
            await this.err(e.message);
            return 2;
          }
          throw e;
        }
      }
    }
  }

  async runSelect(name: string, items: string[], body: List): Promise<number> {
    const ps3 = this.getScalar('PS3') ?? '#? ';
    let st = 0;
    for (;;) {
      let menu = '';
      items.forEach((it, i) => (menu += `${i + 1}) ${it}\n`));
      await this.stderr().write(menu);
      await this.stderr().write(ps3);
      const r = await this.readLineFrom(this.stdin());
      if (r === null) {
        await this.stderr().write('\n');
        return 1;
      }
      this.setScalar('REPLY', r);
      const n = Number(r.trim());
      this.setScalar(name, Number.isInteger(n) && n >= 1 && n <= items.length ? items[n - 1] : '');
      if (r.trim() === '') continue;
      try {
        st = await this.execList(body);
      } catch (e) {
        if (e instanceof LoopSignal) {
          if (e.n > 1) throw new LoopSignal(e.kind, e.n - 1);
          if (e.kind === 'break') break;
          continue;
        }
        throw e;
      }
    }
    return st;
  }

  async readLineFrom(inp: In): Promise<string | null> {
    if (inp.isTTY && inp.tty) {
      const r = await inp.tty.readTTY({});
      if (r === null || r === 'timeout') return null;
      return r.replace(/\n$/, '');
    }
    const r = await inp.readUntil('\n');
    return r ? r.text : null;
  }

  arithOrErr(expr: string, ctx: string): number | null {
    try {
      return this.arith(expr);
    } catch (e) {
      if (e instanceof ArithError) {
        void this.err(`${ctx ? ctx + ': ' : ''}${e.message}`);
        return null;
      }
      throw e;
    }
  }

  ps4(): string {
    return this.getScalar('PS4') ?? '+ ';
  }

  // ------------------------------------------------------------ [[ ]]
  async evalCond(e: CondExpr): Promise<boolean> {
    switch (e.t) {
      case 'and': return (await this.evalCond(e.a)) && (await this.evalCond(e.b));
      case 'or': return (await this.evalCond(e.a)) || (await this.evalCond(e.b));
      case 'not': return !(await this.evalCond(e.a));
      case 'word': return (await expandString(this, e.a)) !== '';
      case 'un': {
        const a = await expandString(this, e.a);
        return this.unaryTest(e.op, a);
      }
      case 'bin': {
        const a = await expandString(this, e.a);
        if (e.op === '==' || e.op === '=' || e.op === '!=') {
          const pat = await expandPattern(this, e.b);
          const m = matchGlob(a, pat);
          return e.op === '!=' ? !m : m;
        }
        if (e.op === '=~') {
          const re = await expandRegex(this, e.b);
          let rx: RegExp;
          try {
            rx = new RegExp(re);
          } catch {
            return false; // bash devuelve 2
          }
          const m = rx.exec(a);
          if (!m) {
            this.setArray('BASH_REMATCH', []);
            return false;
          }
          this.setArray('BASH_REMATCH', [...m].map((x) => ({ value: x ?? '' })));
          return true;
        }
        const b = await expandString(this, e.b);
        return this.binaryTest(e.op, a, b, true);
      }
    }
  }

  unaryTest(op: string, a: string): boolean {
    const st = (follow = true) => {
      try {
        const p = this.abs(a);
        if (a === '') return null;
        return this.vfs.lookup(p, follow);
      } catch {
        return null;
      }
    };
    switch (op) {
      case '-z': return a === '';
      case '-n': return a !== '';
      case '-e': case '-a': return !!st();
      case '-f': return st()?.type === 'file';
      case '-d': return st()?.type === 'dir';
      case '-L': case '-h': return st(false)?.type === 'link';
      case '-s': { const n = st(); return !!n && (n.type === 'dir' || (n.content ?? '').length > 0); }
      case '-r': { const n = st(); return !!n && this.vfs.can(n, this.user, 'r'); }
      case '-w': { const n = st(); return !!n && this.vfs.can(n, this.user, 'w'); }
      case '-x': { const n = st(); return !!n && this.vfs.can(n, this.user, 'x'); }
      case '-O': return st()?.owner === this.user.name;
      case '-G': return st()?.group === this.user.name;
      case '-c': return !!st()?.dev;
      case '-p': case '-S': case '-b': case '-g': case '-u': case '-k': case '-N': return false;
      case '-t': {
        const fd = this.fds[Number(a)];
        return !!fd && !!(fd as any).isTTY;
      }
      case '-v': {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)(\[(.*)\])?$/.exec(a);
        if (!m) return false;
        if (m[2]) return this.getElem(m[1], m[3]) !== undefined;
        return this.getScalar(m[1]) !== undefined || !!this.getVar(m[1]);
      }
      case '-R': return !!this.vars.get(a)?.nameref;
      case '-o': return (this.opts as any)[a] === true;
    }
    return false;
  }

  binaryTest(op: string, a: string, b: string, inCond: boolean): boolean {
    const num = (s: string): number => {
      if (inCond) {
        return this.arith(s);
      }
      const t = s.trim();
      if (!/^[-+]?[0-9]+$/.test(t)) throw new ShellError(`${s}: integer expression expected`, false, 2);
      return Number(t);
    };
    switch (op) {
      case '=': case '==': return a === b;
      case '!=': return a !== b;
      case '<': return a < b;
      case '>': return a > b;
      case '-eq': return num(a) === num(b);
      case '-ne': return num(a) !== num(b);
      case '-lt': return num(a) < num(b);
      case '-le': return num(a) <= num(b);
      case '-gt': return num(a) > num(b);
      case '-ge': return num(a) >= num(b);
      case '-nt': case '-ot': {
        const na = this.vfs.tryLookup(this.abs(a));
        const nb = this.vfs.tryLookup(this.abs(b));
        if (op === '-nt') return !!na && (!nb || na.mtime > nb.mtime);
        return !!nb && (!na || na.mtime < nb.mtime);
      }
      case '-ef': return this.vfs.tryLookup(this.abs(a)) === this.vfs.tryLookup(this.abs(b)) && !!this.vfs.tryLookup(this.abs(a));
    }
    return false;
  }

  // ------------------------------------------------------------ comando simple
  async execSimple(c: SimpleCmd): Promise<number> {
    this.line = c.line;
    this.lastCmdSubStatus = null;
    let argv: string[];
    let declArgs: (string | { assign: Assign })[] | null = null;
    try {
      if (c.words.some((w) => w.assign)) {
        declArgs = [];
        for (const w of c.words) {
          if (w.assign) declArgs.push({ assign: w.assign });
          else declArgs.push(...(await expandWords(this, [w])));
        }
        argv = declArgs.map((a) => (typeof a === 'string' ? a : a.assign.text));
      } else {
        argv = await expandWords(this, c.words);
      }
    } catch (e) {
      if (e instanceof ShellError) {
        await this.err(e.message);
        if (e.fatal && !this.interactive) throw new ExitSignal(e.status);
        this.lastStatus = e.status;
        return e.status;
      }
      if (e instanceof ArithError) {
        await this.err(e.message);
        this.lastStatus = 1;
        return 1;
      }
      throw e;
    }

    // solo asignaciones (y quizá redirecciones)
    if (argv.length === 0) {
      try {
        for (const a of c.assigns) await this.doAssign(a);
      } catch (e) {
        if (e instanceof ShellError || e instanceof ArithError) {
          await this.err(e.message);
          if (e instanceof ShellError && (e.fatal || / readonly variable$/.test(e.message)) && !this.interactive) throw new ExitSignal(e.status);
          this.lastStatus = 1;
          return 1;
        }
        throw e;
      }
      if (this.opts.xtrace && c.assigns.length) {
        for (const a of c.assigns) await this.stderr().write(`${this.ps4()}${a.name}=${this.getScalar(a.name) ?? ''}\n`);
      }
      if (c.redirs.length) {
        const fds = [...this.fds];
        if (!(await this.applyRedirs(c.redirs, fds))) return (this.lastStatus = 1);
      }
      const st = this.lastCmdSubStatus ?? 0;
      this.lastStatus = st;
      return st;
    }

    // asignaciones temporales (VAR=x comando)
    const temp = new Map<string, string>();
    try {
      for (const a of c.assigns) {
        const v = a.value ? await expandString(this, a.value, { assignment: true }) : '';
        temp.set(a.name, a.append ? (this.getScalar(a.name) ?? '') + v : v);
      }
    } catch (e) {
      if (e instanceof ShellError) {
        await this.err(e.message);
        return (this.lastStatus = 1);
      }
      throw e;
    }

    if (this.opts.xtrace) {
      const pre = [...temp].map(([k, v]) => `${k}=${quoteForTrace(v)}`);
      await this.stderr().write(this.ps4() + [...pre, ...argv.map(quoteForTrace)].join(' ') + '\n');
    }

    const name = argv[0];
    this.host.emit({ type: 'command', argv });
    if (name === 'exec' && argv.length === 1 && !this.funcs.has('exec')) {
      const fds = [...this.fds];
      if (!(await this.applyRedirs(c.redirs, fds))) return (this.lastStatus = 1);
      this.fds = fds;
      return (this.lastStatus = 0);
    }
    const st = await this.withRedirs(c.redirs, () => this.dispatch(name, argv, temp, declArgs));
    try {
      this.setScalar('_', argv[argv.length - 1]);
    } catch {
      /* $_ de solo lectura: se ignora */
    }
    if (st === null) return (this.lastStatus = 1);
    this.lastStatus = st;
    return st;
  }

  aliasGuard = new Set<string>();

  async dispatch(name: string, argv: string[], temp: Map<string, string>, declArgs: (string | { assign: Assign })[] | null): Promise<number> {
    if (this.interactive && this.aliases.has(name) && !this.aliasGuard.has(name)) {
      // expansión de alias (aproximada: se aplica sobre la palabra ya expandida)
      const src = [this.aliases.get(name)!, ...argv.slice(1).map((a) => shellQuote(a))].join(' ');
      this.aliasGuard.add(name);
      try {
        return await this.evalString(src, 'alias');
      } finally {
        this.aliasGuard.delete(name);
      }
    }
    const fn = this.funcs.get(name);
    const bi = BUILTINS[name];
    if (fn && !SPECIAL_BUILTINS.has(name)) {
      return this.withTemp(temp, () => this.callFunction(fn, argv.slice(1)));
    }
    if (bi) {
      const keep = SPECIAL_BUILTINS.has(name) && !['exec'].includes(name);
      const run = async () => {
        try {
          return await bi(this, argv, this.io(), declArgs);
        } catch (e) {
          if (e instanceof ShellError) {
            await this.err(e.message);
            if (e.fatal && !this.interactive) throw new ExitSignal(e.status);
            return e.status;
          }
          if (e instanceof ArithError) {
            await this.err(`${name}: ${e.message}`);
            return 1;
          }
          throw e;
        }
      };
      if (keep && temp.size) {
        for (const [k, v] of temp) this.setScalar(k, v);
        return run();
      }
      return this.withTemp(temp, run);
    }
    return this.runExternal(argv, temp);
  }

  async withTemp<T>(temp: Map<string, string>, fn: () => Promise<T>): Promise<T> {
    if (!temp.size) return fn();
    const saved = new Map<string, Var | undefined>();
    for (const [k, v] of temp) {
      const old = this.vars.get(k);
      saved.set(k, old ? cloneVar(old) : undefined);
      try {
        this.setScalar(k, v, { export: true });
      } catch (e) {
        if (e instanceof ShellError) {
          await this.err(e.message);
          continue;
        }
        throw e;
      }
    }
    try {
      return await fn();
    } finally {
      for (const [k, old] of saved) {
        if (old) this.vars.set(k, old);
        else this.vars.delete(k);
      }
    }
  }

  async doAssign(a: Assign, opts: { local?: boolean; export?: boolean } = {}) {
    if (a.array) {
      const items: { key?: string; value: string }[] = [];
      const assoc = this.isAssoc(a.name);
      for (const el of a.array) {
        if (el.key) {
          const k = assoc ? await expandString(this, el.key) : String(this.arith(await expandString(this, el.key)));
          items.push({ key: k, value: await expandString(this, el.value, { assignment: true }) });
        } else if (assoc) {
          items.push({ key: undefined, value: await expandString(this, el.value) });
        } else {
          for (const v of await expandWords(this, [el.value])) items.push({ value: v });
        }
      }
      this.setArray(a.name, items, a.append);
      return;
    }
    const value = a.value ? await expandString(this, a.value, { assignment: true }) : '';
    if (a.index) {
      const assoc = this.isAssoc(a.name);
      const key = await expandString(this, a.index);
      this.setElem(a.name, assoc ? key : String(this.arith(key)), value, a.append);
      return;
    }
    this.setScalar(a.name, value, { append: a.append, export: opts.export });
  }

  async callFunction(fn: FuncDef, args: string[]): Promise<number> {
    if (this.funcDepth > 500) throw new ShellError(`${fn.name}: maximum function nesting level exceeded (500)`, true);
    const savedPos = this.positional;
    this.positional = args;
    this.frames.push(new Map());
    this.funcNames.push(fn.name);
    this.funcDepth++;
    let st = 0;
    try {
      st = await this.execCompound(fn.body);
    } catch (e) {
      if (e instanceof ReturnSignal) st = e.code;
      else throw e;
    } finally {
      this.funcDepth--;
      this.funcNames.pop();
      const frame = this.frames.pop()!;
      for (const [k, old] of frame) {
        if (old) this.vars.set(k, old);
        else this.vars.delete(k);
      }
      this.positional = savedPos;
    }
    this.lastStatus = st;
    return st;
  }

  // ------------------------------------------------------------ externos
  findInPath(name: string): string | null {
    if (name.includes('/')) return this.abs(name);
    const path = this.getScalar('PATH') ?? '/usr/local/bin:/usr/bin:/bin';
    for (const dir of path.split(':')) {
      const p = normalize(joinPath(dir || '.', name).startsWith('/') ? joinPath(dir || '.', name) : joinPath(this.cwd, joinPath(dir || '.', name)));
      const n = this.vfs.tryLookup(p);
      if (n && n.type === 'file' && this.vfs.can(n, this.user, 'x')) return p;
    }
    return null;
  }

  async runExternal(argv: string[], temp: Map<string, string>): Promise<number> {
    const name = argv[0];
    const path = this.findInPath(name);
    if (!path) {
      this.host.emit({ type: 'error', text: 'command not found', argv });
      await this.stderr().write(`${name.includes('/') ? this.errPrefix() : this.errPrefix()}${msgQuote(name)}: ${name.includes('/') ? 'No such file or directory' : 'command not found'}\n`);
      return 127;
    }
    let node: VNode;
    try {
      node = this.vfs.lookup(path);
    } catch (e) {
      if (e instanceof FsError) {
        await this.err(`${msgQuote(name)}: ${e.message}`);
        return 127;
      }
      throw e;
    }
    if (node.type === 'dir') {
      await this.err(`${name}: Is a directory`);
      return 126;
    }
    if (!this.vfs.can(node, this.user, 'x')) {
      await this.err(`${name}: Permission denied`);
      return 126;
    }
    const env = this.exportedEnv(temp);
    if (node.bin) {
      const impl = this.machine.commands[node.bin];
      if (!impl) {
        await this.err(`${name}: command not found`);
        return 127;
      }
      return this.runBinary(node.bin, impl, argv, env);
    }
    // script
    if (!this.vfs.can(node, this.user, 'r')) {
      await this.stderr().write(`bash: ${name}: Permission denied\n`);
      return 126;
    }
    const content = node.content ?? '';
    const first = content.split('\n', 1)[0];
    if (first.startsWith('#!')) {
      const interp = first.slice(2).trim();
      const ok = /^(\/usr)?\/bin\/(ba)?sh$|^\/usr\/bin\/env\s+(ba)?sh$/.test(interp);
      if (!ok) {
        const prog = interp.split(/\s+/)[0];
        const exists = this.vfs.tryLookup(prog.replace(/\r$/, ''));
        if (!exists || prog.endsWith('\r')) {
          await this.stderr().write(`bash: ${name}: ${prog.replace(/\r/g, '^M')}: bad interpreter: No such file or directory\n`);
          return 126;
        }
      }
    }
    return this.runScriptFile(name, content, argv.slice(1), env);
  }

  async runBinary(bin: string, impl: CommandImpl, argv: string[], env: Map<string, string>): Promise<number> {
    const proc = new Proc(argv[0], argv, this.user.name, this.proc);
    this.machine.procs.set(proc.pid, proc);
    if (this.host.fg.has(this.proc)) this.host.fg.add(proc);
    const io = this.io();
    let st = 0;
    const waitingInt = this.proc.pending.length;
    try {
      st = await impl({
        argv,
        name: argv[0],
        bin,
        stdin: io.stdin,
        stdout: io.stdout,
        stderr: io.stderr,
        fds: this.fds,
        env,
        sh: this,
        proc,
        err: (m: string) => io.stderr.write(`${argv[0]}: ${m}\n`),
      });
    } catch (e) {
      if (e instanceof KilledSignal) st = e.code;
      else if (e instanceof SigPipe) st = 141;
      else if (e instanceof ExitSignal) st = e.code;
      else throw e;
    } finally {
      if (!proc.done) this.endProc(proc, st);
    }
    await this.reportKilled(proc, argv);
    this.cooperativeInt(waitingInt, st);
    return st;
  }

  /** bash solo muere por Ctrl+C si el hijo murió por Ctrl+C. */
  cooperativeInt(before: number, childStatus: number) {
    if (this.proc.pending.length > before && childStatus !== 130 && !this.interactive) {
      this.proc.pending = this.proc.pending.filter((s) => s !== 'INT');
    }
  }

  async runScriptFile(name: string, content: string, args: string[], env: Map<string, string>, io?: { fds?: (Fd | undefined)[] }): Promise<number> {
    const child = new Shell({
      machine: this.machine,
      host: this.host,
      user: this.user,
      cwd: this.cwd,
      env,
      argv0: name,
      args,
      parentProc: this.proc,
    });
    child.fds = io?.fds ? [...io.fds] : [...this.fds];
    for (const [k, v] of this.traps) if (v === '') child.ignored.add(k);
    for (const s of this.ignored) child.ignored.add(s);
    if (this.host.fg.has(this.proc)) this.host.fg.add(child.proc);
    child.proc.name = name;
    const before = this.proc.pending.length;
    let st = 0;
    try {
      st = await child.runSource(content, { name });
    } catch (e) {
      if (e instanceof KilledSignal) st = e.code;
      else if (e instanceof SigPipe) st = 141;
      else throw e;
    } finally {
      this.endProc(child.proc, st);
    }
    this.cooperativeInt(before, st);
    return st;
  }

  // ------------------------------------------------------------ redirecciones
  async applyRedirs(redirs: Redir[], fds: (Fd | undefined)[]): Promise<boolean> {
    for (const r of redirs) {
      try {
        await this.applyRedir(r, fds);
      } catch (e) {
        if (e instanceof FsError) {
          await this.err(`${e.path}: ${e.message}`);
          return false;
        }
        if (e instanceof ShellError) {
          await this.err(e.message);
          return false;
        }
        throw e;
      }
    }
    return true;
  }

  openOut(target: string, append: boolean, fds: (Fd | undefined)[]): Out {
    if (target === '/dev/null') return NullOut;
    if (target === '/dev/stdout') return fds[1] && !isIn(fds[1]) ? (fds[1] as Out) : NullOut;
    if (target === '/dev/stderr') return fds[2] && !isIn(fds[2]) ? (fds[2] as Out) : NullOut;
    if (target === '/dev/tty') return this.host.ttyOut ?? NullOut;
    const p = this.abs(target);
    const ex = this.vfs.tryLookup(p);
    if (ex && ex.type === 'dir') throw new FsError('EISDIR', target);
    if (!ex) {
      try {
        this.vfs.lookup(normalize(p + '/..'));
      } catch {
        throw new FsError('ENOENT', target);
      }
    }
    try {
      const node = this.vfs.writeFile(p, '', { append: true, user: this.user });
      if (!append) node.content = '';
      return new FileOut(node);
    } catch (e) {
      if (e instanceof FsError) throw new FsError(e.code, target);
      throw e;
    }
  }

  openIn(target: string, fds: (Fd | undefined)[]): In {
    if (target === '/dev/null') return In.empty();
    if (target === '/dev/stdin') return isIn(fds[0]) ? fds[0] : In.empty();
    try {
      return In.fromString(this.vfs.readFile(this.abs(target), this.user));
    } catch (e) {
      if (e instanceof FsError) throw new FsError(e.code, target);
      throw e;
    }
  }

  async applyRedir(r: Redir, fds: (Fd | undefined)[]) {
    if (r.heredoc) {
      const h = r.heredoc;
      let body = h.quoted ? (h.body.parts[0] as any).v : await expandString(this, h.body);
      fds[r.fd ?? 0] = In.fromString(body);
      return;
    }
    if (r.op === '<<<') {
      const s = await expandString(this, r.target);
      fds[r.fd ?? 0] = In.fromString(s + '\n');
      return;
    }
    const words = await expandWords(this, [r.target]);
    if (words.length !== 1) throw new ShellError(`${r.target.text}: ambiguous redirect`);
    const t = words[0];
    switch (r.op) {
      case '>': case '>|': fds[r.fd ?? 1] = this.openOut(t, false, fds); break;
      case '>>': fds[r.fd ?? 1] = this.openOut(t, true, fds); break;
      case '&>': { const o = this.openOut(t, false, fds); fds[1] = o; fds[2] = o; break; }
      case '&>>': { const o = this.openOut(t, true, fds); fds[1] = o; fds[2] = o; break; }
      case '<': fds[r.fd ?? 0] = this.openIn(t, fds); break;
      case '<>': fds[r.fd ?? 0] = this.openIn(t, fds); break;
      case '>&': case '<&': {
        const def = r.op === '>&' ? 1 : 0;
        if (t === '-') {
          fds[r.fd ?? def] = undefined;
          break;
        }
        if (/^[0-9]+$/.test(t)) {
          const src = fds[Number(t)];
          if (!src) throw new ShellError(`${t}: Bad file descriptor`);
          fds[r.fd ?? def] = src;
          break;
        }
        if (r.op === '>&' && r.fd === undefined) {
          const o = this.openOut(t, false, fds);
          fds[1] = o;
          fds[2] = o;
          break;
        }
        throw new ShellError(`${t}: ambiguous redirect`);
      }
    }
  }
}

export function msgQuote(s: string): string {
  if (/[\x00-\x1f\x7f]/.test(s)) {
    return "$'" + s.replace(/[\\']/g, '\\$&').replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\x1b/g, '\\E') + "'";
  }
  return s;
}

export function quoteForTrace(s: string): string {
  if (s === '') return "''";
  if (/[\s'"\\$`*?\[\]|&;<>(){}#!~]/.test(s)) return "'" + s.replace(/'/g, "'\\''") + "'";
  return s;
}

export { brace, Capture, In, Pipe };
