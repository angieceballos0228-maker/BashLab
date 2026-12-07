// Parser de Bash escrito a mano (lexer y parser juntos, porque la gramática de
// bash depende del contexto). Produce el AST de ast.ts.

import type {
  Assign, AndOr, Command, Compound, CondExpr, FuncDef, List, ParamPart, Pipeline, Redir, SimpleCmd, Word, WordPart,
} from './ast';

export class ParseError extends Error {
  constructor(
    public kind: 'incomplete' | 'syntax',
    public lines: string[],
    public line: number,
    public token?: string,
  ) {
    super(lines.join('\n'));
  }
}

const RESERVED = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'case', 'esac', 'while', 'until', 'for', 'in', 'function',
  'select', '{', '}', '[[', '!', 'time',
]);

const OPS = [';;&', '<<<', '<<-', '&>>', '&&', '||', ';;', ';&', '|&', '>>', '>|', '>&', '<<', '<&', '<>', '&>', '|', '&', ';', '<', '>', '(', ')', '\n'];

const REDIR_RE = /^(\d+)?(&>>|&>|>>|>&|>\||<<<|<<-|<<|<&|<>|>|<)/;

const UNARY = new Set(['-a', '-b', '-c', '-d', '-e', '-f', '-g', '-h', '-k', '-p', '-r', '-s', '-t', '-u', '-w', '-x', '-O', '-G', '-L', '-S', '-N', '-z', '-n', '-o', '-v', '-R']);
const BINARY = new Set(['==', '=', '!=', '=~', '<', '>', '-eq', '-ne', '-lt', '-le', '-gt', '-ge', '-nt', '-ot', '-ef']);

const DECL = new Set(['declare', 'typeset', 'local', 'export', 'readonly']);

function isMeta(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === ';' || c === '&' || c === '|' || c === '<' || c === '>' || c === '(' || c === ')';
}

export interface ParseOpts {
  interactive?: boolean;
  lineBase?: number; // línea en la que empieza este texto
}

export class Parser {
  pos = 0;
  pending: Redir[] = [];
  private lineStarts: number[] = [0];
  interactive: boolean;
  lineBase: number;

  constructor(public src: string, opts: ParseOpts = {}) {
    this.interactive = !!opts.interactive;
    this.lineBase = opts.lineBase ?? 1;
    for (let i = 0; i < src.length; i++) if (src[i] === '\n') this.lineStarts.push(i + 1);
  }

  lineAt(pos: number = this.pos): number {
    let lo = 0, hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineStarts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + this.lineBase;
  }

  lineText(line: number): string {
    const i = line - this.lineBase;
    const s = this.lineStarts[i] ?? 0;
    const e = this.src.indexOf('\n', s);
    return this.src.slice(s, e < 0 ? undefined : e);
  }

  // ------------------------------------------------------------ errores
  eofError(what?: string, startPos?: number): never {
    if (this.interactive) throw new ParseError('incomplete', [], this.lineAt());
    const lines = [];
    if (what) lines.push(`unexpected EOF while looking for matching \`${what}'`);
    else lines.push('syntax error: unexpected end of file');
    throw new ParseError('syntax', lines, this.lineAt(startPos ?? this.src.length));
  }

  syntaxErr(tok?: string): never {
    const t = tok ?? this.tokenAt();
    if (t === '') this.eofError();
    throw new ParseError('syntax', [`syntax error near unexpected token \`${t}'`], this.lineAt(), t);
  }

  tokenAt(): string {
    this.skipBlanks();
    if (this.eof()) return '';
    const op = this.operator();
    if (op) return op === '\n' ? 'newline' : op;
    let e = this.pos;
    while (e < this.src.length && !isMeta(this.src[e])) e++;
    return this.src.slice(this.pos, e);
  }

  // ------------------------------------------------------------ bajo nivel
  eof(): boolean {
    return this.pos >= this.src.length;
  }

  skipBlanks() {
    for (;;) {
      const c = this.src[this.pos];
      if (c === ' ' || c === '\t') this.pos++;
      else if (c === '\\' && this.src[this.pos + 1] === '\n') this.pos += 2;
      else if (c === '#') {
        while (!this.eof() && this.src[this.pos] !== '\n') this.pos++;
      } else break;
    }
  }

  operator(): string | null {
    for (const op of OPS) if (this.src.startsWith(op, this.pos)) return op;
    return null;
  }

  consumeNewline() {
    this.pos++;
    if (this.pending.length) this.readHeredocs();
  }

  skipNewlines() {
    for (;;) {
      this.skipBlanks();
      if (this.src[this.pos] === '\n') this.consumeNewline();
      else break;
    }
  }

  /** Palabra reservada en la posición actual (sin consumir). */
  peekReserved(): string | null {
    this.skipBlanks();
    let e = this.pos;
    while (e < this.src.length && /[A-Za-z_\[\]{}!]/.test(this.src[e])) e++;
    if (e === this.pos) return null;
    const w = this.src.slice(this.pos, e);
    if (!RESERVED.has(w)) return null;
    if (e < this.src.length && !isMeta(this.src[e])) return null;
    return w;
  }

  expectReserved(w: string) {
    const r = this.peekReserved();
    if (r === w) {
      this.pos += w.length;
      return;
    }
    if (this.eof()) this.eofError();
    this.syntaxErr();
  }

  // ------------------------------------------------------------ nivel superior
  parseAll(): List {
    const items: List['items'] = [];
    for (;;) {
      const l = this.nextCommand();
      if (!l) break;
      items.push(...l.items);
    }
    return { t: 'list', items };
  }

