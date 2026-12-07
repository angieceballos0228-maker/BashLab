// Registro de comandos simulados ("binarios" que viven en /usr/bin).
import type { CommandImpl } from './types';
import * as fs from './fs';
import * as text from './text';
import * as sys from './sys';

export const COMMANDS: Record<string, CommandImpl> = {
  ls: fs.ls, mkdir: fs.mkdir, rmdir: fs.rmdir, touch: fs.touch, cp: fs.cp, mv: fs.mv, rm: fs.rm,
  chmod: fs.chmod, ln: fs.ln, find: fs.find, file: fs.file, stat: fs.stat, du: fs.du, df: fs.df,
  cat: text.cat, head: text.head, tail: text.tail, wc: text.wc, grep: text.grep, egrep: text.grep,
  cut: text.cut, sort: text.sort, uniq: text.uniq, tr: text.tr, tee: text.tee, rev: text.rev, nl: text.nl,
  paste: text.paste, seq: text.seq, od: text.od, column: text.column, yes: text.yes, less: text.less, more: text.less,
  date: sys.date, sleep: sys.sleep, clear: sys.clear, whoami: sys.whoami, hostname: sys.hostname,
  uname: sys.uname, id: sys.id, env: sys.env, printenv: sys.printenv, man: sys.man, nano: sys.nano,
  vi: sys.vi, vim: sys.vi, bash: sys.bash, sh: sys.bash, which: sys.which, basename: sys.basename,
  dirname: sys.dirname, ps: sys.ps, echo: sys.binEcho, printf: sys.binPrintf, true: sys.binTrue,
  false: sys.binFalse, test: sys.binTest, '[': sys.binTest, tput: sys.tput, stty: sys.stty,
  xargs: sys.xargs, expr: sys.expr, sudo: sys.sudo,
};

/** Dónde vive cada comando (para which/type). */
export const BIN_DIR: Record<string, string> = { bash: '/usr/bin', sh: '/usr/bin' };
