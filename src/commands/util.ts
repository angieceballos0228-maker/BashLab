// Utilidades para los comandos simulados.
import type { CmdCtx } from './types';
import { KilledSignal, SIGNALS } from '../shell/interpreter';
import { FsError } from '../vfs/vfs';

export interface Parsed {
  opts: [string, string | true][];
  has(o: string): boolean;
  get(o: string): string | undefined;
  all(o: string): string[];
  operands: string[];
}

/**
 * Analiza opciones estilo GNU: banderas combinadas (-la), opciones con
 * argumento (-n 5, -n5), opciones largas (--lines=5) y operandos mezclados.
 */
export async function parseArgs(
  c: CmdCtx,
  spec: { flags?: string; args?: string; long?: Record<string, string>; numeric?: string; stopAtFirst?: boolean },
  exitOnBad = 1,
): Promise<Parsed | number> {
  const flags = spec.flags ?? '';
  const withArg = spec.args ?? '';
  const opts: [string, string | true][] = [];
  const operands: string[] = [];
  const a = c.argv;
  for (let i = 1; i < a.length; i++) {
    const s = a[i];
    if (s === '--') {
      operands.push(...a.slice(i + 1));
      break;
    }
    if (s.startsWith('--') && s.length > 2) {
      const [k, v] = s.slice(2).split(/=(.*)/s);
      const mapped = spec.long?.[k];
      if (!mapped) {
        await c.err(`unrecognized option '${s}'`);
        await c.stderr.write(`Try '${c.name} --help' for more information.\n`);
        return exitOnBad;
      }
      if (withArg.includes(mapped)) {
        const val = v ?? a[++i];
        opts.push([mapped, val ?? '']);
      } else opts.push([mapped, true]);
      continue;
    }
    if (s.startsWith('-') && s.length > 1 && !(spec.numeric && /^-[0-9]+$/.test(s) === false && false)) {
      if (spec.numeric && /^-[0-9]+$/.test(s)) {
        opts.push([spec.numeric, s.slice(1)]);
        continue;
      }
      let ok = true;
      for (let j = 1; j < s.length; j++) {
        const f = s[j];
        if (withArg.includes(f)) {
          const val = s.slice(j + 1) || a[++i];
          if (val === undefined) {
            await c.err(`option requires an argument -- '${f}'`);
            await c.stderr.write(`Try '${c.name} --help' for more information.\n`);
            return exitOnBad;
          }
          opts.push([f, val]);
          break;
        }
        if (!flags.includes(f)) {
          await c.err(`invalid option -- '${f}'`);
          await c.stderr.write(`Try '${c.name} --help' for more information.\n`);
          return exitOnBad;
        }
        opts.push([f, true]);
      }
      if (!ok) return exitOnBad;
      continue;
    }
    operands.push(s);
    if (spec.stopAtFirst) {
      operands.push(...a.slice(i + 1));
      break;
    }
  }
  return {
    opts,
    operands,
    has: (o) => opts.some(([k]) => k === o),
    get: (o) => {
      let v: string | undefined;
      for (const [k, x] of opts) if (k === o && typeof x === 'string') v = x;
      return v;
    },
    all: (o) => opts.filter(([k, x]) => k === o && typeof x === 'string').map(([, x]) => x as string),
  };
}

/** Lee un archivo como texto, o la entrada si es "-". Escribe el error estilo coreutils. */
export async function readInput(c: CmdCtx, file: string, fmt: (f: string, m: string) => string = (f, m) => `${f}: ${m}`): Promise<string | null> {
  if (file === '-') return c.stdin.readAll();
  try {
    const p = c.sh.abs(file);
    const n = c.sh.vfs.lookup(p);
    if (n.type === 'dir') {
      await c.err(fmt(file, 'Is a directory'));
      return null;
    }
    return c.sh.vfs.readFile(p, c.sh.user);
  } catch (e) {
    if (e instanceof FsError) {
      await c.err(fmt(file, e.message));
      return null;
    }
    throw e;
  }
}

export function checkSig(c: CmdCtx) {
  while (c.proc.pending.length) {
    const s = c.proc.pending.shift()!;
    if (s === 'CHLD' || s === 'CONT' || s === 'WINCH') continue;
    throw new KilledSignal(s, 128 + (SIGNALS[s] ?? 15));
  }
}

let tick = 0;
export async function yieldUI(c: CmdCtx) {
  if (++tick % 300 === 0) await new Promise((r) => setTimeout(r, 0));
  checkSig(c);
}

export async function csleep(c: CmdCtx, ms: number) {
  ms = ms / (c.sh.host.speed || 1);
  checkSig(c);
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(t);
      c.proc.wakers.delete(done);
      resolve();
    };
    const t = setTimeout(done, Math.max(0, ms));
    c.proc.wakers.add(done);
  });
  checkSig(c);
}

/** Separa texto en líneas (sin el \n final). */
export function lines(text: string): string[] {
  if (text === '') return [];
  const l = text.split('\n');
  if (l[l.length - 1] === '') l.pop();
  return l;
}

export const q = (s: string) => `'${s}'`;