  /** Lee el siguiente comando completo (hasta fin de línea). null = fin. */
  nextCommand(): List | null {
    this.skipNewlines();
    if (this.eof()) return null;
    const items: List['items'] = [];
    for (;;) {
      this.skipBlanks();
      if (this.eof()) break;
      if (this.src[this.pos] === '\n') {
        this.consumeNewline();
        break;
      }
      const rw = this.peekReserved();
      if (rw && ['then', 'else', 'elif', 'fi', 'do', 'done', 'esac', '}', 'in'].includes(rw)) this.syntaxErr(rw);
      const op = this.operator();
      if (op && op !== '(' && !REDIR_RE.test(this.src.slice(this.pos, this.pos + 4))) this.syntaxErr(op === '\n' ? 'newline' : op);
      const cmd = this.parseAndOr();
      this.skipBlanks();
      const sep = this.operator();
      if (sep === ';' || sep === '&') {
        this.pos++;
        items.push({ cmd, bg: sep === '&' });
        continue;
      }
      items.push({ cmd, bg: false });
      if (sep === '\n') {
        this.consumeNewline();
        break;
      }
      if (this.eof()) break;
      this.syntaxErr();
    }
    if (this.pending.length) this.eofError();
    return { t: 'list', items };
  }

  parseCompoundList(stop: (p: Parser) => boolean): List {
    const items: List['items'] = [];
    this.skipNewlines();
    for (;;) {
      this.skipBlanks();
      if (this.eof()) break;
      if (stop(this)) break;
      const cmd = this.parseAndOr();
      this.skipBlanks();
      const sep = this.operator();
      if (sep === ';' || sep === '&') {
        this.pos++;
        items.push({ cmd, bg: sep === '&' });
        this.skipNewlines();
        continue;
      }
      if (sep === '\n') {
        items.push({ cmd, bg: false });
        this.skipNewlines();
        continue;
      }
      items.push({ cmd, bg: false });
      break;
    }
    return { t: 'list', items };
  }

  parseAndOr(): AndOr {
    const line = this.lineAt();
    const first = this.parsePipeline();
    const rest: AndOr['rest'] = [];
    for (;;) {
      this.skipBlanks();
      const op = this.operator();
      if (op === '&&' || op === '||') {
        this.pos += 2;
        this.skipNewlines();
        if (this.eof()) this.eofError();
        rest.push({ op, p: this.parsePipeline() });
      } else break;
    }
    return { t: 'andor', first, rest, line };
  }

  parsePipeline(): Pipeline {
    this.skipBlanks();
    const line = this.lineAt();
    let negate = false;
    while (this.peekReserved() === '!') {
      this.pos++;
      negate = !negate;
      this.skipBlanks();
    }
    if (this.peekReserved() === 'time') {
      this.pos += 4;
    }
    const cmds: Command[] = [this.parseCommand()];
    for (;;) {
      this.skipBlanks();
      const op = this.operator();
      if (op === '|' || op === '|&') {
        this.pos += op.length;
        if (op === '|&') {
          const last = cmds[cmds.length - 1];
          const r: Redir = { fd: 2, op: '>&', target: litWord('1') };
          if (last.t === 'func') last.body.redirs.push(r);
          else last.redirs.push(r);
        }
        this.skipNewlines();
        if (this.eof()) this.eofError();
        cmds.push(this.parseCommand());
      } else break;
    }
    return { t: 'pipeline', cmds, negate, line };
  }

  parseCommand(): Command {
    this.skipBlanks();
    if (this.eof()) this.eofError();
    const line = this.lineAt();
    const op = this.operator();
    if (op === '(') {
      if (this.src.startsWith('((', this.pos)) {
        const save = this.pos;
        const c = this.tryArithCommand(line);
        if (c) return c;
        this.pos = save;
      }
      this.pos++;
      const body = this.parseCompoundList((p) => p.operator() === ')');
      this.skipBlanks();
      if (this.eof()) this.eofError();
      if (this.operator() !== ')') this.syntaxErr();
      this.pos++;
      return this.withRedirs({ t: 'subshell', body, redirs: [], line });
    }
    if (op && !REDIR_RE.test(this.src.slice(this.pos, this.pos + 4))) this.syntaxErr(op === '\n' ? 'newline' : op);
    const rw = this.peekReserved();
    if (rw) {
      switch (rw) {
        case 'if': return this.parseIf(line);
        case 'while': case 'until': return this.parseWhile(line, rw === 'until');
        case 'for': return this.parseFor(line);
        case 'select': return this.parseFor(line, true);
        case 'case': return this.parseCase(line);
        case '{': {
          this.pos++;
          const body = this.parseCompoundList((p) => p.peekReserved() === '}');
          this.expectReserved('}');
          return this.withRedirs({ t: 'group', body, redirs: [], line });
        }
        case '[[': {
          this.pos += 2;
          const expr = this.parseCondOr();
          this.skipCondBlanks();
          if (this.eof()) this.eofError();
          if (!this.src.startsWith(']]', this.pos) || !(isMeta(this.src[this.pos + 2]) || this.pos + 2 >= this.src.length)) {
            this.syntaxErr();
          }
          this.pos += 2;
          return this.withRedirs({ t: 'cond', expr, redirs: [], line });
        }
        case 'function': return this.parseFunctionKw(line);
        case '!': case 'time': break;
        default: this.syntaxErr(rw);
      }
    }
    return this.parseSimple(line);
  }

  withRedirs<T extends Compound>(c: T): T {
    for (;;) {
      this.skipBlanks();
      const r = this.tryRedirect();
      if (!r) break;
      c.redirs.push(r);
    }
    return c;
  }

