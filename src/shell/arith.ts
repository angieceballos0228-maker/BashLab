// Evaluador aritmético de bash: $(( )), (( )), let, índices de arreglos.

export class ArithError extends Error {
  constructor(public expr: string, public detail: string) {
    super(`${expr}: ${detail}`);
  }
}

export interface ArithEnv {
  get(name: string, idx?: string): string; // valor como texto ('' si no existe)
  set(name: string, value: number, idx?: string): void;
  isAssoc(name: string): boolean;
}

type Node =
  | { t: 'num'; v: number }
  | { t: 'var'; name: string; idx?: Node; rawIdx?: string }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node; pos: number }
  | { t: 'asg'; op: string; a: Node; b: Node }
  | { t: 'pre' | 'post'; op: string; a: Node }
  | { t: 'tern'; c: Node; a: Node; b: Node }
  | { t: 'comma'; a: Node; b: Node };

interface Tok {
  t: 'num' | 'id' | 'op' | 'end';
  v: string;
  pos: number;
}

const OPS = ['<<=', '>>=', '**', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '^=', '|=',
  '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '^', '|', '?', ':', ',', '(', ')', '[', ']'];

function tokenize(s: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      const m = /^[0-9]+#[0-9A-Za-z@_]+|^0[xX][0-9A-Fa-f]+|^[0-9]+[A-Za-z_0-9]*/.exec(s.slice(i))!;
      toks.push({ t: 'num', v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))!;
      toks.push({ t: 'id', v: m[0], pos: i });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => s.startsWith(o, i));
    if (!op) throw new ArithError(s, `syntax error: invalid arithmetic operator (error token is "${s.slice(i)}")`);
    toks.push({ t: 'op', v: op, pos: i });
    i += op.length;
  }
  toks.push({ t: 'end', v: '', pos: s.length });
  return toks;
}

