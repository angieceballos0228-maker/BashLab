// Comandos de sistema: date, sleep, clear, whoami, hostname, uname, id, env, man, nano, vi, bash, which, ps...
import type { CommandImpl } from './types';
import { parseArgs, csleep, readInput, lines } from './util';
import { strftime, formatPrintf, echoEscapes } from '../shell/printf';
import { manText } from '../shell/docs';
import { FsError, basename as bn, dirname as dn, now } from '../vfs/vfs';
import { Shell, ExitSignal } from '../shell/interpreter';
import { BUILTINS } from '../shell/builtins';
import { In } from '../shell/streams';

export const date: CommandImpl = async (c) => {
  let utc = false;
  let fmt: string | undefined;
  let t = now();
  const args = c.argv.slice(1);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-u' || a === '--utc') utc = true;
    else if (a.startsWith('+')) fmt = a.slice(1);
    else if (a === '-d' || a === '--date' || a.startsWith('--date=') || a.startsWith('-d')) {
      const v = a === '-d' || a === '--date' ? args[++i] : a.replace(/^--date=|^-d/, '');
      const rel = /^(-?\d+)\s*(day|days|hour|hours|minute|minutes)\s*(ago)?$/.exec(v ?? '');
      if (v === 'yesterday') t -= 86400000;
      else if (v === 'tomorrow') t += 86400000;
      else if (v === 'now' || v === 'today') {
        /* nada */
      } else if (rel) {
        const mult = rel[2].startsWith('day') ? 86400000 : rel[2].startsWith('hour') ? 3600000 : 60000;
        t += Number(rel[1]) * mult * (rel[3] ? -1 : 1);
      } else if (v?.startsWith('@')) t = Number(v.slice(1)) * 1000;
      else {
        const d = Date.parse(v ?? '');
        if (isNaN(d)) {
          await c.err(`invalid date ‘${v}’`);
          return 1;
        }
        t = d;
      }
    } else if (a === '-I' || a === '--iso-8601') fmt = '%F';
    else if (a === '-R') fmt = '%a, %d %b %Y %H:%M:%S %z';
    else {
      await c.err(`invalid date ‘${a}’`);
      return 1;
    }
  }
  await c.stdout.write(strftime(fmt ?? '%a %b %e %H:%M:%S %Z %Y', t, utc) + '\n');
  return 0;
};

