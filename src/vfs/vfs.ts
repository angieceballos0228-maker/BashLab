// Sistema de archivos virtual en memoria, con dueños y permisos estilo Unix.

export type NodeType = 'file' | 'dir' | 'link';

export interface VNode {
  type: NodeType;
  mode: number; // bits de permisos (0o755, etc.)
  owner: string;
  group: string;
  mtime: number;
  content?: string; // archivos
  children?: Map<string, VNode>; // carpetas
  target?: string; // ligas simbólicas
  bin?: string; // "binario" simulado: nombre del comando que ejecuta
  dev?: 'null' | 'stdout' | 'stderr' | 'stdin' | 'tty' | 'zero' | 'random';
}

export type FsErr = 'ENOENT' | 'ENOTDIR' | 'EACCES' | 'EISDIR' | 'EEXIST' | 'ENOTEMPTY' | 'EINVAL' | 'ELOOP';

export const ERR_MSG: Record<FsErr, string> = {
  ENOENT: 'No such file or directory',
  ENOTDIR: 'Not a directory',
  EACCES: 'Permission denied',
  EISDIR: 'Is a directory',
  EEXIST: 'File exists',
  ENOTEMPTY: 'Directory not empty',
  EINVAL: 'Invalid argument',
  ELOOP: 'Too many levels of symbolic links',
};

export class FsError extends Error {
  constructor(public code: FsErr, public path: string) {
    super(ERR_MSG[code]);
  }
}

export interface User {
  name: string;
  uid: number;
  groups: string[];
  home: string;
}

export function joinPath(a: string, b: string): string {
  if (b.startsWith('/')) return b;
  if (a.endsWith('/')) return a + b;
  return a + '/' + b;
}

/** Normaliza una ruta absoluta: quita //, . y resuelve .. de forma léxica. */
export function normalize(p: string): string {
  const parts = p.split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return '/' + out.join('/');
}

export function dirname(p: string): string {
  if (p === '/') return '/';
  let s = p.replace(/\/+$/, '');
  if (s === '') return '/';
  const i = s.lastIndexOf('/');
  if (i < 0) return '.';
  if (i === 0) return '/';
  return s.slice(0, i).replace(/\/+$/, '') || '/';
}

export function basename(p: string): string {
  if (p === '/') return '/';
  const s = p.replace(/\/+$/, '');
  if (s === '') return '/';
  return s.slice(s.lastIndexOf('/') + 1);
}

let clockOverride: (() => number) | null = null;
export function setClock(f: (() => number) | null) {
  clockOverride = f;
}
export function now(): number {
  return clockOverride ? clockOverride() : Date.now();
}

export function cloneNode(n: VNode): VNode {
  const c: VNode = { ...n };
  if (n.children) {
    c.children = new Map();
    for (const [k, v] of n.children) c.children.set(k, cloneNode(v));
  }
  return c;
}

export class VFS {
  root: VNode;

  constructor(root?: VNode) {
    this.root = root ?? { type: 'dir', mode: 0o755, owner: 'root', group: 'root', mtime: now(), children: new Map() };
  }

  clone(): VFS {
    return new VFS(cloneNode(this.root));
  }

  /** Busca un nodo por ruta absoluta. Sigue ligas (la última solo si follow). */
  lookup(abs: string, follow = true, depth = 0): VNode {
    if (depth > 20) throw new FsError('ELOOP', abs);
    const parts = normalize(abs).split('/').filter(Boolean);
    let node = this.root;
    let cur = '/';
    for (let i = 0; i < parts.length; i++) {
      if (node.type === 'link') node = this.lookup(this.linkTarget(cur, node), true, depth + 1);
      if (node.type !== 'dir') throw new FsError('ENOTDIR', abs);
      const next = node.children!.get(parts[i]);
      if (!next) throw new FsError('ENOENT', abs);
      cur = joinPath(cur, parts[i]);
      node = next;
      if (node.type === 'link' && (follow || i < parts.length - 1)) {
        node = this.lookup(this.linkTarget(dirname(cur), node), true, depth + 1);
      }
    }
    return node;
  }

  private linkTarget(dir: string, link: VNode): string {
    return link.target!.startsWith('/') ? link.target! : normalize(joinPath(dir, link.target!));
  }

  tryLookup(abs: string, follow = true): VNode | null {
    try {
      return this.lookup(abs, follow);
    } catch {
      return null;
    }
  }

  exists(abs: string): boolean {
    return this.tryLookup(abs) !== null;
  }

  /** Ruta real (resolviendo ligas) para pwd -P y similares. */
  parentOf(abs: string): { dir: VNode; name: string } {
    const n = normalize(abs);
    const name = basename(n);
    const dir = this.lookup(dirname(n));
    if (dir.type !== 'dir') throw new FsError('ENOTDIR', abs);
    return { dir, name };
  }

  // ---- permisos ----
  can(node: VNode, user: User, what: 'r' | 'w' | 'x'): boolean {
    if (user.uid === 0) {
      if (what === 'x' && node.type === 'file') return (node.mode & 0o111) !== 0;
      return true;
    }
    const bit = what === 'r' ? 4 : what === 'w' ? 2 : 1;
    if (node.owner === user.name) return ((node.mode >> 6) & bit) !== 0;
    if (user.groups.includes(node.group)) return ((node.mode >> 3) & bit) !== 0;
    return (node.mode & bit) !== 0;
  }