  // ------------------------------------------------------------ compuestos
  parseIf(line: number): Compound {
    this.pos += 2;
    const clauses: { cond: List; body: List }[] = [];
    let elseBody: List | undefined;
    const stopThen = (p: Parser) => p.peekReserved() === 'then';
    const stopBody = (p: Parser) => ['elif', 'else', 'fi'].includes(p.peekReserved() ?? '');
    let cond = this.parseCompoundList(stopThen);
    if (!cond.items.length && !this.eof()) this.syntaxErr();
    this.expectReserved('then');
    let body = this.parseCompoundList(stopBody);
    if (!body.items.length && !this.eof()) this.syntaxErr();
    clauses.push({ cond, body });
    for (;;) {
      const r = this.peekReserved();
      if (r === 'elif') {
        this.pos += 4;
        cond = this.parseCompoundList(stopThen);
        this.expectReserved('then');
        body = this.parseCompoundList(stopBody);
        if (!body.items.length && !this.eof()) this.syntaxErr();
        clauses.push({ cond, body });
      } else if (r === 'else') {
        this.pos += 4;
        elseBody = this.parseCompoundList((p) => p.peekReserved() === 'fi');
        if (!elseBody.items.length && !this.eof()) this.syntaxErr();
        this.expectReserved('fi');
        break;
      } else {
        this.expectReserved('fi');
        break;
      }
    }
    return this.withRedirs({ t: 'if', clauses, else: elseBody, redirs: [], line });
  }

  parseWhile(line: number, until: boolean): Compound {
    this.pos += until ? 5 : 5;
    const cond = this.parseCompoundList((p) => p.peekReserved() === 'do');
    if (!cond.items.length && !this.eof()) this.syntaxErr();
    this.expectReserved('do');
    const body = this.parseCompoundList((p) => p.peekReserved() === 'done');
    if (!body.items.length && !this.eof()) this.syntaxErr();
    this.expectReserved('done');
    return this.withRedirs({ t: 'while', until, cond, body, redirs: [], line });
  }