export const sleep: CommandImpl = async (c) => {
  const args = c.argv.slice(1);
  if (!args.length) {
    await c.err('missing operand');
    await c.stderr.write(`Try 'sleep --help' for more information.\n`);
    return 1;
  }
  let total = 0;
  for (const a of args) {
    const m = /^(\d*\.?\d+)([smhd]?)$/.exec(a);
    if (!m) {
      await c.err(`invalid time interval '${a}'`);
      await c.stderr.write(`Try 'sleep --help' for more information.\n`);
      return 1;
    }
    total += Number(m[1]) * ({ '': 1, s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[m[2]];
  }
  const end = Date.now() + (total * 1000) / (c.sh.host.speed || 1);
  while (Date.now() < end) await csleep(c, Math.min(250 * (c.sh.host.speed || 1), (end - Date.now()) * (c.sh.host.speed || 1)));
  return 0;
};

export const clear: CommandImpl = async (c) => {
  await c.stdout.write('\x1b[H\x1b[2J\x1b[3J');
  return 0;
};

export const whoami: CommandImpl = async (c) => {
  await c.stdout.write(c.sh.user.name + '\n');
  return 0;
};

export const hostname: CommandImpl = async (c) => {
  if (c.argv[1] === '-I' || c.argv[1] === '-i') await c.stdout.write(c.sh.machine.ip + (c.argv[1] === '-I' ? ' \n' : '\n'));
  else await c.stdout.write(c.sh.machine.hostname + '\n');
  return 0;
};

export const uname: CommandImpl = async (c) => {
  const a = c.argv.slice(1).join('');
  const k = 'Linux', n = c.sh.machine.hostname, r = '5.15.0-122-ficticio', v = '#132-Conchita SMP', m = 'x86_64';
  if (a.includes('a')) await c.stdout.write(`${k} ${n} ${r} ${v} ${m} ${m} ${m} GNU/Linux\n`);
  else {
    const parts: string[] = [];
    if (!a || a.includes('s')) parts.push(k);
    if (a.includes('n')) parts.push(n);
    if (a.includes('r')) parts.push(r);
    if (a.includes('v')) parts.push(v);
    if (a.includes('m')) parts.push(m);
    if (a.includes('o')) parts.push('GNU/Linux');
    await c.stdout.write(parts.join(' ') + '\n');
  }
  return 0;
};

export const id: CommandImpl = async (c) => {
  const name = c.argv.find((x, i) => i > 0 && !x.startsWith('-')) ?? c.sh.user.name;
  const u = c.sh.machine.users[name];
  if (!u) {
    await c.err(`‘${name}’: no such user`);
    return 1;
  }
  if (c.argv.includes('-u')) await c.stdout.write(u.uid + '\n');
  else if (c.argv.includes('-un') || (c.argv.includes('-u') && c.argv.includes('-n'))) await c.stdout.write(u.name + '\n');
  else {
    const groups = [`${u.uid}(${u.name})`, ...u.groups.filter((g) => g !== u.name).map((g, i) => `${[27, 100, 200][i] ?? 300 + i}(${g})`)];
    await c.stdout.write(`uid=${u.uid}(${u.name}) gid=${u.uid}(${u.name}) groups=${groups.join(',')}\n`);
  }
  return 0;
};

export const env: CommandImpl = async (c) => {
  const args = c.argv.slice(1);
  const extra = new Map(c.env);
  let i = 0;
  if (args[0] === '-i') {
    extra.clear();
    i++;
  }
  for (; i < args.length; i++) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(args[i]);
    if (!m) break;
    extra.set(m[1], m[2]);
  }
  if (i < args.length) {
    const sub = c.sh.subshell();
    sub.fds = [c.stdin, c.stdout, c.stderr, ...c.fds.slice(3)];
    for (const [k, v] of extra) sub.vars.set(k, { kind: 's', s: v, exported: true });
    return sub.runExternal(args.slice(i), new Map());
  }
  let out = '';
  for (const [k, v] of [...extra].sort()) out += `${k}=${v}\n`;
  await c.stdout.write(out);
  return 0;
};

export const printenv: CommandImpl = async (c) => {
  const names = c.argv.slice(1);
  if (!names.length) {
    let out = '';
    for (const [k, v] of [...c.env].sort()) out += `${k}=${v}\n`;
    await c.stdout.write(out);
    return 0;
  }
  let st = 0;
  for (const n of names) {
    const v = c.env.get(n);
    if (v === undefined) st = 1;
    else await c.stdout.write(v + '\n');
  }
  return st;
};

export const man: CommandImpl = async (c) => {
  const name = c.argv.slice(1).find((a) => !a.startsWith('-'));
  if (!name) {
    await c.stderr.write('What manual page do you want?\nFor example, try \'man man\'.\n');
    return 1;
  }
  const t = manText(name);
  if (!t) {
    await c.stderr.write(`No manual entry for ${name}\n`);
    return 16;
  }
  await c.stdout.write(t);
  return 0;
};

export const nano: CommandImpl = async (c) => {
  const file = c.argv.slice(1).find((a) => !a.startsWith('-') && !a.startsWith('+'));
  const ed = c.sh.host.terminal.openEditor;
  if (!ed || !c.stdout.isTTY) {
    await c.stderr.write('Too many errors from stdin\n');
    return 1;
  }
  let content = '';
  let path: string | null = null;
  if (file) {
    path = c.sh.abs(file);
    const n = c.sh.vfs.tryLookup(path);
    if (n?.type === 'dir') {
      await c.err(`${file} is a directory`);
      return 1;
    }
    if (n) {
      try {
        content = c.sh.vfs.readFile(path, c.sh.user);
      } catch (e) {
        if (e instanceof FsError) {
          await c.err(`Error reading ${file}: ${e.message}`);
          return 1;
        }
        throw e;
      }
    }
  }
  const sh = c.sh;
  const result = await ed(file ?? '', content, {
    readonly: false,
    save: (name: string, text: string) => {
      try {
        sh.vfs.writeFile(sh.abs(name), text, { user: sh.user });
        return null;
      } catch (e) {
        if (e instanceof FsError) return e.message;
        throw e;
      }
    },
  } as any);
  void result;
  return 0;
};

export const vi: CommandImpl = async (c) => {
  await c.stderr.write(
    '\x1b[33mConchita:\x1b[0m vi/vim es un editor muy poderoso, pero al principio cuesta hasta salir de él (es :q!).\n' +
      `Aquí usamos nano, que es más amable: \x1b[1mnano ${c.argv.slice(1).join(' ') || 'archivo'}\x1b[0m\n`,
  );
  return 1;
};

export const bash: CommandImpl = async (c) => {
  const args = c.argv.slice(1);
  let xtrace = false, errexit = false, noexec = false, command: string | undefined, readStdin = false;
  let i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '-c') {
      command = args[++i];
      i++;
      break;
    }
    if (a === '-s') {
      readStdin = true;
      continue;
    }
    if (a === '--') {
      i++;
      break;
    }
    if (/^-[xenvuo]+$/.test(a)) {
      if (a.includes('x')) xtrace = true;
      if (a.includes('e')) errexit = true;
      if (a.includes('n')) noexec = true;
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      await c.stderr.write(`bash: ${a}: invalid option\n`);
      return 2;
    }
    break;
  }
  const rest = args.slice(i);
  const mk = (argv0: string, a: string[]) => {
    const s = new Shell({ machine: c.sh.machine, host: c.sh.host, user: c.sh.user, cwd: c.sh.cwd, env: c.env, argv0, args: a, parentProc: c.proc.parent, proc: c.proc });
    s.fds = [c.stdin, c.stdout, c.stderr, ...c.fds.slice(3)];
    s.opts.xtrace = xtrace;
    s.opts.errexit = errexit;
    return s;
  };
  const run = async (s: Shell, src: string, name: string) => {
    try {
      if (noexec) {
        const { Parser, ParseError } = await import('../shell/parser');
        try {
          new Parser(src).parseAll();
          return 0;
        } catch (e) {
          if (e instanceof ParseError) {
            for (const l of e.lines) await c.stderr.write(`${name}: line ${e.line}: ${l}\n`);
            return 2;
          }
          throw e;
        }
      }
      return await s.runSource(src, { name });
    } finally {
      /* el proceso lo cierra runBinary */
    }
  };
  if (command !== undefined) {
    const s = mk(rest[0] ?? 'bash', rest.slice(1));
    return run(s, command, 'bash');
  }
  if (!rest.length || readStdin) {
    if (c.stdin.isTTY) {
      await c.stderr.write('\x1b[33mConchita:\x1b[0m ya estás dentro de bash. Para correr un script usa: bash script.sh\n');
      return 0;
    }
    const src = await c.stdin.readAll();
    const s = mk('bash', rest);
    s.fds[0] = In.empty();
    return run(s, src, 'bash');
  }
  const file = rest[0];
  let src: string | null;
  const n = c.sh.vfs.tryLookup(c.sh.abs(file));
  if (!n) {
    await c.stderr.write(`bash: ${file}: No such file or directory\n`);
    return 127;
  }
  if (n.type === 'dir') {
    await c.stderr.write(`bash: ${file}: Is a directory\n`);
    return 126;
  }
  src = await readInput(c, file, (f, m) => `${f}: ${m}`);
  if (src === null) return 126;
  if (n.bin) {
    await c.stderr.write(`${file}: ${file}: cannot execute binary file\n`);
    return 126;
  }
  const s = mk(file, rest.slice(1));
  return run(s, src, file);
};

