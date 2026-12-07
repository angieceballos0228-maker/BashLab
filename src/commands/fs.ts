// Comandos de archivos: ls, mkdir, rmdir, touch, cp, mv, rm, chmod, ln, find, file, stat, du, df.
import type { CommandImpl, CmdCtx } from './types';
import { parseArgs, q, yieldUI } from './util';
import { FsError, modeString, cmpC, basename, dirname, joinPath, normalize, cloneNode, now, type VNode } from '../vfs/vfs';

const C = { dir: '\x1b[01;34m', exe: '\x1b[01;32m', link: '\x1b[01;36m', reset: '\x1b[0m' };

function colorName(name: string, n: VNode, tty: boolean): string {
  if (!tty) return name;
  if (n.type === 'dir') return C.dir + name + C.reset;
  if (n.type === 'link') return C.link + name + C.reset;
  if (n.mode & 0o111) return C.exe + name + C.reset;
  return name;
}

function sizeOf(n: VNode): number {
  if (n.type === 'dir') return 4096;
  if (n.type === 'link') return n.target!.length;
  if (n.dev) return 0;
  return new TextEncoder().encode(n.content ?? '').length;
}

function human(n: number): string {
  if (n < 1024) return String(n);
  const units = ['K', 'M', 'G', 'T'];
  let v = n;
  let u = -1;
  do {
    v /= 1024;
    u++;
  } while (v >= 1024 && u < units.length - 1);
  return (v < 10 ? (Math.ceil(v * 10) / 10).toFixed(1) : String(Math.ceil(v))) + units[u];
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function lsDate(t: number): string {
  const d = new Date(t);
  const recent = Math.abs(now() - t) < 182 * 86400000;
  const day = String(d.getDate()).padStart(2, ' ');
  if (recent) return `${MON[d.getMonth()]} ${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${MON[d.getMonth()]} ${day}  ${d.getFullYear()}`;
}

function nlinks(n: VNode): number {
  if (n.type !== 'dir') return 1;
  let k = 2;
  for (const ch of n.children!.values()) if (ch.type === 'dir') k++;
  return k;
}

function columns(names: { raw: string; shown: string }[], width: number): string {
  if (!names.length) return '';
  const n = names.length;
  for (let cols = Math.min(n, Math.floor(width / 3)); cols >= 1; cols--) {
    const rows = Math.ceil(n / cols);
    const widths: number[] = [];
    for (let col = 0; col < cols; col++) {
      let w = 0;
      for (let r = 0; r < rows; r++) {
        const i = col * rows + r;
        if (i < n) w = Math.max(w, names[i].raw.length);
      }
      widths.push(w);
    }
    const total = widths.reduce((a, b) => a + b, 0) + 2 * (cols - 1);
    if (total <= width || cols === 1) {
      let out = '';
      for (let r = 0; r < rows; r++) {
        let line = '';
        for (let col = 0; col < cols; col++) {
          const i = col * rows + r;
          if (i >= n) continue;
          const isLast = col === cols - 1 || (col + 1) * rows + r >= n;
          line += names[i].shown + (isLast ? '' : ' '.repeat(widths[col] - names[i].raw.length + 2));
        }
        out += line + '\n';
      }
      return out;
    }
  }
  return names.map((x) => x.shown).join('\n') + '\n';
}

export const ls: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'laAh1RrtdFS', long: { all: 'a', 'almost-all': 'A', 'human-readable': 'h', recursive: 'R', reverse: 'r', directory: 'd', color: 'X' } }, 2);
  if (typeof p === 'number') return p;
  const long = p.has('l');
  const all = p.has('a');
  const almost = p.has('A');
  const tty = !!c.stdout.isTTY;
  const one = p.has('1') || (!tty && !long);
  const width = c.sh.host.terminal.cols?.() ?? 80;
  let st = 0;
  const targets = p.operands.length ? p.operands : ['.'];
  const files: { name: string; node: VNode; path: string }[] = [];
  const dirs: { name: string; node: VNode; path: string }[] = [];
  for (const t of targets) {
    const path = c.sh.abs(t);
    let node: VNode;
    try {
      node = c.sh.vfs.lookup(path, !long || t.endsWith('/'));
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot access ${q(t)}: ${e.message}`);
        st = 2;
        continue;
      }
      throw e;
    }
    if (node.type === 'dir' && !p.has('d')) dirs.push({ name: t, node, path });
    else files.push({ name: t, node, path });
  }
  const sortEntries = (arr: { name: string; node: VNode }[]) => {
    arr.sort((a, b) => cmpC(a.name, b.name));
    if (p.has('t')) arr.sort((a, b) => b.node.mtime - a.node.mtime);
    if (p.has('S')) arr.sort((a, b) => sizeOf(b.node) - sizeOf(a.node));
    if (p.has('r')) arr.reverse();
    return arr;
  };
  const longLines = (entries: { name: string; node: VNode; path?: string }[], withTotal: boolean): string => {
    const rows = entries.map((e) => {
      const n = e.node;
      const size = p.has('h') ? human(sizeOf(n)) : String(sizeOf(n));
      let nm = colorName(e.name, n, tty);
      if (n.type === 'link') nm += ' -> ' + n.target;
      else if (p.has('F') && n.type === 'dir') nm += '/';
      return { mode: modeString(n), links: String(nlinks(n)), owner: n.owner, group: n.group, size, date: lsDate(n.mtime), nm };
    });
    const w = (k: keyof (typeof rows)[0]) => Math.max(0, ...rows.map((r) => r[k].length));
    const wl = w('links'), wo = w('owner'), wg = w('group'), ws = w('size');
    let out = '';
    if (withTotal) {
      const total = entries.reduce((a, e) => a + (e.node.type === 'dir' ? 4 : Math.ceil(sizeOf(e.node) / 4096) * 4), 0);
      out += `total ${p.has('h') ? human(total * 1024) : total}\n`;
    }
    for (const r of rows) out += `${r.mode} ${r.links.padStart(wl)} ${r.owner.padEnd(wo)} ${r.group.padEnd(wg)} ${r.size.padStart(ws)} ${r.date} ${r.nm}\n`;
    return out;
  };
  const short = (entries: { name: string; node: VNode }[]): string => {
    const names = entries.map((e) => {
      let raw = e.name;
      let shown = colorName(e.name, e.node, tty);
      if (p.has('F')) {
        const suf = e.node.type === 'dir' ? '/' : e.node.type === 'link' ? '@' : e.node.mode & 0o111 ? '*' : '';
        raw += suf;
        shown += suf;
      }
      return { raw, shown };
    });
    if (one) return names.map((x) => x.shown + '\n').join('');
    return columns(names, width);
  };
  let output = '';
  sortEntries(files);
  if (files.length) output += long ? longLines(files, false) : short(files);
  sortEntries(dirs);
  const showHeader = targets.length > 1 || p.has('R');
  const listDir = async (d: { name: string; node: VNode; path: string }, first: boolean) => {
    if (!c.sh.vfs.can(d.node, c.sh.user, 'r')) {
      await c.err(`cannot open directory ${q(d.name)}: Permission denied`);
      st = 2;
      return;
    }
    let entries: { name: string; node: VNode; path: string }[] = [];
    for (const [k, v] of d.node.children!) {
      if (k.startsWith('.') && !all && !almost) continue;
      entries.push({ name: k, node: v, path: joinPath(d.path, k) });
    }
    if (all) {
      entries.push({ name: '.', node: d.node, path: d.path });
      const parent = c.sh.vfs.tryLookup(dirname(d.path)) ?? d.node;
      entries.push({ name: '..', node: parent, path: dirname(d.path) });
    }
    entries = sortEntries(entries) as typeof entries;
    if (showHeader) output += `${first && !files.length ? '' : '\n'}${d.name}:\n`;
    output += long ? longLines(entries, true) : short(entries);
    if (p.has('R')) {
      for (const e of entries) {
        if (e.node.type === 'dir' && e.name !== '.' && e.name !== '..') {
          await listDir({ name: d.name === '.' && !p.operands.length ? `./${e.name}` : joinPath(d.name, e.name), node: e.node, path: e.path }, false);
        }
      }
    }
  };
  for (let i = 0; i < dirs.length; i++) await listDir(dirs[i], i === 0);
  await c.stdout.write(output);
  return st;
};

export const mkdir: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'pv', args: 'm', long: { parents: 'p', verbose: 'v', mode: 'm' } });
  if (typeof p === 'number') return p;
  if (!p.operands.length) {
    await c.err('missing operand');
    await c.stderr.write(`Try 'mkdir --help' for more information.\n`);
    return 1;
  }
  let st = 0;
  for (const d of p.operands) {
    try {
      const path = c.sh.abs(d);
      if (p.has('p')) {
        const ex = c.sh.vfs.tryLookup(path);
        if (ex && ex.type !== 'dir') throw new FsError('EEXIST', d);
        c.sh.vfs.mkdir(path, { parents: true, user: c.sh.user });
      } else {
        if (c.sh.vfs.tryLookup(path, false)) throw new FsError('EEXIST', d);
        c.sh.vfs.mkdir(path, { user: c.sh.user });
      }
      if (p.has('v')) await c.stdout.write(`mkdir: created directory ${q(d)}\n`);
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot create directory ${q(d)}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

export const rmdir: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'pv' });
  if (typeof p === 'number') return p;
  if (!p.operands.length) {
    await c.err('missing operand');
    return 1;
  }
  let st = 0;
  for (const d of p.operands) {
    try {
      const path = c.sh.abs(d);
      const n = c.sh.vfs.lookup(path, false);
      if (n.type !== 'dir') throw new FsError('ENOTDIR', d);
      c.sh.vfs.remove(path, { user: c.sh.user });
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`failed to remove ${q(d)}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

export const touch: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'acm' });
  if (typeof p === 'number') return p;
  if (!p.operands.length) {
    await c.err('missing file operand');
    await c.stderr.write(`Try 'touch --help' for more information.\n`);
    return 1;
  }
  let st = 0;
  for (const f of p.operands) {
    try {
      const path = c.sh.abs(f);
      const n = c.sh.vfs.tryLookup(path);
      if (n) {
        if (!c.sh.vfs.can(n, c.sh.user, 'w') && n.owner !== c.sh.user.name) throw new FsError('EACCES', f);
        n.mtime = now();
      } else c.sh.vfs.writeFile(path, '', { user: c.sh.user });
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot touch ${q(f)}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

function copyNode(n: VNode, owner: string): VNode {
  const cp = cloneNode(n);
  const fix = (x: VNode) => {
    x.owner = owner;
    x.group = owner;
    x.mtime = now();
    if (x.children) for (const ch of x.children.values()) fix(ch);
  };
  fix(cp);
  return cp;
}

export const cp: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'rRifvnpa', long: { recursive: 'r', force: 'f', interactive: 'i', verbose: 'v' } });
  if (typeof p === 'number') return p;
  const ops = p.operands;
  if (ops.length < 2) {
    await c.err(ops.length ? `missing destination file operand after ${q(ops[0])}` : 'missing file operand');
    await c.stderr.write(`Try 'cp --help' for more information.\n`);
    return 1;
  }
  const rec = p.has('r') || p.has('R') || p.has('a');
  const dest = ops[ops.length - 1];
  const destPath = c.sh.abs(dest);
  const destNode = c.sh.vfs.tryLookup(destPath);
  const srcs = ops.slice(0, -1);
  if (srcs.length > 1 && (!destNode || destNode.type !== 'dir')) {
    await c.err(`target ${q(dest)} is not a directory`);
    return 1;
  }
  let st = 0;
  for (const s of srcs) {
    const sp = c.sh.abs(s);
    let n: VNode;
    try {
      n = c.sh.vfs.lookup(sp);
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot stat ${q(s)}: ${e.message}`);
        st = 1;
        continue;
      }
      throw e;
    }
    if (n.type === 'dir' && !rec) {
      await c.err(`-r not specified; omitting directory ${q(s)}`);
      st = 1;
      continue;
    }
    if (n.type === 'file' && !c.sh.vfs.can(n, c.sh.user, 'r')) {
      await c.err(`cannot open ${q(s)} for reading: Permission denied`);
      st = 1;
      continue;
    }
    let target = destNode && destNode.type === 'dir' ? joinPath(destPath, basename(sp)) : destPath;
    target = normalize(target);
    if (target === sp) {
      await c.err(`${q(s)} and ${q(target === destPath ? dest : joinPath(dest, basename(sp)))} are the same file`);
      st = 1;
      continue;
    }
    if (n.type === 'dir' && (target + '/').startsWith(sp + '/')) {
      await c.err(`cannot copy a directory, ${q(s)}, into itself, ${q(joinPath(dest, basename(sp)))}`);
      st = 1;
      continue;
    }
    try {
      const { dir, name } = c.sh.vfs.parentOf(target);
      if (!c.sh.vfs.can(dir, c.sh.user, 'w')) throw new FsError('EACCES', target);
      const existing = dir.children!.get(name);
      if (existing && existing.type === 'dir' && n.type !== 'dir') {
        await c.err(`cannot overwrite directory ${q(target)} with non-directory`);
        st = 1;
        continue;
      }
      if (n.type === 'file' && existing && existing.type === 'file') {
        if (p.has('n')) continue;
        if (!c.sh.vfs.can(existing, c.sh.user, 'w')) throw new FsError('EACCES', target);
        existing.content = n.content;
        existing.mtime = now();
      } else {
        const copy = copyNode(n, c.sh.user.name);
        if (!p.has('p') && !p.has('a') && copy.type === 'file') copy.mode = n.mode;
        dir.children!.set(name, copy);
      }
      if (p.has('v')) await c.stdout.write(`'${s}' -> '${target === destPath ? dest : joinPath(dest, basename(sp))}'\n`);
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot create regular file ${q(target === destPath ? dest : joinPath(dest, basename(sp)))}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

export const mv: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'fivn', long: { force: 'f', verbose: 'v' } });
  if (typeof p === 'number') return p;
  const ops = p.operands;
  if (ops.length < 2) {
    await c.err(ops.length ? `missing destination file operand after ${q(ops[0])}` : 'missing file operand');
    await c.stderr.write(`Try 'mv --help' for more information.\n`);
    return 1;
  }
  const dest = ops[ops.length - 1];
  const destPath = c.sh.abs(dest);
  const destNode = c.sh.vfs.tryLookup(destPath);
  const srcs = ops.slice(0, -1);
  if (srcs.length > 1 && (!destNode || destNode.type !== 'dir')) {
    await c.err(`target ${q(dest)} is not a directory`);
    return 1;
  }
  let st = 0;
  for (const s of srcs) {
    const sp = c.sh.abs(s);
    const n = c.sh.vfs.tryLookup(sp, false);
    if (!n) {
      await c.err(`cannot stat ${q(s)}: No such file or directory`);
      st = 1;
      continue;
    }
    const target = destNode && destNode.type === 'dir' ? joinPath(destPath, basename(sp)) : destPath;
    if (normalize(target) === sp) {
      await c.err(`${q(s)} and ${q(dest)} are the same file`);
      st = 1;
      continue;
    }
    const ex = c.sh.vfs.tryLookup(target, false);
    if (ex && ex.type === 'dir' && n.type !== 'dir') {
      await c.err(`cannot overwrite directory ${q(target)} with non-directory`);
      st = 1;
      continue;
    }
    if (p.has('n') && ex) continue;
    try {
      c.sh.vfs.rename(sp, target, c.sh.user);
      if (p.has('v')) await c.stdout.write(`renamed '${s}' -> '${destNode?.type === 'dir' ? joinPath(dest, basename(sp)) : dest}'\n`);
    } catch (e) {
      if (e instanceof FsError) {
        if (e.code === 'EINVAL') await c.err(`cannot move ${q(s)} to a subdirectory of itself, ${q(joinPath(dest, basename(sp)))}`);
        else await c.err(`cannot move ${q(s)} to ${q(dest)}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

export const rm: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'rRfivd', long: { recursive: 'r', force: 'f', verbose: 'v' } });
  if (typeof p === 'number') return p;
  const force = p.has('f');
  const rec = p.has('r') || p.has('R');
  if (!p.operands.length) {
    if (force) return 0;
    await c.err('missing operand');
    await c.stderr.write(`Try 'rm --help' for more information.\n`);
    return 1;
  }
  let st = 0;
  for (const f of p.operands) {
    const path = c.sh.abs(f);
    if (path === '/' ) {
      await c.err(`it is dangerous to operate recursively on '/'`);
      await c.err(`use --no-preserve-root to override this failsafe`);
      st = 1;
      continue;
    }
    if (/(^|\/)\.\.?\/?$/.test(f)) {
      await c.err(`refusing to remove '.' or '..' directory: skipping ${q(f)}`);
      st = 1;
      continue;
    }
    const n = c.sh.vfs.tryLookup(path, false);
    if (!n) {
      if (!force) {
        await c.err(`cannot remove ${q(f)}: No such file or directory`);
        st = 1;
      }
      continue;
    }
    if (n.type === 'dir' && !rec) {
      if (p.has('d') && n.children!.size === 0) {
        c.sh.vfs.remove(path, { user: c.sh.user });
        continue;
      }
      await c.err(`cannot remove ${q(f)}: Is a directory`);
      st = 1;
      continue;
    }
    try {
      c.sh.vfs.remove(path, { recursive: true, user: c.sh.user });
      c.sh.host.emit({ type: 'rm', text: path, argv: c.argv });
      if (p.has('v')) await c.stdout.write(`removed ${n.type === 'dir' ? 'directory ' : ''}${q(f)}\n`);
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot remove ${q(f)}: ${e.message}`);
        st = 1;
      } else throw e;
    }
  }
  return st;
};

function applyMode(mode: number, spec: string, isDir: boolean): number | null {
  if (/^[0-7]{1,4}$/.test(spec)) return parseInt(spec, 8);
  let m = mode;
  for (const clause of spec.split(',')) {
    const r = /^([ugoa]*)([-+=])([rwxX]*)$/.exec(clause);
    if (!r) return null;
    const who = r[1] || 'a';
    let bits = 0;
    for (const ch of r[3]) {
      if (ch === 'r') bits |= 4;
      if (ch === 'w') bits |= 2;
      if (ch === 'x' || (ch === 'X' && (isDir || mode & 0o111))) bits |= 1;
    }
    let mask = 0;
    const umaskBits = r[1] === '' ? 0o022 : 0;
    if (who.includes('u') || who.includes('a')) mask |= bits << 6;
    if (who.includes('g') || who.includes('a')) mask |= bits << 3;
    if (who.includes('o') || who.includes('a')) mask |= bits;
    if (r[2] === '+') m |= mask & ~(r[2] === '+' && r[1] === '' && (bits & 2) ? umaskBits : 0);
    else if (r[2] === '-') m &= ~mask;
    else {
      let clear = 0;
      if (who.includes('u') || who.includes('a')) clear |= 0o700;
      if (who.includes('g') || who.includes('a')) clear |= 0o070;
      if (who.includes('o') || who.includes('a')) clear |= 0o007;
      m = (m & ~clear) | mask;
    }
  }
  return m;
}

export const chmod: CommandImpl = async (c) => {
  // los modos como -x parecen opciones: se tratan aparte
  const args = c.argv.slice(1);
  let recursive = false;
  const rest: string[] = [];
  for (const a of args) {
    if (a === '-R' || a === '--recursive') recursive = true;
    else if (a === '-v' || a === '-c' || a === '-f') continue;
    else rest.push(a);
  }
  if (rest.length < 2) {
    await c.err(rest.length ? `missing operand after ${q(rest[0])}` : 'missing operand');
    await c.stderr.write(`Try 'chmod --help' for more information.\n`);
    return 1;
  }
  const [spec, ...files] = rest;
  let st = 0;
  const apply = async (path: string, shown: string) => {
    let n: VNode;
    try {
      n = c.sh.vfs.lookup(path);
    } catch (e) {
      if (e instanceof FsError) {
        await c.err(`cannot access ${q(shown)}: ${e.message}`);
        st = 1;
        return;
      }
      throw e;
    }
    if (n.owner !== c.sh.user.name && c.sh.user.uid !== 0) {
      await c.err(`changing permissions of ${q(shown)}: Operation not permitted`);
      st = 1;
      return;
    }
    const m = applyMode(n.mode, spec, n.type === 'dir');
    if (m === null) {
      await c.err(`invalid mode: ${q(spec)}`);
      await c.stderr.write(`Try 'chmod --help' for more information.\n`);
      st = 1;
      return;
    }
    n.mode = m;
    if (recursive && n.type === 'dir') for (const k of n.children!.keys()) await apply(joinPath(path, k), joinPath(shown, k));
  };
  for (const f of files) {
    await apply(c.sh.abs(f), f);
    if (st && applyMode(0, spec, false) === null) return 1;
  }
  return st;
};

export const ln: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'sfv' });
  if (typeof p === 'number') return p;
  if (!p.has('s')) {
    await c.err('aquí solo se simulan ligas simbólicas: usa ln -s');
    return 1;
  }
  const [target, name] = p.operands;
  if (!target) {
    await c.err('missing file operand');
    return 1;
  }
  let linkPath = c.sh.abs(name ?? basename(target));
  const ex = c.sh.vfs.tryLookup(linkPath);
  if (ex && ex.type === 'dir') linkPath = joinPath(linkPath, basename(target));
  try {
    if (p.has('f') && c.sh.vfs.tryLookup(linkPath, false)) c.sh.vfs.remove(linkPath, { user: c.sh.user });
    c.sh.vfs.symlink(target, linkPath, c.sh.user);
  } catch (e) {
    if (e instanceof FsError) {
      await c.err(`failed to create symbolic link ${q(name ?? basename(target))}: ${e.message}`);
      return 1;
    }
    throw e;
  }
  return 0;
};

export const find: CommandImpl = async (c) => {
  const args = c.argv.slice(1);
  const paths: string[] = [];
  let i = 0;
  while (i < args.length && !args[i].startsWith('-') && args[i] !== '!' && args[i] !== '(') paths.push(args[i++]);
  if (!paths.length) paths.push('.');
  type Test = (path: string, n: VNode, depth: number) => boolean;
  const tests: Test[] = [];
  let maxdepth = Infinity, mindepth = 0;
  let negate = false;
  const { globRegex } = await import('../shell/pattern');
  for (; i < args.length; i++) {
    const a = args[i];
    const push = (t: Test) => {
      const neg = negate;
      tests.push(neg ? (p, n, d) => !t(p, n, d) : t);
      negate = false;
    };
    switch (a) {
      case '!': case '-not': negate = true; break;
      case '-name': case '-iname': {
        const pat = args[++i];
        if (pat === undefined) {
          await c.err(`missing argument to \`${a}'`);
          return 1;
        }
        const re = a === '-iname' ? new RegExp(globRegex(pat).source, 'i') : globRegex(pat);
        push((p) => re.test(basename(p)));
        break;
      }
      case '-path': {
        const re = globRegex(args[++i] ?? '');
        push((p) => re.test(p));
        break;
      }
      case '-type': {
        const t = args[++i];
        if (!t || !['f', 'd', 'l'].includes(t)) {
          await c.err(`Unknown argument to -type: ${t ?? ''}`);
          return 1;
        }
        push((_p, n) => (t === 'f' ? n.type === 'file' : t === 'd' ? n.type === 'dir' : n.type === 'link'));
        break;
      }
      case '-maxdepth': maxdepth = Number(args[++i]); break;
      case '-mindepth': mindepth = Number(args[++i]); break;
      case '-empty': push((_p, n) => (n.type === 'dir' ? n.children!.size === 0 : (n.content ?? '') === '')); break;
      case '-print': break;
      case '-size': {
        const s = args[++i] ?? '';
        const m = /^([+-]?)(\d+)([ckMG]?)$/.exec(s);
        const mult = m?.[3] === 'k' ? 1024 : m?.[3] === 'M' ? 1048576 : m?.[3] === 'c' ? 1 : 512;
        push((_p, n) => {
          const sz = sizeOf(n);
          const v = Number(m?.[2] ?? 0) * mult;
          return m?.[1] === '+' ? sz > v : m?.[1] === '-' ? sz < v : Math.ceil(sz / mult) === Number(m?.[2]);
        });
        break;
      }
      default:
        await c.err(`unknown predicate \`${a}'`);
        return 1;
    }
  }
  let st = 0;
  let out = '';
  const walk = async (shown: string, path: string, n: VNode, depth: number) => {
    await yieldUI(c);
    if (depth >= mindepth && tests.every((t) => t(shown, n, depth))) out += shown + '\n';
    if (n.type === 'dir' && depth < maxdepth) {
      if (!c.sh.vfs.can(n, c.sh.user, 'r')) {
        await c.err(`${q(shown)}: Permission denied`);
        st = 1;
        return;
      }
      for (const k of [...n.children!.keys()].sort(cmpC)) {
        await walk(shown.endsWith('/') ? shown + k : shown + '/' + k, joinPath(path, k), n.children!.get(k)!, depth + 1);
      }
    }
  };
  for (const p of paths) {
    const path = c.sh.abs(p);
    const n = c.sh.vfs.tryLookup(path);
    if (!n) {
      await c.err(`${q(p)}: No such file or directory`);
      st = 1;
      continue;
    }
    await walk(p, path, n, 0);
  }
  await c.stdout.write(out);
  return st;
};

