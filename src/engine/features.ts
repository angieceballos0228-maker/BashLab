// Extrae "conceptos" usados en un código, mirando su AST.
// Sirve para debeUsar / noDebeUsar y para la prueba de "no usar conceptos no enseñados".
import { parseScript } from '../shell/parser';
import type { Command, CondExpr, List, Redir, Word, WordPart } from '../shell/ast';

export function featuresOf(src: string): Set<string> {
  const f = new Set<string>();
  let list: List;
  try {
    list = parseScript(src);
  } catch {
    f.add('error:sintaxis');
    return f;
  }
  if (/(^|\s)#(?!!)/m.test(src.replace(/'[^']*'|"[^"]*"/g, ''))) f.add('comment');
  if (/^#!/.test(src)) f.add('shebang');
  walkList(list, f);
  return f;
}

function walkList(l: List, f: Set<string>) {
  if (l.items.length > 1) f.add('lista');
  for (const it of l.items) {
    if (it.bg) f.add('bg');
    const a = it.cmd;
    for (const r of a.rest) f.add(r.op === '&&' ? 'and' : 'or');
    for (const p of [a.first, ...a.rest.map((r) => r.p)]) {
      if (p.cmds.length > 1) f.add('pipe');
      if (p.negate) f.add('not');
      for (const c of p.cmds) walkCmd(c, f);
    }
  }
}

function walkRedirs(rs: Redir[], f: Set<string>) {
  for (const r of rs) {
    if (r.heredoc) {
      f.add(r.op === '<<<' ? 'herestring' : 'heredoc');
      walkWord(r.heredoc.body, f);
      continue;
    }
    if (r.op === '<<<') f.add('herestring');
    const fd = r.fd !== undefined ? String(r.fd) : '';
    let key = fd + r.op;
    if ((r.op === '>&' || r.op === '<&') && r.target.text) key += r.target.text;
    f.add('redir:' + key);
    f.add('redir');
    walkWord(r.target, f);
  }
}

function walkWord(w: Word, f: Set<string>, inDq = false) {
  for (const p of w.parts) walkPart(p, f, inDq);
}

function walkPart(p: WordPart, f: Set<string>, inDq: boolean) {
  switch (p.k) {
    case 'lit':
      if (!inDq) {
        if (/[*?]|\[.*\]/.test(p.v)) f.add('glob');
        if (/\{[^{}]*(,|\.\.)[^{}]*\}/.test(p.v)) f.add('brace');
      }
      break;
    case 'sq':
      f.add('sq');
      break;
    case 'ansi':
      f.add('ansi');
      break;
    case 'esc':
      f.add('escape');
      break;
    case 'dq':
      f.add('dq');
      for (const x of p.parts) walkPart(x, f, true);
      break;
    case 'tilde':
      f.add('tilde');
      break;
    case 'param':
      f.add('var');
      if (/^[0-9]$/.test(p.name)) f.add('posicional');
      if (['@', '*', '#'].includes(p.name)) f.add('posicional');
      if (p.name === '?') f.add('status');
      if (p.index) f.add('array');
      if (p.op) f.add('param:' + p.op);
      if (p.arg) walkWord(p.arg, f, inDq);
      if (p.arg2) walkWord(p.arg2, f, inDq);
      break;
    case 'cmd':
      f.add(p.backtick ? 'backtick' : 'cmdsubst');
      walkList(p.body, f);
      break;
    case 'arith':
      f.add('arith');
      walkWord(p.expr, f);
      break;
  }
}

function walkCond(c: CondExpr, f: Set<string>) {
  switch (c.t) {
    case 'and':
    case 'or':
      walkCond(c.a, f);
      walkCond(c.b, f);
      break;
    case 'not':
      f.add('not');
      walkCond(c.a, f);
      break;
    case 'un':
      f.add('test:' + c.op);
      walkWord(c.a, f);
      break;
    case 'bin':
      f.add('test:' + c.op);
      walkWord(c.a, f);
      walkWord(c.b, f);
      break;
    case 'word':
      walkWord(c.a, f);
  }
}

function walkCmd(c: Command, f: Set<string>) {
  switch (c.t) {
    case 'simple': {
      for (const a of c.assigns) {
        f.add('assign');
        if (a.array) f.add('array');
        if (a.value) walkWord(a.value, f);
        for (const e of a.array ?? []) walkWord(e.value, f);
      }
      walkRedirs(c.redirs, f);
      const name = c.words[0];
      if (name && name.parts.every((p) => p.k === 'lit' || p.k === 'sq' || p.k === 'dq')) {
        const n = name.text.replace(/['"]/g, '');
        // ./script.sh o scripts/x.sh: se ejecuta un archivo por su ruta
        if (n.includes('/')) f.add('ruta');
        else f.add('cmd:' + n);
        if (n === '[' || n === 'test') f.add('test');
        for (const w of c.words.slice(1)) {
          const t = w.text;
          if (/^--[a-z]/.test(t)) f.add(`opt:${n}:${t.split('=')[0]}`);
          else if (/^-[A-Za-z]+$/.test(t)) for (const ch of t.slice(1)) f.add(`opt:${n}:-${ch}`);
          else if (/^-[0-9]+$/.test(t)) f.add(`opt:${n}:-N`);
          if ((n === '[' || n === 'test') && /^-[a-z]{1,2}$|^(=|==|!=)$/.test(t)) f.add('test:' + t);
        }
      }
      for (const w of c.words) {
        walkWord(w, f);
        if (w.assign) f.add('assign');
      }
      break;
    }
    case 'func':
      f.add('func');
      walkCmd(c.body, f);
      break;
    default:
      walkRedirs(c.redirs, f);
      switch (c.t) {
        case 'group':
          f.add('group');
          walkList(c.body, f);
          break;
        case 'subshell':
          f.add('subshell');
          walkList(c.body, f);
          break;
        case 'if':
          f.add('if');
          if (c.clauses.length > 1) f.add('elif');
          if (c.else) f.add('else');
          for (const cl of c.clauses) {
            walkList(cl.cond, f);
            walkList(cl.body, f);
          }
          if (c.else) walkList(c.else, f);
          break;
        case 'for':
          f.add('for');
          for (const w of c.words ?? []) walkWord(w, f);
          walkList(c.body, f);
          break;
        case 'cfor':
          f.add('cfor');
          walkList(c.body, f);
          break;
        case 'while':
          f.add(c.until ? 'until' : 'while');
          walkList(c.cond, f);
          walkList(c.body, f);
          break;
        case 'case':
          f.add('case');
          walkWord(c.word, f);
          for (const it of c.items) walkList(it.body, f);
          break;
        case 'arithcmd':
          f.add('arithcmd');
          break;
        case 'cond':
          f.add('cond');
          walkCond(c.expr, f);
          break;
        case 'select':
          f.add('select');
          walkList(c.body, f);
          break;
      }
  }
}

/** Nombres legibles de conceptos (para mensajes "debes usar..."). */
export function featureName(k: string): string {
  const M: Record<string, string> = {
    pipe: 'una tubería (|)',
    ruta: 'ejecutar un script por su ruta (./script.sh)',
    'redir:>': 'la redirección >',
    'redir:>>': 'la redirección >>',
    'redir:<': 'la redirección <',
    'redir:2>': 'la redirección 2>',
    'redir:2>&1': '2>&1',
    'redir:&>': '&>',
    var: 'una variable ($)',
    assign: 'una asignación (nombre=valor)',
    if: 'un if',
    for: 'un for',
    while: 'un while',
    case: 'un case',
    func: 'una función',
    cmdsubst: '$( )',
    arith: '$(( ))',
    dq: 'comillas dobles',
    sq: 'comillas simples',
    glob: 'un comodín (* o ?)',
    and: '&&',
    or: '||',
  };
  if (M[k]) return M[k];
  if (k.startsWith('cmd:')) return `el comando ${k.slice(4)}`;
  if (k.startsWith('opt:')) {
    const [, c, o] = k.split(':');
    return `la opción ${o} de ${c}`;
  }
  return k;
}