export const which: CommandImpl = async (c) => {
  let st = 0;
  const all = c.argv.includes('-a');
  for (const n of c.argv.slice(1).filter((a) => !a.startsWith('-'))) {
    const p = c.sh.findInPath(n);
    if (p && c.sh.vfs.tryLookup(p)) {
      await c.stdout.write(p + '\n');
      if (all && p.startsWith('/usr/bin/')) await c.stdout.write(p.replace('/usr/bin/', '/bin/') + '\n');
    } else st = 1;
  }
  return st;
};

export const basename: CommandImpl = async (c) => {
  const args = c.argv.slice(1);
  let multi = false;
  let suffix: string | undefined;
  const names: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-a') multi = true;
    else if (args[i] === '-s') {
      suffix = args[++i];
      multi = true;
    } else names.push(args[i]);
  }
  if (!names.length) {
    await c.err('missing operand');
    await c.stderr.write(`Try 'basename --help' for more information.\n`);
    return 1;
  }
  if (!multi) {
    suffix = names[1];
    names.length = 1;
  }
  let out = '';
  for (const n of names) {
    let b = bn(n);
    if (suffix && b.endsWith(suffix) && b !== suffix) b = b.slice(0, -suffix.length);
    out += b + '\n';
  }
  await c.stdout.write(out);
  return 0;
};