  /** Verifica que se pueda atravesar cada carpeta del camino. */
  checkTraverse(abs: string, user: User) {
    const parts = normalize(abs).split('/').filter(Boolean);
    let cur = '/';
    for (let i = 0; i < parts.length - 1; i++) {
      cur = joinPath(cur, parts[i]);
      const n = this.tryLookup(cur);
      if (n && n.type === 'dir' && !this.can(n, user, 'x')) throw new FsError('EACCES', abs);
    }
  }

  // ---- operaciones ----
  readFile(abs: string, user?: User): string {
    const n = this.lookup(abs);
    if (n.type === 'dir') throw new FsError('EISDIR', abs);
    if (user) {
      this.checkTraverse(abs, user);
      if (!this.can(n, user, 'r')) throw new FsError('EACCES', abs);
    }
    return n.content ?? '';
  }

  /** Crea o reemplaza/agrega contenido de un archivo. */
  writeFile(abs: string, content: string, opts: { append?: boolean; user?: User; mode?: number } = {}): VNode {
    const user = opts.user;
    let n = this.tryLookup(abs);
    if (n) {
      if (n.type === 'dir') throw new FsError('EISDIR', abs);
      if (user && !this.can(n, user, 'w')) throw new FsError('EACCES', abs);
      if (n.dev) return n;
      n.content = opts.append ? (n.content ?? '') + content : content;
      n.mtime = now();
      return n;
    }
    // si es liga rota, se crea el destino
    const { dir, name } = this.parentOf(abs);
    if (user) {
      this.checkTraverse(abs, user);
      if (!this.can(dir, user, 'w')) throw new FsError('EACCES', abs);
    }
    n = {
      type: 'file',
      mode: opts.mode ?? 0o644,
      owner: user?.name ?? 'root',
      group: user?.name ?? 'root',
      mtime: now(),
      content,
    };
    dir.children!.set(name, n);
    dir.mtime = now();
    return n;
  }

  mkdir(abs: string, opts: { parents?: boolean; user?: User; mode?: number } = {}): VNode {
    const n = normalize(abs);
    if (opts.parents) {
      const parts = n.split('/').filter(Boolean);
      let cur = '';
      let last: VNode = this.root;
      for (const p of parts) {
        cur += '/' + p;
        const ex = this.tryLookup(cur);
        if (ex) {
          if (ex.type !== 'dir') throw new FsError('ENOTDIR', cur);
          last = ex;
          continue;
        }
        last = this.mkdir(cur, { user: opts.user, mode: opts.mode });
      }
      return last;
    }
    if (this.tryLookup(n, false)) throw new FsError('EEXIST', abs);
    const { dir, name } = this.parentOf(n);
    if (opts.user && !this.can(dir, opts.user, 'w')) throw new FsError('EACCES', abs);
    const node: VNode = {
      type: 'dir',
      mode: opts.mode ?? 0o755,
      owner: opts.user?.name ?? 'root',
      group: opts.user?.name ?? 'root',
      mtime: now(),
      children: new Map(),
    };
    dir.children!.set(name, node);
    dir.mtime = now();
    return node;
  }

  remove(abs: string, opts: { recursive?: boolean; user?: User; dirOnly?: boolean } = {}) {
    const n = normalize(abs);
    if (n === '/') throw new FsError('EACCES', abs);
    const node = this.lookup(n, false);
    const { dir, name } = this.parentOf(n);
    if (opts.user && !this.can(dir, opts.user, 'w')) throw new FsError('EACCES', abs);
    if (node.type === 'dir') {
      if (!opts.recursive && node.children!.size > 0) throw new FsError('ENOTEMPTY', abs);
    }
    dir.children!.delete(name);
    dir.mtime = now();
  }

  rename(from: string, to: string, user?: User) {
    const node = this.lookup(from, false);
    const src = this.parentOf(from);
    const dst = this.parentOf(to);
    if (user && (!this.can(src.dir, user, 'w') || !this.can(dst.dir, user, 'w'))) throw new FsError('EACCES', to);
    // no mover una carpeta dentro de sí misma
    if (node.type === 'dir' && (normalize(to) + '/').startsWith(normalize(from) + '/')) throw new FsError('EINVAL', to);
    src.dir.children!.delete(src.name);
    dst.dir.children!.set(dst.name, node);
    node.mtime = node.mtime;
    src.dir.mtime = dst.dir.mtime = now();
  }

  symlink(target: string, abs: string, user?: User) {
    if (this.tryLookup(abs, false)) throw new FsError('EEXIST', abs);
    const { dir, name } = this.parentOf(abs);
    if (user && !this.can(dir, user, 'w')) throw new FsError('EACCES', abs);
    dir.children!.set(name, {
      type: 'link',
      mode: 0o777,
      owner: user?.name ?? 'root',
      group: user?.name ?? 'root',
      mtime: now(),
      target,
    });
  }

  list(abs: string): string[] {
    const n = this.lookup(abs);
    if (n.type !== 'dir') throw new FsError('ENOTDIR', abs);
    return [...n.children!.keys()].sort(cmpC);
  }
}

export function cmpC(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function modeString(n: VNode): string {
  const t = n.type === 'dir' ? 'd' : n.type === 'link' ? 'l' : n.dev ? 'c' : '-';
  let s = t;
  for (let i = 2; i >= 0; i--) {
    const b = (n.mode >> (i * 3)) & 7;
    s += (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (b & 1 ? 'x' : '-');
  }
  return s;
}