  parseFor(line: number, select = false): Compound {
    this.pos += select ? 6 : 3;
    this.skipBlanks();
    if (!select && this.src.startsWith('((', this.pos)) {
      this.pos += 2;
      const inner = this.readArithText();
      const parts = splitTopLevel(inner, ';');
      if (parts.length !== 3) this.syntaxErr('((');
      const [init, cond, step] = parts.map((t) => this.subWord(t, 'arith'));
      this.skipBlanks();
      if (this.src[this.pos] === ';') this.pos++;
      this.skipNewlines();
      let body: List;
      if (this.peekReserved() === '{') {
        this.pos++;
        body = this.parseCompoundList((p) => p.peekReserved() === '}');
        this.expectReserved('}');
      } else {
        this.expectReserved('do');
        body = this.parseCompoundList((p) => p.peekReserved() === 'done');
        this.expectReserved('done');
      }
      return this.withRedirs({ t: 'cfor', init, cond, step, body, redirs: [], line });
    }
    const nameW = this.readWord();
    if (!nameW) {
      if (this.eof()) this.eofError();
      this.syntaxErr();
    }
    const name = nameW.text;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new ParseError('syntax', [`\`${name}': not a valid identifier`], this.lineAt());
    }
    this.skipBlanks();
    let words: Word[] | null = null;
    if (this.src[this.pos] === '\n') this.skipNewlines();
    if (this.peekReserved() === 'in') {
      this.pos += 2;
      words = [];
      for (;;) {
        this.skipBlanks();
        if (this.eof()) this.eofError();
        const op = this.operator();
        if (op === ';' || op === '\n') {
          if (op === ';') this.pos++;
          break;
        }
        if (op) this.syntaxErr();
        const w = this.readWord();
        if (!w) this.syntaxErr();
        words.push(w);
      }
    } else if (this.src[this.pos] === ';') this.pos++;
    this.skipNewlines();
    if (this.eof()) this.eofError();
    let body: List;
    if (this.peekReserved() === '{') {
      this.pos++;
      body = this.parseCompoundList((p) => p.peekReserved() === '}');
      this.expectReserved('}');
    } else {
      this.expectReserved('do');
      body = this.parseCompoundList((p) => p.peekReserved() === 'done');
      if (!body.items.length && !this.eof()) this.syntaxErr();
      this.expectReserved('done');
    }
    if (select) return this.withRedirs({ t: 'select', name, words, body, redirs: [], line });
    return this.withRedirs({ t: 'for', name, words, body, redirs: [], line });
  }

  parseCase(line: number): Compound {
    this.pos += 4;
    this.skipBlanks();
    const word = this.readWord();
    if (!word) {
      if (this.eof()) this.eofError();
      this.syntaxErr();
    }
    this.skipNewlines();
    if (this.eof()) this.eofError();
    this.expectReserved('in');
    const items: { patterns: Word[]; body: List; term: string }[] = [];
    for (;;) {
      this.skipNewlines();
      if (this.eof()) this.eofError();
      if (this.peekReserved() === 'esac') {
        this.pos += 4;
        break;
      }
      if (this.src[this.pos] === '(') this.pos++;
      const patterns: Word[] = [];
      for (;;) {
        this.skipBlanks();
        if (this.eof()) this.eofError();
        const w = this.readWord(false, true);
        if (!w) this.syntaxErr();
        patterns.push(w);
        this.skipBlanks();
        if (this.src[this.pos] === '|') {
          this.pos++;
          continue;
        }
        if (this.src[this.pos] === ')') {
          this.pos++;
          break;
        }
        if (this.eof()) this.eofError();
        this.syntaxErr();
      }
      const body = this.parseCompoundList((p) => {
        const o = p.operator();
        return o === ';;' || o === ';&' || o === ';;&' || p.peekReserved() === 'esac';
      });
      this.skipBlanks();
      const o = this.operator();
      let term = ';;';
      if (o === ';;' || o === ';&' || o === ';;&') {
        this.pos += o.length;
        term = o;
      } else if (this.peekReserved() !== 'esac') {
        if (this.eof()) this.eofError();
        this.syntaxErr();
      }
      items.push({ patterns, body, term });
    }
    return this.withRedirs({ t: 'case', word, items, redirs: [], line });
  }

  parseFunctionKw(line: number): FuncDef {
    const start = this.pos;
    this.pos += 8;
    this.skipBlanks();
    const w = this.readWord();
    if (!w) this.syntaxErr();
    this.skipBlanks();
    if (this.src.startsWith('()', this.pos)) this.pos += 2;
    else if (this.src[this.pos] === '(') {
      this.pos++;
      this.skipBlanks();
      if (this.src[this.pos] !== ')') this.syntaxErr();
      this.pos++;
    }
    return this.funcBody(w.text, line, start);
  }

  funcBody(name: string, line: number, start: number): FuncDef {
    this.skipNewlines();
    if (this.eof()) this.eofError();
    const body = this.parseCommand();
    if (body.t === 'simple' || body.t === 'func') this.syntaxErr(body.t === 'simple' ? body.words[0]?.text : undefined);
    return { t: 'func', name, body, line, src: this.src.slice(start, this.pos) };
  }

  tryArithCommand(line: number): Compound | null {
    this.pos += 2;
    const startPos = this.pos;
    let depth = 0;
    let i = this.pos;
    for (; i < this.src.length; i++) {
      const c = this.src[i];
      if (c === '(') depth++;
      else if (c === ')') {
        if (depth === 0) {
          if (this.src[i + 1] === ')') break;
          return null; // era ( ( ... ) ...)
        }
        depth--;
      }
    }
    if (i >= this.src.length) this.eofError();
    const text = this.src.slice(startPos, i);
    this.pos = i + 2;
    return this.withRedirs({ t: 'arithcmd', expr: this.subWord(text, 'arith'), redirs: [], line });
  }

  readArithText(): string {
    // posición justo después de (( ; regresa el texto hasta los )) que cierran
    let depth = 0;
    const start = this.pos;
    for (let i = this.pos; i < this.src.length; i++) {
      const c = this.src[i];
      if (c === '(') depth++;
      else if (c === ')') {
        if (depth === 0 && this.src[i + 1] === ')') {
          this.pos = i + 2;
          return this.src.slice(start, i);
        }
        depth--;
      }
    }
    this.pos = this.src.length;
    this.eofError();
  }

  // ------------------------------------------------------------ [[ ]]
  skipCondBlanks() {
    for (;;) {
      this.skipBlanks();
      if (this.src[this.pos] === '\n') this.consumeNewline();
      else break;
    }
  }

  condTok(): string | null {
    this.skipCondBlanks();
    if (this.eof()) return null;
    if (this.src.startsWith('&&', this.pos)) return '&&';
    if (this.src.startsWith('||', this.pos)) return '||';
    const c = this.src[this.pos];
    if (c === '(' || c === ')') return c;
    if (c === '!' && isMeta(this.src[this.pos + 1])) return '!';
    if (this.src.startsWith(']]', this.pos) && (isMeta(this.src[this.pos + 2]) || this.pos + 2 >= this.src.length)) return ']]';
    return null;
  }

  parseCondOr(): CondExpr {
    let a = this.parseCondAnd();
    while (this.condTok() === '||') {
      this.pos += 2;
      a = { t: 'or', a, b: this.parseCondAnd() };
    }
    return a;
  }

  parseCondAnd(): CondExpr {
    let a = this.parseCondNot();
    while (this.condTok() === '&&') {
      this.pos += 2;
      a = { t: 'and', a, b: this.parseCondNot() };
    }
    return a;
  }

  parseCondNot(): CondExpr {
    if (this.condTok() === '!') {
      this.pos++;
      return { t: 'not', a: this.parseCondNot() };
    }
    return this.parseCondPrimary();
  }

  condWord(): Word {
    this.skipCondBlanks();
    if (this.eof()) this.eofError();
    const c = this.src[this.pos];
    if (c === '<' || c === '>') {
      this.pos++;
      return litWord(c);
    }
    const t = this.condTok();
    if (t === ']]' || t === '&&' || t === '||' || t === ')') this.syntaxErr(t);
    const w = this.readWord();
    if (!w) this.syntaxErr();
    return w;
  }

  parseCondPrimary(): CondExpr {
    const t = this.condTok();
    if (t === null && this.eof()) this.eofError();
    if (t === '(') {
      this.pos++;
      const e = this.parseCondOr();
      if (this.condTok() !== ')') this.syntaxErr();
      this.pos++;
      return e;
    }
    const w1 = this.condWord();
    const isPlain = w1.parts.length === 1 && w1.parts[0].k === 'lit';
    if (isPlain && UNARY.has(w1.text)) {
      const nt = this.condTok();
      if (nt !== ']]' && nt !== '&&' && nt !== '||' && nt !== ')') {
        return { t: 'un', op: w1.text, a: this.condWord() };
      }
    }
    // operador binario?
    this.skipCondBlanks();
    const save = this.pos;
    if (this.src[this.pos] === '<' || this.src[this.pos] === '>') {
      const op = this.src[this.pos];
      this.pos++;
      return { t: 'bin', op, a: w1, b: this.condWord() };
    }
    if (this.condTok() === null && !this.eof()) {
      let e = this.pos;
      while (e < this.src.length && !isMeta(this.src[e])) e++;
      const op = this.src.slice(this.pos, e);
      if (BINARY.has(op)) {
        this.pos = e;
        if (op === '=~') {
          this.skipBlanks();
          return { t: 'bin', op, a: w1, b: this.readRegexWord() };
        }
        return { t: 'bin', op, a: w1, b: this.condWord() };
      }
      if (op !== ']]') {
        // en bash: "conditional binary operator expected"
        this.pos = save;
        throw new ParseError('syntax', ['conditional binary operator expected', `syntax error near \`${op}'`], this.lineAt(), op);
      }
    }
    return { t: 'word', a: w1 };
  }

  readRegexWord(): Word {
    const start = this.pos;
    const parts: WordPart[] = [];
    let lit = '';
    let depth = 0;
    const flush = () => {
      if (lit) parts.push({ k: 'lit', v: lit });
      lit = '';
    };
    while (!this.eof()) {
      const c = this.src[this.pos];
      if ((c === ' ' || c === '\t' || c === '\n') && depth === 0) break;
      if (c === '(') depth++;
      if (c === ')') {
        if (depth === 0) break;
        depth--;
      }
      if (c === '\\' && this.pos + 1 < this.src.length) {
        flush();
        parts.push({ k: 'esc', v: this.src[this.pos + 1] });
        this.pos += 2;
        continue;
      }
      if (c === "'" || c === '"' || c === '$' || c === '`') {
        flush();
        parts.push(this.readSpecial(c, false));
        continue;
      }
      lit += c;
      this.pos++;
    }
    flush();
    if (!parts.length) this.syntaxErr();
    return { parts, text: this.src.slice(start, this.pos) };
  }

  // ------------------------------------------------------------ comando simple
  parseSimple(line: number): Command {
    const start = this.pos;
    const assigns: Assign[] = [];
    const words: Word[] = [];
    const redirs: Redir[] = [];
    let declMode = false;
    for (;;) {
      this.skipBlanks();
      if (this.eof()) break;
      const r = this.tryRedirect();
      if (r) {
        redirs.push(r);
        continue;
      }
      if (this.operator()) {
        if (words.length === 1 && !assigns.length && this.src[this.pos] === '(') {
          // definición de función nombre()
          const save = this.pos;
          this.pos++;
          this.skipBlanks();
          if (this.src[this.pos] === ')') {
            this.pos++;
            const name = words[0].text;
            if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) this.syntaxErr('(');
            return this.funcBody(name, line, start);
          }
          this.pos = save;
          this.syntaxErr('(');
        }
        break;
      }
      if (words.length === 0 || declMode) {
        const a = this.tryAssignment();
        if (a) {
          if (declMode) words.push({ parts: [], text: a.text, assign: a });
          else assigns.push(a);
          continue;
        }
      }
      const w = this.readWord(words.length === 0);
      if (!w) break;
      if (words.length === 0 && w.parts.length === 1 && w.parts[0].k === 'lit' && DECL.has(w.text)) declMode = true;
      words.push(w);
    }
    if (!words.length && !assigns.length && !redirs.length) {
      if (this.eof()) this.eofError();
      this.syntaxErr();
    }
    return { t: 'simple', assigns, words, redirs, line };
  }

  tryAssignment(): Assign | null {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(\[)?/.exec(this.src.slice(this.pos, this.pos + 256));
    if (!m) return null;
    const start = this.pos;
    let p = this.pos + m[1].length;
    let index: Word | undefined;
    if (m[2]) {
      let depth = 0;
      let q = p;
      for (; q < this.src.length; q++) {
        const c = this.src[q];
        if (c === '[') depth++;
        else if (c === ']') {
          depth--;
          if (depth === 0) break;
        } else if (c === '\n') return null;
      }
      if (q >= this.src.length) return null;
      const idxText = this.src.slice(p + 1, q);
      p = q + 1;
      if (!(this.src[p] === '=' || this.src.startsWith('+=', p))) return null;
      index = this.subWord(idxText, 'arith');
    }
    let append = false;
    if (this.src.startsWith('+=', p)) {
      append = true;
      p += 2;
    } else if (this.src[p] === '=') p++;
    else return null;
    this.pos = p;
    const a: Assign = { name: m[1], index, append, text: '' };
    if (this.src[this.pos] === '(' && !index) {
      this.pos++;
      a.array = [];
      for (;;) {
        this.skipNewlines();
        if (this.eof()) this.eofError();
        if (this.src[this.pos] === ')') {
          this.pos++;
          break;
        }
        let key: Word | undefined;
        if (this.src[this.pos] === '[') {
          const close = this.src.indexOf(']', this.pos);
          if (close > 0 && this.src[close + 1] === '=') {
            key = this.subWord(this.src.slice(this.pos + 1, close), 'arith');
            this.pos = close + 2;
          }
        }
        const kc = this.src[this.pos];
        const w = key && (kc === undefined || /[ \t\n)]/.test(kc)) ? { parts: [], text: '' } : this.readWord() ?? { parts: [], text: '' };
        if (!key && !w.parts.length && this.operator() && this.src[this.pos] !== ')') this.syntaxErr();
        a.array.push({ key, value: w });
      }
    } else {
      const nc = this.src[this.pos];
      a.value = nc === undefined || /[ \t\n;&|<>()]/.test(nc) ? { parts: [], text: '' } : this.readWord(true) ?? { parts: [], text: '' };
    }
    a.text = this.src.slice(start, this.pos);
    return a;
  }

  tryRedirect(): Redir | null {
    const m = REDIR_RE.exec(this.src.slice(this.pos, this.pos + 8));
    if (!m) return null;
    const fd = m[1] !== undefined ? parseInt(m[1], 10) : undefined;
    const op = m[2];
    if (op === '<' && this.src[this.pos + m[0].length] === '(') return null; // <( ) no soportado
    this.pos += m[0].length;
    this.skipBlanks();
    if (this.eof()) this.eofError();
    if (this.operator()) this.syntaxErr();
    const target = this.readWord();
    if (!target) this.syntaxErr();
    const r: Redir = { fd, op, target };
    if (op === '<<' || op === '<<-') {
      let delim = '';
      let quoted = false;
      for (const p of target.parts) {
        if (p.k === 'lit') delim += p.v;
        else if (p.k === 'sq' || p.k === 'esc' || p.k === 'ansi') {
          delim += p.v;
          quoted = true;
        } else if (p.k === 'dq') {
          quoted = true;
          delim += p.parts.map((x) => (x.k === 'lit' || x.k === 'esc' ? x.v : '')).join('');
        } else delim += '$' + ((p as ParamPart).name ?? '');
      }
      r.heredoc = { body: { parts: [], text: '' }, quoted, delim, strip: op === '<<-' };
      this.pending.push(r);
    }
    return r;
  }

  readHeredocs() {
    const list = this.pending;
    this.pending = [];
    for (const r of list) {
      const h = r.heredoc!;
      let body = '';
      const bodyLine = this.lineAt();
      for (;;) {
        if (this.eof()) {
          if (this.interactive) {
            this.pending = list.slice(list.indexOf(r));
            throw new ParseError('incomplete', [], this.lineAt());
          }
          break; // bash solo advierte
        }
        let e = this.src.indexOf('\n', this.pos);
        if (e < 0) e = this.src.length;
        let text = this.src.slice(this.pos, e);
        this.pos = Math.min(e + 1, this.src.length);
        if (h.strip) text = text.replace(/^\t+/, '');
        if (text === h.delim || text === h.delim + '\r') break;
        body += text + '\n';
      }
      if (h.quoted) h.body = { parts: [{ k: 'sq', v: body }], text: body };
      else h.body = this.subWord(body, 'heredoc', bodyLine);
    }
  }

  // ------------------------------------------------------------ palabras
  /** Lee una palabra hasta un metacarácter sin comillas. */
  readWord(cmdPos = false, casePattern = false): Word | null {
    this.skipBlanks();
    const start = this.pos;
    const parts: WordPart[] = [];
    let lit = '';
    const flush = () => {
      if (lit) parts.push({ k: 'lit', v: lit });
      lit = '';
    };
    // tilde al inicio
    if (this.src[this.pos] === '~') {
      const m = /^~([A-Za-z0-9_.-]*)(?=$|[\/\s;&|<>()]|:)/.exec(this.src.slice(this.pos, this.pos + 64));
      if (m) {
        parts.push({ k: 'tilde', user: m[1] });
        this.pos += m[0].length;
      }
    }
    while (!this.eof()) {
      const c = this.src[this.pos];
      if (isMeta(c)) {
        if (casePattern && c === '|') break;
        break;
      }
      if (c === '\\') {
        const n = this.src[this.pos + 1];
        if (n === '\n') {
          this.pos += 2;
          continue;
        }
        if (n === undefined) {
          if (this.interactive) this.eofError();
          lit += '\\';
          this.pos++;
          continue;
        }
        flush();
        parts.push({ k: 'esc', v: n });
        this.pos += 2;
        continue;
      }
      if (c === "'" || c === '"' || c === '$' || c === '`') {
        flush();
        parts.push(this.readSpecial(c, false));
        continue;
      }
      lit += c;
      this.pos++;
    }
    flush();
    if (this.pos === start) return null;
    void cmdPos;
    return { parts, text: this.src.slice(start, this.pos) };
  }

  /** Lee comillas, $... o `...` (la posición está sobre el carácter). */
  readSpecial(c: string, inDq: boolean): WordPart {
    if (c === "'") {
      const e = this.src.indexOf("'", this.pos + 1);
      if (e < 0) {
        const sp = this.pos;
        this.pos = this.src.length;
        this.eofError("'", sp);
      }
      const v = this.src.slice(this.pos + 1, e);
      this.pos = e + 1;
      return { k: 'sq', v };
    }
    if (c === '"') return this.readDq();
    if (c === '`') return this.readBacktick();
    return this.readDollar(inDq);
  }

  readDq(): WordPart {
    const sp = this.pos;
    this.pos++;
    const parts: WordPart[] = [];
    let lit = '';
    const flush = () => {
      if (lit) parts.push({ k: 'lit', v: lit });
      lit = '';
    };
    for (;;) {
      if (this.eof()) this.eofError('"', sp);
      const c = this.src[this.pos];
      if (c === '"') {
        this.pos++;
        break;
      }
      if (c === '\\') {
        const n = this.src[this.pos + 1];
        if (n === '\n') {
          this.pos += 2;
          continue;
        }
        if (n === '$' || n === '`' || n === '"' || n === '\\') {
          flush();
          parts.push({ k: 'esc', v: n });
          this.pos += 2;
          continue;
        }
        lit += '\\';
        this.pos++;
        continue;
      }
      if (c === '$' || c === '`') {
        const p = this.readSpecial(c, true);
        if (p.k === 'lit') lit += p.v;
        else {
          flush();
          parts.push(p);
        }
        continue;
      }
      lit += c;
      this.pos++;
    }
    flush();
    return { k: 'dq', parts };
  }

  readBacktick(): WordPart {
    const start = this.pos;
    this.pos++;
    let inner = '';
    for (;;) {
      if (this.eof()) this.eofError('`', start);
      const c = this.src[this.pos];
      if (c === '`') {
        this.pos++;
        break;
      }
      if (c === '\\' && ['$', '`', '\\'].includes(this.src[this.pos + 1])) {
        inner += this.src[this.pos + 1];
        this.pos += 2;
        continue;
      }
      inner += c;
      this.pos++;
    }
    const sub = new Parser(inner, { lineBase: this.lineAt(start), interactive: false });
    const body = sub.parseAll();
    return { k: 'cmd', src: inner, body, backtick: true };
  }

  readDollar(inDq: boolean): WordPart {
    const n = this.src[this.pos + 1];
    if (n === "'" && !inDq) {
      // $'...'
      let i = this.pos + 2;
      let raw = '';
      for (;;) {
        if (i >= this.src.length) {
          this.pos = i;
          this.eofError("'");
        }
        const ch = this.src[i];
        if (ch === "'") break;
        if (ch === '\\' && i + 1 < this.src.length) {
          raw += ch + this.src[i + 1];
          i += 2;
          continue;
        }
        raw += ch;
        i++;
      }
      this.pos = i + 1;
      return { k: 'ansi', v: decodeAnsiC(raw) };
    }
    if (n === '"' && !inDq) {
      this.pos++;
      return this.readDq();
    }
    if (n === '(') {
      if (this.src[this.pos + 2] === '(') {
        // $(( ... ))
        const save = this.pos;
        this.pos += 3;
        let depth = 0;
        let i = this.pos;
        for (; i < this.src.length; i++) {
          const ch = this.src[i];
          if (ch === '(') depth++;
          else if (ch === ')') {
            if (depth === 0) break;
            depth--;
          }
        }
        if (i < this.src.length && this.src[i + 1] === ')') {
          const text = this.src.slice(this.pos, i);
          this.pos = i + 2;
          return { k: 'arith', expr: this.subWord(text, 'arith') };
        }
        if (i >= this.src.length) this.eofError();
        this.pos = save; // era $( ( ... ) )
      }
      const start = this.pos + 2;
      this.pos += 2;
      const body = this.parseCompoundList((p) => p.operator() === ')');
      this.skipBlanks();
      if (this.eof()) this.eofError('(');
      if (this.src[this.pos] !== ')') this.syntaxErr();
      const src = this.src.slice(start, this.pos);
      this.pos++;
      return { k: 'cmd', src, body };
    }
    if (n === '{') return this.readBraceParam();
    if (n !== undefined && /[A-Za-z_]/.test(n)) {
      let e = this.pos + 1;
      while (e < this.src.length && /[A-Za-z0-9_]/.test(this.src[e])) e++;
      const name = this.src.slice(this.pos + 1, e);
      this.pos = e;
      return { k: 'param', name, braced: false };
    }
    if (n !== undefined && /[0-9@*#?$!\-]/.test(n)) {
      this.pos += 2;
      return { k: 'param', name: n, braced: false };
    }
    this.pos++;
    return { k: 'lit', v: '$' };
  }

  readBraceParam(): WordPart {
    const startPos = this.pos;
    this.pos += 2;
    const p: ParamPart = { k: 'param', name: '', braced: true };
    const s = this.src;
    const readName = (): string => {
      const c = s[this.pos];
      if (c !== undefined && /[A-Za-z_]/.test(c)) {
        let e = this.pos;
        while (e < s.length && /[A-Za-z0-9_]/.test(s[e])) e++;
        const nm = s.slice(this.pos, e);
        this.pos = e;
        return nm;
      }
      if (c !== undefined && /[0-9]/.test(c)) {
        let e = this.pos;
        while (e < s.length && /[0-9]/.test(s[e])) e++;
        const nm = s.slice(this.pos, e);
        this.pos = e;
        return nm;
      }
      if (c !== undefined && /[@*#?$!\-]/.test(c)) {
        this.pos++;
        return c;
      }
      return '';
    };
    const readIndex = () => {
      if (s[this.pos] !== '[') return;
      let depth = 0;
      let i = this.pos;
      for (; i < s.length; i++) {
        if (s[i] === '[') depth++;
        else if (s[i] === ']') {
          depth--;
          if (depth === 0) break;
        }
      }
      if (i >= s.length) this.eofError('}');
      const t = s.slice(this.pos + 1, i);
      p.index = t === '@' || t === '*' ? t : this.subWord(t, 'arith');
      this.pos = i + 1;
    };
    const badSub = (): never => {
      let e = this.pos;
      while (e < s.length && s[e] !== '}') e++;
      throw new ParseError('syntax', [`${s.slice(startPos, e + 1)}: bad substitution`], this.lineAt());
    };
    if (s[this.pos] === '#' && s[this.pos + 1] !== '}') {
      this.pos++;
      p.op = 'len';
      p.name = readName();
      if (!p.name) badSub();
      readIndex();
      if (s[this.pos] !== '}') badSub();
      this.pos++;
      return p;
    }
    if (s[this.pos] === '!' && /[A-Za-z_]/.test(s[this.pos + 1] ?? '')) {
      this.pos++;
      p.name = readName();
      readIndex();
      if (p.index === '@' || p.index === '*') p.op = 'keys';
      else p.op = 'indirect';
      if (s[this.pos] !== '}') badSub();
      this.pos++;
      return p;
    }
    p.name = readName();
    if (!p.name) {
      if (this.pos >= s.length) this.eofError('}');
      badSub();
    }
    readIndex();
    if (this.pos >= s.length) this.eofError('}');
    if (s[this.pos] === '}') {
      this.pos++;
      return p;
    }
    const ops = [':-', ':=', ':+', ':?', '##', '%%', '//', '/#', '/%', '^^', ',,', '-', '=', '+', '?', '#', '%', '/', '^', ',', ':'];
    const op = ops.find((o) => s.startsWith(o, this.pos));
    if (!op) return badSub();
    this.pos += op.length;
    p.op = op;
    if (op === ':') {
      p.arg = this.readParamArg([':', '}']);
      if (s[this.pos] === ':') {
        this.pos++;
        p.arg2 = this.readParamArg(['}']);
      }
    } else if (op === '/' || op === '//' || op === '/#' || op === '/%') {
      p.arg = this.readParamArg(['/', '}']);
      if (s[this.pos] === '/') {
        this.pos++;
        p.arg2 = this.readParamArg(['}']);
      }
    } else {
      p.arg = this.readParamArg(['}']);
    }
    if (s[this.pos] !== '}') this.eofError('}');
    this.pos++;
    return p;
  }

  /** Lee el argumento de ${var op arg} hasta uno de los terminadores. */
  readParamArg(stops: string[]): Word {
    const start = this.pos;
    const parts: WordPart[] = [];
    let lit = '';
    const flush = () => {
      if (lit) parts.push({ k: 'lit', v: lit });
      lit = '';
    };
    let depth = 0;
    for (;;) {
      if (this.eof()) this.eofError('}');
      const c = this.src[this.pos];
      if (depth === 0 && stops.includes(c)) break;
      if (c === '{') depth++;
      if (c === '}') depth--;
      if (c === '\\') {
        flush();
        parts.push({ k: 'esc', v: this.src[this.pos + 1] ?? '' });
        this.pos += 2;
        continue;
      }
      if (c === "'" || c === '"' || c === '$' || c === '`') {
        flush();
        parts.push(this.readSpecial(c, false));
        continue;
      }
      lit += c;
      this.pos++;
    }
    flush();
    return { parts, text: this.src.slice(start, this.pos) };
  }

  /** Analiza un texto suelto como palabra (aritmética, here-doc). */
  subWord(text: string, mode: 'arith' | 'heredoc', lineBase?: number): Word {
    const sub = new Parser(text, { lineBase: lineBase ?? this.lineAt(), interactive: false });
    const parts: WordPart[] = [];
    let lit = '';
    const flush = () => {
      if (lit) parts.push({ k: 'lit', v: lit });
      lit = '';
    };
    while (!sub.eof()) {
      const c = sub.src[sub.pos];
      if (c === '\\') {
        const n = sub.src[sub.pos + 1];
        if (n === '\n') {
          sub.pos += 2;
          continue;
        }
        if (n === '$' || n === '`' || n === '\\' || (mode === 'arith' && n === '"')) {
          flush();
          parts.push({ k: 'esc', v: n });
          sub.pos += 2;
          continue;
        }
        lit += '\\';
        sub.pos++;
        continue;
      }
      if (c === '$' || c === '`') {
        const p = sub.readSpecial(c, true);
        if (p.k === 'lit') lit += p.v;
        else {
          flush();
          parts.push(p);
        }
        continue;
      }
      if (mode === 'arith' && (c === '"' || c === "'")) {
        flush();
        parts.push(sub.readSpecial(c, false));
        continue;
      }
      lit += c;
      sub.pos++;
    }
    flush();
    return { parts: mode === 'heredoc' ? [{ k: 'dq', parts }] : parts, text };
  }
}

export function litWord(v: string): Word {
  return { parts: [{ k: 'lit', v }], text: v };
}

function splitTopLevel(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const c of s) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === sep && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

export function decodeAnsiC(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = raw[++i];
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case 'a': out += '\x07'; break;
      case 'b': out += '\b'; break;
      case 'e': case 'E': out += '\x1b'; break;
      case 'f': out += '\f'; break;
      case 'v': out += '\v'; break;
      case '\\': out += '\\'; break;
      case "'": out += "'"; break;
      case '"': out += '"'; break;
      case '?': out += '?'; break;
      case 'x': {
        const m = /^[0-9a-fA-F]{1,2}/.exec(raw.slice(i + 1));
        if (m) {
          out += String.fromCharCode(parseInt(m[0], 16));
          i += m[0].length;
        } else out += '\\x';
        break;
      }
      case 'u': case 'U': {
        const m = new RegExp(`^[0-9a-fA-F]{1,${n === 'u' ? 4 : 8}}`).exec(raw.slice(i + 1));
        if (m) {
          out += String.fromCodePoint(parseInt(m[0], 16));
          i += m[0].length;
        } else out += '\\' + n;
        break;
      }
      case 'c': {
        const ch = raw[++i];
        out += ch ? String.fromCharCode(ch.toUpperCase().charCodeAt(0) & 31) : '';
        break;
      }
      default:
        if (n !== undefined && /[0-7]/.test(n)) {
          const m = /^[0-7]{1,3}/.exec(raw.slice(i));
          out += String.fromCharCode(parseInt(m![0], 8));
          i += m![0].length - 1;
        } else out += '\\' + (n ?? '');
    }
  }
  return out;
}

export function parseScript(src: string, opts: ParseOpts = {}): List {
  return new Parser(src, opts).parseAll();
}