export const dirname: CommandImpl = async (c) => {
  const names = c.argv.slice(1);
  if (!names.length) {
    await c.err('missing operand');
    await c.stderr.write(`Try 'dirname --help' for more information.\n`);
    return 1;
  }
  await c.stdout.write(names.map((n) => dn(n)).join('\n') + '\n');
  return 0;
};

export const ps: CommandImpl = async (c) => {
  const full = c.argv.slice(1).some((a) => /e|a|f|x/.test(a));
  const procs = [...c.sh.machine.procs.values()].filter((p) => full || p.user === c.sh.user.name);
  let out = full ? 'UID          PID    PPID  C STIME TTY          TIME CMD\n' : '    PID TTY          TIME CMD\n';
  if (full) {
    out += 'root           1       0  0 Nov30 ?        00:00:12 /sbin/init\n';
    out += 'root         612       1  0 Nov30 ?        00:00:00 /usr/sbin/sshd -D\n';
    out += 'root         640       1  0 Nov30 ?        00:00:03 /usr/sbin/cron -f\n';
  }
  for (const p of procs.sort((a, b) => a.pid - b.pid)) {
    if (full) out += `${p.user.padEnd(8)} ${String(p.pid).padStart(7)} ${String(p.parent?.pid ?? 1).padStart(7)}  0 18:00 pts/0    00:00:00 ${p.args.join(' ')}\n`;
    else out += `${String(p.pid).padStart(7)} pts/0    00:00:00 ${bn(p.name)}\n`;
  }
  await c.stdout.write(out);
  return 0;
};

export const binEcho: CommandImpl = async (c) => {
  const r = await BUILTINS.echo(c.sh, c.argv, { stdin: c.stdin, stdout: c.stdout, stderr: c.stderr }, null);
  return r;
};

export const binPrintf: CommandImpl = async (c) => {
  if (c.argv.length < 2) {
    await c.err('missing operand');
    return 1;
  }
  const r = formatPrintf(c.argv[1], c.argv.slice(2), (f, t) => strftime(f, t));
  for (const e of r.errs) await c.err(e);
  await c.stdout.write(r.out);
  return r.errs.length ? 1 : 0;
};

export const binTrue: CommandImpl = async () => 0;
export const binFalse: CommandImpl = async () => 1;

export const binTest: CommandImpl = async (c) => {
  return BUILTINS[c.argv[0] === '[' ? '[' : 'test'](c.sh, c.argv, { stdin: c.stdin, stdout: c.stdout, stderr: c.stderr }, null);
};

export const tput: CommandImpl = async (c) => {
  const [cap, ...rest] = c.argv.slice(1);
  const map: Record<string, string> = { clear: '\x1b[H\x1b[2J', sgr0: '\x1b[0m', bold: '\x1b[1m', rev: '\x1b[7m', smul: '\x1b[4m', rmul: '\x1b[24m', civis: '\x1b[?25l', cnorm: '\x1b[?25h', el: '\x1b[K', ed: '\x1b[J', home: '\x1b[H' };
  if (cap === 'cols' || cap === 'lines') {
    await c.stdout.write(String(cap === 'cols' ? c.sh.host.terminal.cols?.() ?? 80 : c.sh.host.terminal.rows?.() ?? 24) + '\n');
    return 0;
  }
  if (cap === 'setaf' || cap === 'setab') {
    const n = Number(rest[0] ?? 0);
    await c.stdout.write(`\x1b[${cap === 'setaf' ? 30 + n : 40 + n}m`);
    return 0;
  }
  if (cap === 'cup') {
    await c.stdout.write(`\x1b[${Number(rest[0] ?? 0) + 1};${Number(rest[1] ?? 0) + 1}H`);
    return 0;
  }
  if (map[cap] !== undefined) {
    await c.stdout.write(map[cap]);
    return 0;
  }
  await c.err(`unknown terminfo capability '${cap}'`);
  return 4;
};