export const file: CommandImpl = async (c) => {
  const ops = c.argv.slice(1).filter((a) => !a.startsWith('-'));
  if (!ops.length) {
    await c.stderr.write('Usage: file [-bchikLlNnprsSvzZ0] [--apple] [--extension] [--mime-encoding]\n');
    return 1;
  }
  for (const f of ops) {
    const n = c.sh.vfs.tryLookup(c.sh.abs(f), false);
    let desc: string;
    if (!n) desc = `cannot open \`${f}' (No such file or directory)`;
    else if (n.type === 'dir') desc = 'directory';
    else if (n.type === 'link') desc = `symbolic link to ${n.target}`;
    else if (n.bin) desc = 'ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped';
    else if (n.dev) desc = 'character special';
    else {
      const t = n.content ?? '';
      if (t === '') desc = 'empty';
      else {
        const ascii = /^[\x00-\x7f]*$/.test(t);
        const enc = ascii ? 'ASCII text' : 'Unicode text, UTF-8 text';
        if (t.startsWith('#!/bin/bash') || t.startsWith('#!/usr/bin/env bash')) desc = `Bourne-Again shell script, ${enc}${n.mode & 0o111 ? ' executable' : ''}`;
        else if (t.startsWith('#!/bin/sh')) desc = `POSIX shell script, ${enc}${n.mode & 0o111 ? ' executable' : ''}`;
        else if (/^[^\n]*,[^\n]*\n/.test(t) && f.endsWith('.csv')) desc = `CSV ${enc}`;
        else desc = enc;
        if (t.includes('\r\n')) desc += ', with CRLF line terminators';
      }
    }
    await c.stdout.write(`${f}: ${desc}\n`);
  }
  return 0;
};