export function parseNumber(v: string, expr: string): number {
  let m: RegExpExecArray | null;
  if ((m = /^([0-9]+)#([0-9A-Za-z@_]+)$/.exec(v))) {
    const base = parseInt(m[1], 10);
    if (base < 2 || base > 64) throw new ArithError(expr, `invalid arithmetic base (error token is "${v}")`);
    let n = 0;
    for (const ch of m[2]) {
      let d: number;
      if (/[0-9]/.test(ch)) d = ch.charCodeAt(0) - 48;
      else if (/[a-z]/.test(ch)) d = ch.charCodeAt(0) - 97 + 10;
      else if (/[A-Z]/.test(ch)) d = base <= 36 ? ch.charCodeAt(0) - 65 + 10 : ch.charCodeAt(0) - 65 + 36;
      else if (ch === '@') d = 62;
      else d = 63;
      if (d >= base) throw new ArithError(expr, `value too great for base (error token is "${v}")`);
      n = n * base + d;
    }
    return n;
  }
  if (/^0[xX][0-9A-Fa-f]+$/.test(v)) return parseInt(v.slice(2), 16);
  if (/^0[0-7]+$/.test(v)) return parseInt(v, 8);
  if (/^0[0-9]+$/.test(v)) throw new ArithError(expr, `value too great for base (error token is "${v}")`);
  if (/^[0-9]+$/.test(v)) return Number(v);
  throw new ArithError(expr, `value too great for base (error token is "${v}")`);
}

class P {
  i = 0;
  constructor(public toks: Tok[], public src: string) {}
  peek() {
    return this.toks[this.i];
  }
  next() {
    return this.toks[this.i++];
  }
  isOp(v: string) {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  rest(): string {
    return this.src.slice(this.peek().pos);
  }
  operandErr(): never {
    throw new ArithError(this.src, `syntax error: operand expected (error token is "${this.rest()}")`);
  }

  comma(): Node {
    let a = this.assign();
    while (this.isOp(',')) {
      this.next();
      a = { t: 'comma', a, b: this.assign() };
    }
    return a;
  }
  assign(): Node {
    const save = this.i;
    const a = this.ternary();
    const t = this.peek();
    if (t.t === 'op' && ['=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>=', '&=', '^=', '|='].includes(t.v)) {
      if (a.t !== 'var') {
        throw new ArithError(this.src, `attempted assignment to non-variable (error token is "${this.src.slice(t.pos)}")`);
      }
      this.next();
      const b = this.assign();
      return { t: 'asg', op: t.v, a, b };
    }
    void save;
    return a;
  }
  ternary(): Node {
    const c = this.bin(0);
    if (this.isOp('?')) {
      this.next();
      const a = this.assign();
      if (!this.isOp(':')) throw new ArithError(this.src, `syntax error in expression (error token is "${this.rest()}")`);
      this.next();
      const b = this.assign();
      return { t: 'tern', c, a, b };
    }
    return c;
  }
  static LEVELS = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  bin(level: number): Node {
    if (level >= P.LEVELS.length) return this.power();
    let a = this.bin(level + 1);
    for (;;) {
      const t = this.peek();
      if (t.t === 'op' && P.LEVELS[level].includes(t.v)) {
        this.next();
        const b = this.bin(level + 1);
        a = { t: 'bin', op: t.v, a, b, pos: t.pos };
      } else return a;
    }
  }
  power(): Node {
    const a = this.unary();
    if (this.isOp('**')) {
      const t = this.next();
      const b = this.power();
      return { t: 'bin', op: '**', a, b, pos: t.pos };
    }
    return a;
  }
  unary(): Node {
    const t = this.peek();
    if (t.t === 'op') {
      if (t.v === '++' || t.v === '--') {
        this.next();
        const a = this.unary();
        if (a.t !== 'var') this.operandErr();
        return { t: 'pre', op: t.v, a };
      }
      if (['!', '~', '+', '-'].includes(t.v)) {
        this.next();
        return { t: 'un', op: t.v, a: this.unary() };
      }
    }
    return this.postfix();
  }
  postfix(): Node {
    const a = this.primary();
    const t = this.peek();
    if (a.t === 'var' && t.t === 'op' && (t.v === '++' || t.v === '--')) {
      this.next();
      return { t: 'post', op: t.v, a };
    }
    return a;
  }
  primary(): Node {
    const t = this.peek();
    if (t.t === 'num') {
      this.next();
      return { t: 'num', v: parseNumber(t.v, this.src) };
    }
    if (t.t === 'id') {
      this.next();
      if (this.isOp('[')) {
        const open = this.next();
        // índice: hasta el ] que cierra
        let depth = 1;
        const startTok = this.i;
        while (depth > 0) {
          const x = this.peek();
          if (x.t === 'end') throw new ArithError(this.src, `syntax error: invalid arithmetic operator (error token is "${this.src.slice(open.pos)}")`);
          if (x.t === 'op' && x.v === '[') depth++;
          if (x.t === 'op' && x.v === ']') depth--;
          this.next();
        }
        const endTok = this.i - 1;
        const rawIdx = this.src.slice(this.toks[startTok].pos, this.toks[endTok].pos);
        const sub = new P([...this.toks.slice(startTok, endTok), { t: 'end', v: '', pos: this.toks[endTok].pos }], this.src);
        let idx: Node | undefined;
        if (startTok !== endTok) idx = sub.comma();
        return { t: 'var', name: t.v, idx, rawIdx };
      }
      return { t: 'var', name: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      this.next();
      const e = this.comma();
      if (!this.isOp(')')) throw new ArithError(this.src, `missing \`)' (error token is "${this.rest()}")`);
      this.next();
      return e;
    }
    this.operandErr();
  }
}

const parseCache = new Map<string, Node | null>();

export function evalArith(src: string, env: ArithEnv, depth = 0): number {
  if (depth > 64) throw new ArithError(src, 'expression recursion level exceeded');
  if (src.trim() === '') return 0;
  let ast = parseCache.get(src);
  if (ast === undefined) {
    const toks = tokenize(src);
    const p = new P(toks, src);
    ast = p.comma();
    if (p.peek().t !== 'end') {
      throw new ArithError(src, `syntax error in expression (error token is "${p.rest()}")`);
    }
    if (parseCache.size > 2000) parseCache.clear();
    parseCache.set(src, ast);
  }
  return new Ev(env, src, depth).ev(ast!);
}

function toInt(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}

function big(n: number): bigint {
  return BigInt(Math.trunc(n));
}
function fromBig(b: bigint): number {
  return Number(BigInt.asIntN(64, b));
}

class Ev {
  constructor(public env: ArithEnv, public src: string, public depth: number) {}

  idxStr(n: Node & { t: 'var' }): string | undefined {
    if (!n.idx && n.rawIdx === undefined) return undefined;
    if (this.env.isAssoc(n.name)) return (n.rawIdx ?? '').trim();
    return String(n.idx ? this.ev(n.idx) : 0);
  }

  read(n: Node & { t: 'var' }): number {
    const raw = this.env.get(n.name, this.idxStr(n)).trim();
    if (raw === '') return 0;
    if (/^-?[0-9]+$/.test(raw)) return Number(raw);
    return evalArith(raw, this.env, this.depth + 1);
  }

  write(n: Node & { t: 'var' }, v: number) {
    this.env.set(n.name, v, this.idxStr(n));
    return v;
  }

  ev(n: Node): number {
    switch (n.t) {
      case 'num': return n.v;
      case 'var': return this.read(n);
      case 'un': {
        const a = this.ev(n.a);
        if (n.op === '!') return a ? 0 : 1;
        if (n.op === '~') return fromBig(~big(a));
        if (n.op === '-') return -a;
        return a;
      }
      case 'pre': {
        const v = this.read(n.a as any) + (n.op === '++' ? 1 : -1);
        return this.write(n.a as any, v);
      }
      case 'post': {
        const v = this.read(n.a as any);
        this.write(n.a as any, v + (n.op === '++' ? 1 : -1));
        return v;
      }
      case 'tern': return this.ev(n.c) ? this.ev(n.a) : this.ev(n.b);
      case 'comma': this.ev(n.a); return this.ev(n.b);
      case 'asg': {
        const target = n.a as Node & { t: 'var' };
        const b = this.ev(n.b);
        if (n.op === '=') return this.write(target, b);
        const a = this.read(target);
        const op = n.op.slice(0, -1);
        return this.write(target, this.binop(op, a, b, this.src.length));
      }
      case 'bin': {
        if (n.op === '&&') return this.ev(n.a) && this.ev(n.b) ? 1 : 0;
        if (n.op === '||') return this.ev(n.a) || this.ev(n.b) ? 1 : 0;
        return this.binop(n.op, this.ev(n.a), this.ev(n.b), n.pos);
      }
    }
  }

  binop(op: string, a: number, b: number, pos: number): number {
    switch (op) {
      case '+': return toInt(a + b);
      case '-': return toInt(a - b);
      case '*': return fromBig(big(a) * big(b));
      case '/':
      case '%': {
        if (b === 0) {
          const rest = this.src.slice(pos + 1).trimStart();
          throw new ArithError(this.src, `division by 0 (error token is "${rest}")`);
        }
        return op === '/' ? Math.trunc(a / b) : a % b;
      }
      case '**': {
        if (b < 0) throw new ArithError(this.src, `exponent less than 0 (error token is "${this.src.slice(pos + 2).trimStart()}")`);
        return fromBig(big(a) ** big(b));
      }
      case '<<': return fromBig(big(a) << big(b));
      case '>>': return fromBig(big(a) >> big(b));
      case '&': return fromBig(big(a) & big(b));
      case '|': return fromBig(big(a) | big(b));
      case '^': return fromBig(big(a) ^ big(b));
      case '<': return a < b ? 1 : 0;
      case '>': return a > b ? 1 : 0;
      case '<=': return a <= b ? 1 : 0;
      case '>=': return a >= b ? 1 : 0;
      case '==': return a === b ? 1 : 0;
      case '!=': return a !== b ? 1 : 0;
    }
    throw new ArithError(this.src, 'syntax error');
  }
}
