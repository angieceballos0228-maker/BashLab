// Árbol de sintaxis (AST) del intérprete de Bash.

export type WordPart =
  | { k: 'lit'; v: string } // texto sin comillas (puede llevar comodines y llaves)
  | { k: 'sq'; v: string } // '...'
  | { k: 'ansi'; v: string } // $'...' ya decodificado
  | { k: 'esc'; v: string } // \x fuera de comillas (o dentro de "")
  | { k: 'dq'; parts: WordPart[] } // "..."
  | { k: 'tilde'; user: string } // ~ o ~usuario al inicio
  | ParamPart
  | { k: 'cmd'; src: string; body: Script; backtick?: boolean } // $( ) o ``
  | { k: 'arith'; expr: Word }; // $(( ))

export interface ParamPart {
  k: 'param';
  name: string; // nombre o especial (@ * # ? - $ ! 0 1 ...)
  braced: boolean;
  index?: Word | '@' | '*'; // subíndice de arreglo
  op?: string; // ':-' '-' ':=' '=' ':+' '+' ':?' '?' '#' '##' '%' '%%' '/' '//' '/#' '/%' '^^' '^' ',,' ',' ':' 'len' 'keys' 'indirect'
  arg?: Word;
  arg2?: Word; // longitud en ${v:off:len}
}

export interface Word {
  parts: WordPart[];
  text: string; // texto original (para mensajes y chequeos)
  assign?: Assign; // argumento tipo asignación de declare/local/export/readonly
}

export interface Redir {
  fd?: number;
  op: string; // > >> < >& <& &> &>> <> >| << <<- <<<
  target: Word;
  heredoc?: { body: Word; quoted: boolean; delim: string; strip: boolean };
}

export interface Assign {
  name: string;
  index?: Word;
  append: boolean;
  value?: Word;
  array?: { key?: Word; value: Word }[];
  text: string;
}

export interface SimpleCmd {
  t: 'simple';
  assigns: Assign[];
  words: Word[];
  redirs: Redir[];
  line: number;
}

export interface Pipeline {
  t: 'pipeline';
  cmds: Command[];
  negate: boolean;
  line: number;
}

export interface AndOr {
  t: 'andor';
  first: Pipeline;
  rest: { op: '&&' | '||'; p: Pipeline }[];
  line: number;
}

export interface List {
  t: 'list';
  items: { cmd: AndOr; bg: boolean }[];
}

export type Script = List;

export type CondExpr =
  | { t: 'and' | 'or'; a: CondExpr; b: CondExpr }
  | { t: 'not'; a: CondExpr }
  | { t: 'un'; op: string; a: Word }
  | { t: 'bin'; op: string; a: Word; b: Word }
  | { t: 'word'; a: Word };

interface Base {
  redirs: Redir[];
  line: number;
}

export type Compound =
  | (Base & { t: 'group'; body: List })
  | (Base & { t: 'subshell'; body: List })
  | (Base & { t: 'if'; clauses: { cond: List; body: List }[]; else?: List })
  | (Base & { t: 'for'; name: string; words: Word[] | null; body: List })
  | (Base & { t: 'cfor'; init: Word; cond: Word; step: Word; body: List })
  | (Base & { t: 'while'; until: boolean; cond: List; body: List })
  | (Base & { t: 'case'; word: Word; items: { patterns: Word[]; body: List; term: string }[] })
  | (Base & { t: 'arithcmd'; expr: Word })
  | (Base & { t: 'cond'; expr: CondExpr })
  | (Base & { t: 'select'; name: string; words: Word[] | null; body: List });

export interface FuncDef {
  t: 'func';
  name: string;
  body: Compound;
  line: number;
  src: string;
}

export type Command = SimpleCmd | Compound | FuncDef;