export const stty: CommandImpl = async (c) => {
  if (c.argv[1] === 'size') await c.stdout.write(`${c.sh.host.terminal.rows?.() ?? 24} ${c.sh.host.terminal.cols?.() ?? 80}\n`);
  if (!c.stdin.isTTY && c.argv.length > 1 && c.argv[1] !== 'size') {
    await c.err("'standard input': Inappropriate ioctl for device");
    return 1;
  }
  return 0;
};

export const xargs: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'rt0', args: 'nIdL' , stopAtFirst: true });
  if (typeof p === 'number') return p;
  const cmd = p.operands.length ? p.operands : ['echo'];
  const text = await c.stdin.readAll();
  let items: string[];
  if (p.has('0')) items = text.split('\0').filter(Boolean);
  else if (p.get('d')) items = text.split(echoEscapes(p.get('d')!).out).filter((x, i, a) => x !== '' || i < a.length - 1);
  else if (p.get('I') || p.get('L')) items = lines(text).filter((l) => l.trim() !== '');
  else items = text.split(/\s+/).filter(Boolean);
  if (!items.length && p.has('r')) return 0;
  const run = async (argv: string[]) => {
    if (p.has('t')) await c.stderr.write(argv.join(' ') + '\n');
    const sub = c.sh.subshell();
    sub.fds = [In.empty(), c.stdout, c.stderr];
    try {
      const bi = BUILTINS[argv[0]];
      if (bi && ['echo', 'printf', 'test', '['].includes(argv[0])) return await bi(sub, argv, sub.io(), null);
      return await sub.runExternal(argv, new Map());
    } catch (e) {
      if (e instanceof ExitSignal) return e.code;
      throw e;
    } finally {
      c.sh.endProc(sub.proc, 0);
    }
  };
  let st = 0;
  const I = p.get('I');
  if (I) {
    for (const it of items) {
      const r = await run(cmd.map((a) => a.split(I).join(it)));
      if (r) st = 123;
    }
    return st;
  }
  const n = Number(p.get('n') ?? p.get('L') ?? 0) || items.length || 1;
  if (!items.length) return (await run(cmd)) ? 123 : 0;
  for (let i = 0; i < items.length; i += n) {
    const r = await run([...cmd, ...items.slice(i, i + n)]);
    if (r === 127) return 127;
    if (r) st = 123;
  }
  return st;
};

export const expr: CommandImpl = async (c) => {
  const a = c.argv.slice(1);
  const val = (s: string) => (/^-?\d+$/.test(s) ? Number(s) : null);
  let res: string;
  if (a.length === 1) res = a[0];
  else if (a.length === 3) {
    const [x, op, y] = a;
    const nx = val(x), ny = val(y);
    const num = ['+', '-', '*', '/', '%'].includes(op);
    if (num && (nx === null || ny === null)) {
      await c.err('non-integer argument');
      return 2;
    }
    switch (op) {
      case '+': res = String(nx! + ny!); break;
      case '-': res = String(nx! - ny!); break;
      case '*': res = String(nx! * ny!); break;
      case '/': if (ny === 0) { await c.err('division by zero'); return 2; } res = String(Math.trunc(nx! / ny!)); break;
      case '%': res = String(nx! % ny!); break;
      case '=': res = x === y ? '1' : '0'; break;
      case '!=': res = x !== y ? '1' : '0'; break;
      case '<': res = (nx !== null && ny !== null ? nx < ny : x < y) ? '1' : '0'; break;
      case '>': res = (nx !== null && ny !== null ? nx > ny : x > y) ? '1' : '0'; break;
      case ':': { const m = new RegExp('^(?:' + y + ')').exec(x); res = m ? (m[1] ?? String(m[0].length)) : '0'; break; }
      default: await c.err('syntax error: unexpected argument'); return 2;
    }
  } else if (a[0] === 'length' && a.length === 2) res = String(a[1].length);
  else {
    await c.err('syntax error');
    return 2;
  }
  await c.stdout.write(res + '\n');
  return res === '0' || res === '' ? 1 : 0;
};

export const sudo: CommandImpl = async (c) => {
  await c.stderr.write(`[sudo] password for ${c.sh.user.name}: \n`);
  await c.stderr.write(`${c.sh.user.name} is not in the sudoers file.  This incident will be reported.\n`);
  return 1;
};

export const exitCmd: CommandImpl = async () => 0;