export const stat: CommandImpl = async (c) => {
  const ops = c.argv.slice(1).filter((a) => !a.startsWith('-'));
  if (!ops.length) {
    await c.err('missing operand');
    return 1;
  }
  let st = 0;
  for (const f of ops) {
    const n = c.sh.vfs.tryLookup(c.sh.abs(f), false);
    if (!n) {
      await c.err(`cannot statx ${q(f)}: No such file or directory`);
      st = 1;
      continue;
    }
    const d = new Date(n.mtime);
    const ts = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.000000000 -0600`;
    const kind = n.type === 'dir' ? 'directory' : n.type === 'link' ? 'symbolic link' : (n.content ?? '') === '' ? 'regular empty file' : 'regular file';
    await c.stdout.write(
      `  File: ${f}${n.type === 'link' ? ' -> ' + n.target : ''}\n  Size: ${sizeOf(n)}\t\tBlocks: ${Math.ceil(sizeOf(n) / 4096) * 8}\tIO Block: 4096   ${kind}\n` +
        `Access: (0${(n.mode & 0o777).toString(8)}/${modeString(n)})  Uid: ( 1000/${n.owner.padStart(8)})   Gid: ( 1000/${n.group.padStart(8)})\n` +
        `Modify: ${ts}\n`,
    );
  }
  return st;
};

export const du: CommandImpl = async (c) => {
  const p = await parseArgs(c, { flags: 'shac' });
  if (typeof p === 'number') return p;
  const targets = p.operands.length ? p.operands : ['.'];
  const total = (n: VNode): number => (n.type === 'dir' ? 4 + [...n.children!.values()].reduce((a, ch) => a + total(ch), 0) : Math.ceil(sizeOf(n) / 4096) * 4);
  for (const t of targets) {
    const n = c.sh.vfs.tryLookup(c.sh.abs(t));
    if (!n) {
      await c.err(`cannot access ${q(t)}: No such file or directory`);
      continue;
    }
    if (!p.has('s') && n.type === 'dir') {
      const rec = async (node: VNode, shown: string) => {
        for (const [k, ch] of node.children!) if (ch.type === 'dir') await rec(ch, shown + '/' + k);
        await c.stdout.write(`${p.has('h') ? human(total(node) * 1024) : total(node)}\t${shown}\n`);
      };
      await rec(n, t);
    } else await c.stdout.write(`${p.has('h') ? human(total(n) * 1024) : total(n)}\t${t}\n`);
  }
  return 0;
};

export const df: CommandImpl = async (c) => {
  const h = c.argv.includes('-h');
  await c.stdout.write(
    h
      ? 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda2        98G   41G   52G  45% /\ntmpfs           3.9G     0  3.9G   0% /dev/shm\n/dev/sdb1       500G  312G  188G  63% /opt\n'
      : 'Filesystem     1K-blocks      Used Available Use% Mounted on\n/dev/sda2      102687672  42991544  54436916  45% /\ntmpfs            4030452         0   4030452   0% /dev/shm\n/dev/sdb1      524288000 327155712 197132288  63% /opt\n',
  );
  return 0;
};

export { sizeOf, human, applyMode };
export type { CmdCtx };
