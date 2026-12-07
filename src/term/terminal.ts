// Terminal simulada: xterm.js + editor de línea propio + el intérprete.
// Nada sale a la red: todo corre dentro de la página.
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Host, Machine, Shell } from '../shell/interpreter';
import { In, type Out, type TtyInput } from '../shell/streams';
import { newShell } from '../shell/session';
import { BUILTINS } from '../shell/builtins';
import { cmpC } from '../vfs/vfs';

export interface EditorRequest {
  path: string;
  content: string;
  save: (name: string, text: string) => string | null;
}

export interface CommandRecord {
  input: string;
  status: number;
  stdout: string;
  stderr: string;
  cwd: string;
}

export interface TermOptions {
  machine: Machine;
  user?: string;
  fontSize?: number;
  speed?: number;
  /** Se llama al terminar cada comando escrito por la persona. */
  onCommand?: (r: CommandRecord) => void;
  /** Abre el editor nano (lo dibuja la interfaz). */
  openEditor?: (req: EditorRequest) => Promise<void>;
  historyKey?: string;
  greeting?: string;
  cwd?: string;
}

const THEME = {
  background: '#0f1720',
  foreground: '#d7e3ea',
  cursor: '#ffb347',
  cursorAccent: '#0f1720',
  selectionBackground: '#33506a',
  black: '#1b2630',
  red: '#ff6b6b',
  green: '#7bd88f',
  yellow: '#ffd166',
  blue: '#6cb6ff',
  magenta: '#d19bff',
  cyan: '#5fd7d7',
  white: '#d7e3ea',
  brightBlack: '#5c6b78',
  brightRed: '#ff8f8f',
  brightGreen: '#9be8aa',
  brightYellow: '#ffe08a',
  brightBlue: '#8fc8ff',
  brightMagenta: '#e0b8ff',
  brightCyan: '#8fe8e8',
  brightWhite: '#ffffff',
};

/** Ancho visible de un texto con secuencias ANSI. */
function visLen(s: string): number {
  return [...s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')].length;
}

interface ReadReq {
  silent: boolean;
  n?: number;
  resolve: (v: string | null | 'timeout') => void;
  timer?: ReturnType<typeof setTimeout>;
}

export class TermSession implements TtyInput {
  term: Terminal;
  fit: FitAddon;
  machine: Machine;
  host: Host;
  sh!: Shell;
  private buf = '';
  private cur = 0;
  private curRow = 0;
  private promptStr = '';
  private pending: string[] = []; // líneas de un comando incompleto (PS2)
  private hist: string[] = [];
  private histIdx = -1;
  private histDraft = '';
  private mode: 'edit' | 'run' | 'read' | 'editor' | 'off' = 'off';
  private readReq: ReadReq | null = null;
  private lastTab = 0;
  private outLog = '';
  private errLog = '';
  private ro?: ResizeObserver;
  private disposed = false;
  private queue: string[] = [];
  opts: TermOptions;

  constructor(el: HTMLElement, opts: TermOptions) {
    this.opts = opts;
    this.machine = opts.machine;
    this.term = new Terminal({
      fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
      fontSize: opts.fontSize ?? 15,
      theme: THEME,
      cursorBlink: true,
      convertEol: true,
      scrollback: 3000,
      allowProposedApi: false,
      screenReaderMode: false,
    });
    this.fit = new FitAddon();
    this.term.loadAddon(this.fit);
    this.term.open(el);
    try {
      this.fit.fit();
    } catch {
      /* contenedor sin tamaño todavía */
    }
    this.ro = new ResizeObserver(() => {
      try {
        this.fit.fit();
      } catch {
        /* nada */
      }
    });
    this.ro.observe(el);
    this.term.onData((d) => this.onData(d));
    this.host = new Host(this, this.outStream(false));
    this.host.speed = opts.speed ?? 1;
    this.host.terminal = {
      clear: () => this.term.clear(),
      cols: () => this.term.cols,
      rows: () => this.term.rows,
      openEditor: async (path: string, content: string, o?: any) => {
        if (!this.opts.openEditor) return null;
        const prev = this.mode;
        this.mode = 'editor';
        try {
          await this.opts.openEditor({ path, content, save: o?.save ?? (() => 'sin permiso') });
        } finally {
          this.mode = prev;
          this.term.focus();
        }
        return null;
      },
    };
    this.loadHistory();
    this.newShell();
    if (opts.greeting) this.term.write(opts.greeting);
    this.showPrompt();
  }

  // ------------------------------------------------------------ salida
  private outStream(isErr: boolean): Out {
    return {
      isTTY: true,
      write: (s: string) => {
        if (this.disposed) return;
        if (isErr) this.errLog += s;
        else this.outLog += s;
        if (this.outLog.length > 20000) this.outLog = this.outLog.slice(-10000);
        this.term.write(s);
      },
    };
  }

  private newShell() {
    this.sh = newShell(this.machine, this.host, { user: this.opts.user, interactive: true, name: 'bash', cwd: this.opts.cwd });
    this.sh.fds = [In.tty(this), this.outStream(false), this.outStream(true)];
    // ~/.bashrc (alias ll, la...)
    const rc = this.sh.home() + '/.bashrc';
    const node = this.machine.vfs.tryLookup(rc);
    if (node?.type === 'file') {
      void this.sh.evalString(node.content ?? '', 'source').catch(() => 0);
    }
  }

  /** Cambia de mundo (Laboratorio: "reiniciar"). */
  reset(machine: Machine, greeting?: string, cwd?: string) {
    if (this.readReq) this.finishRead(null);
    this.machine = machine;
    this.opts.cwd = cwd;
    this.pending = [];
    this.buf = '';
    this.cur = 0;
    this.term.reset();
    this.newShell();
    if (greeting) this.term.write(greeting);
    this.showPrompt();
  }

  focus() {
    this.term.focus();
  }

  dispose() {
    this.disposed = true;
    this.ro?.disconnect();
    this.host.interrupt('KILL');
    this.term.dispose();
  }

  setFontSize(n: number) {
    this.term.options.fontSize = n;
    try {
      this.fit.fit();
    } catch {
      /* nada */
    }
  }

  // ------------------------------------------------------------ prompt
  private ps1(): string {
    const home = this.sh.home();
    let cwd = this.sh.cwd;
    if (cwd === home) cwd = '~';
    else if (cwd.startsWith(home + '/')) cwd = '~' + cwd.slice(home.length);
    const u = this.sh.user.name;
    const sym = this.sh.user.uid === 0 ? '#' : '$';
    return `\x1b[1;32m${u}@${this.machine.hostname}\x1b[0m:\x1b[1;34m${cwd}\x1b[0m${sym} `;
  }

  private showPrompt() {
    this.mode = 'edit';
    this.promptStr = this.pending.length ? '> ' : this.ps1();
    this.buf = '';
    this.cur = 0;
    this.curRow = 0;
    this.histIdx = -1;
    this.term.write(this.promptStr);
    // texto pegado que quedó esperando
    if (this.queue.length) {
      const next = this.queue.shift()!;
      this.insert(next);
      void this.enter();
    }
  }

  // ------------------------------------------------------------ dibujo de la línea
  private render() {
    const cols = this.term.cols || 80;
    const plen = visLen(this.promptStr);
    const text = this.mode === 'read' && this.readReq?.silent ? '' : this.buf;
    const curPos = this.mode === 'read' && this.readReq?.silent ? 0 : this.cur;
    let s = '';
    if (this.curRow > 0) s += `\x1b[${this.curRow}A`;
    s += '\r' + this.promptStr + text + '\x1b[J';
    const endTotal = plen + [...text].length;
    let endRow = Math.floor(endTotal / cols);
    if (endTotal > 0 && endTotal % cols === 0) s += ' \b'; // forzar el salto de línea
    if (endTotal > 0 && endTotal % cols === 0) endRow = endTotal / cols;
    const target = plen + [...text.slice(0, curPos)].length;
    const tRow = Math.floor(target / cols);
    const tCol = target % cols;
    if (endRow > tRow) s += `\x1b[${endRow - tRow}A`;
    s += '\r';
    if (tCol) s += `\x1b[${tCol}C`;
    this.curRow = tRow;
    this.term.write(s);
  }

  private moveToEnd() {
    const cols = this.term.cols || 80;
    const plen = visLen(this.promptStr);
    const endTotal = plen + [...this.buf].length;
    const endRow = Math.floor(endTotal / cols);
    if (endRow > this.curRow) this.term.write(`\x1b[${endRow - this.curRow}B`);
    this.curRow = 0;
  }

  // ------------------------------------------------------------ teclado
  /** Para la barra de teclas del celular o pruebas. */
  input(data: string) {
    this.onData(data);
  }

  private onData(d: string) {
    if (this.disposed || this.mode === 'editor' || this.mode === 'off') return;
    if (this.mode === 'run') {
      if (d === '\x03') {
        this.term.write('^C');
        this.host.interrupt('INT');
      } else if (d.length > 1 && d.includes('\r')) {
        this.queue.push(...d.replace(/\r\n?/g, '\n').split('\n').filter((l, i, a) => i < a.length - 1 || l));
      }
      return;
    }
    // texto pegado con varias líneas
    if (d.length > 1 && /[\r\n]/.test(d) && !d.startsWith('\x1b')) {
      const lines = d.replace(/\r\n?/g, '\n').split('\n');
      const last = lines.pop()!;
      if (this.mode === 'edit' && lines.length) {
        this.insert(lines.shift()!);
        this.queue.push(...lines);
        if (last) this.queue.push(last);
        void this.enter();
        return;
      }
      for (const l of lines) {
        this.insert(l);
        this.onData('\r');
      }
      if (last) this.insert(last);
      return;
    }
    switch (d) {
      case '\r':
        if (this.mode === 'read') this.readEnter();
        else void this.enter();
        return;
      case '\x7f':
      case '\b':
        if (this.cur > 0) {
          const ch = [...this.buf];
          ch.splice(this.cur - 1, 1);
          this.buf = ch.join('');
          this.cur--;
          this.render();
        }
        return;
      case '\x1b[3~':
        if (this.cur < [...this.buf].length) {
          const ch = [...this.buf];
          ch.splice(this.cur, 1);
          this.buf = ch.join('');
          this.render();
        }
        return;
      case '\x1b[D':
      case '\x02':
        if (this.cur > 0) this.cur--, this.render();
        return;
      case '\x1b[C':
      case '\x06':
        if (this.cur < [...this.buf].length) this.cur++, this.render();
        return;
      case '\x1b[H':
      case '\x1bOH':
      case '\x1b[1~':
      case '\x01':
        this.cur = 0;
        this.render();
        return;
      case '\x1b[F':
      case '\x1bOF':
      case '\x1b[4~':
      case '\x05':
        this.cur = [...this.buf].length;
        this.render();
        return;
      case '\x1b[1;5D':
      case '\x1bb': {
        const ch = [...this.buf];
        let i = this.cur;
        while (i > 0 && ch[i - 1] === ' ') i--;
        while (i > 0 && ch[i - 1] !== ' ') i--;
        this.cur = i;
        this.render();
        return;
      }
      case '\x1b[1;5C':
      case '\x1bf': {
        const ch = [...this.buf];
        let i = this.cur;
        while (i < ch.length && ch[i] === ' ') i++;
        while (i < ch.length && ch[i] !== ' ') i++;
        this.cur = i;
        this.render();
        return;
      }
      case '\x15': {
        const ch = [...this.buf];
        this.buf = ch.slice(this.cur).join('');
        this.cur = 0;
        this.render();
        return;
      }
      case '\x0b':
        this.buf = [...this.buf].slice(0, this.cur).join('');
        this.render();
        return;
      case '\x17': {
        const ch = [...this.buf];
        let i = this.cur;
        while (i > 0 && ch[i - 1] === ' ') i--;
        while (i > 0 && ch[i - 1] !== ' ') i--;
        ch.splice(i, this.cur - i);
        this.buf = ch.join('');
        this.cur = i;
        this.render();
        return;
      }
      case '\x0c':
        this.term.write('\x1b[H\x1b[2J');
        this.curRow = 0;
        this.render();
        return;
      case '\x03':
        if (this.mode === 'read') {
          this.term.write('^C\r\n');
          this.host.interrupt('INT');
          this.finishRead(null);
          return;
        }
        this.moveToEnd();
        this.term.write('^C\r\n');
        this.pending = [];
        this.sh.lastStatus = 130;
        this.showPrompt();
        return;
      case '\x04':
        if (this.buf === '') {
          if (this.mode === 'read') {
            this.term.write('\r\n');
            this.finishRead(null);
            return;
          }
          if (this.pending.length) {
            this.term.write('\r\n');
            this.pending.push('');
            void this.enter(true);
            return;
          }
          this.term.write('exit\r\n\x1b[33m(En esta terminal de práctica no puedes cerrar la sesión; sigue explorando.)\x1b[0m\r\n');
          this.showPrompt();
        } else if (this.cur < [...this.buf].length) this.onData('\x1b[3~');
        return;
      case '\x1b[A':
      case '\x10':
        if (this.mode === 'edit') this.histMove(-1);
        return;
      case '\x1b[B':
      case '\x0e':
        if (this.mode === 'edit') this.histMove(1);
        return;
      case '\t':
        if (this.mode === 'edit') this.complete();
        return;
    }
    if (d.startsWith('\x1b')) return; // otras teclas especiales: se ignoran
    const clean = [...d].filter((c) => c >= ' ' || c === '\t').join('');
    if (!clean) return;
    this.insert(clean);
    if (this.mode === 'read' && this.readReq?.n !== undefined && [...this.buf].length >= this.readReq.n) {
      const v = [...this.buf].slice(0, this.readReq.n).join('');
      this.term.write('\r\n');
      this.finishRead(v);
    }
  }

  private insert(s: string) {
    const ch = [...this.buf];
    const add = [...s];
    ch.splice(this.cur, 0, ...add);
    this.buf = ch.join('');
    this.cur += add.length;
    this.render();
  }

  // ------------------------------------------------------------ historial
  private loadHistory() {
    if (!this.opts.historyKey) return;
    try {
      const raw = localStorage.getItem(this.opts.historyKey);
      if (raw) this.hist = JSON.parse(raw);
    } catch {
      this.hist = [];
    }
    this.host.history = this.hist;
  }

  private saveHistory() {
    if (!this.opts.historyKey) return;
    try {
      localStorage.setItem(this.opts.historyKey, JSON.stringify(this.hist.slice(-500)));
    } catch {
      /* almacenamiento no disponible */
    }
  }

  private histMove(dir: number) {
    if (!this.hist.length) return;
    if (this.histIdx === -1) {
      if (dir > 0) return;
      this.histDraft = this.buf;
      this.histIdx = this.hist.length;
    }
    const n = this.histIdx + dir;
    if (n < 0) return;
    if (n >= this.hist.length) {
      this.histIdx = -1;
      this.buf = this.histDraft;
    } else {
      this.histIdx = n;
      this.buf = this.hist[n];
    }
    this.cur = [...this.buf].length;
    this.render();
  }

  // ------------------------------------------------------------ ejecutar
  private async enter(fromEOF = false) {
    this.moveToEnd();
    if (!fromEOF) this.term.write('\r\n');
    const line = this.buf;
    this.pending.push(line);
    const src = this.pending.join('\n');
    if (!src.trim()) {
      this.pending = [];
      this.showPrompt();
      return;
    }
    this.mode = 'run';
    this.outLog = '';
    this.errLog = '';
    this.host.fg.add(this.sh.proc);
    let res;
    try {
      res = await this.sh.runInteractive(src + '\n');
    } catch (e) {
      this.term.write(`\x1b[31m(error interno del simulador: ${(e as Error).message})\x1b[0m\r\n`);
      res = { status: 1 };
    } finally {
      this.host.fg.delete(this.sh.proc);
      this.sh.proc.pending = [];
    }
    if (res.incomplete && !fromEOF) {
      this.showPrompt();
      return;
    }
    this.pending = [];
    for (const l of src.split('\n')) {
      if (l.trim() && l !== this.hist[this.hist.length - 1]) this.hist.push(l);
    }
    this.host.history = this.hist;
    this.saveHistory();
    if (res.exit !== undefined) {
      this.term.write('\x1b[33m(Usaste exit. En la vida real se cerraría esta sesión; aquí empezamos una nueva.)\x1b[0m\r\n');
      this.newShell();
    }
    // como bash: si la salida no terminó en salto de línea, el prompt queda pegado
    this.opts.onCommand?.({ input: src, status: res.status, stdout: this.outLog, stderr: this.errLog, cwd: this.sh.cwd });
    if (!this.disposed) this.showPrompt();
  }

  /** Ejecuta un comando como si se hubiera escrito (botón "probar"). */
  type(text: string) {
    if (this.mode !== 'edit') return;
    this.buf = '';
    this.cur = 0;
    this.render();
    this.insert(text);
  }

  // ------------------------------------------------------------ read desde la terminal
  readTTY(opts: { silent?: boolean; n?: number; timeout?: number; prompt?: string }): Promise<string | null | 'timeout'> {
    return new Promise((resolve) => {
      const prevPrompt = this.promptStr;
      this.promptStr = opts.prompt ?? '';
      this.buf = '';
      this.cur = 0;
      this.curRow = 0;
      if (opts.prompt) this.term.write(opts.prompt);
      const req: ReadReq = {
        silent: !!opts.silent,
        n: opts.n,
        resolve: (v) => {
          this.promptStr = prevPrompt;
          resolve(v);
        },
      };
      if (opts.timeout !== undefined) req.timer = setTimeout(() => this.finishRead('timeout'), opts.timeout * 1000);
      this.readReq = req;
      this.mode = 'read';
      if (opts.n === 0) this.finishRead('');
      // líneas pegadas esperando
      else if (this.queue.length) {
        this.insert(this.queue.shift()!);
        this.readEnter();
      }
    });
  }

  private readEnter() {
    this.moveToEnd();
    this.term.write('\r\n');
    this.finishRead(this.buf + (this.readReq?.n !== undefined ? '' : '\n'));
  }

  private finishRead(v: string | null | 'timeout') {
    const r = this.readReq;
    if (!r) return;
    if (r.timer) clearTimeout(r.timer);
    this.readReq = null;
    this.buf = '';
    this.cur = 0;
    this.mode = 'run';
    if (v === 'timeout') this.term.write('\r\n');
    r.resolve(v);
  }

  // ------------------------------------------------------------ Tab
  private complete() {
    const ch = [...this.buf];
    const before = ch.slice(0, this.cur).join('');
    const m = /(^|[\s;|&<>(]+)([^\s;|&<>()]*)$/.exec(before);
    const word = m ? m[2] : '';
    const start = before.length - word.length;
    const prefixText = before.slice(0, start);
    const isCmd = /(^|[;|&(]|&&|\|\|)\s*$/.test(prefixText) || /^\s*(sudo|time|man|which|type|help)\s+$/.test(prefixText);
    let cands: string[] = [];
    let suffixFor = (c: string) => ' ' as string;
    if (word.startsWith('$')) {
      const p = word.slice(1).replace(/^\{/, '');
      cands = [...this.sh.vars.keys()].filter((k) => k.startsWith(p)).map((k) => '$' + (word.startsWith('${') ? '{' : '') + k + (word.startsWith('${') ? '}' : ''));
    } else if (isCmd && !word.includes('/')) {
      const names = new Set<string>([...Object.keys(BUILTINS), ...this.sh.funcs.keys(), ...this.sh.aliases.keys()]);
      for (const dir of (this.sh.getScalar('PATH') ?? '').split(':')) {
        const n = this.machine.vfs.tryLookup(dir || '.');
        if (n?.type === 'dir') for (const k of n.children!.keys()) names.add(k);
      }
      for (const k of ['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'function']) names.add(k);
      cands = [...names].filter((k) => k.startsWith(word));
    } else {
      const raw = word.replace(/\\(.)/g, '$1').replace(/^['"]/, '');
      const slash = raw.lastIndexOf('/');
      const dirPart = slash >= 0 ? raw.slice(0, slash + 1) : '';
      const base = slash >= 0 ? raw.slice(slash + 1) : raw;
      let dirAbs = dirPart.startsWith('~') ? this.sh.home() + dirPart.slice(1) : dirPart;
      dirAbs = this.sh.abs(dirAbs || '.');
      const node = this.machine.vfs.tryLookup(dirAbs);
      if (node?.type === 'dir' && this.machine.vfs.can(node, this.sh.user, 'r')) {
        const items = [...node.children!.keys()].filter((k) => k.startsWith(base) && (base.startsWith('.') || !k.startsWith('.')));
        cands = items.map((k) => dirPart + k);
        suffixFor = (c: string) => {
          const n = this.machine.vfs.tryLookup(this.sh.abs((c.startsWith('~') ? this.sh.home() + c.slice(1) : c)));
          return n?.type === 'dir' ? '/' : ' ';
        };
      }
      cands = cands.map((c) => c.replace(/([ \t'"\\$&;|<>()*?[\]{}!#`])/g, '\\$1'));
      const unesc = suffixFor;
      suffixFor = (c: string) => unesc(c.replace(/\\(.)/g, '$1'));
    }
    cands.sort(cmpC);
    const now = Date.now();
    if (!cands.length) {
      this.term.write('\x07');
      return;
    }
    if (cands.length === 1) {
      const c = cands[0];
      const ins = c.slice(word.length) + suffixFor(c);
      this.insert(ins);
      return;
    }
    let common = cands[0];
    for (const c of cands) while (!c.startsWith(common)) common = common.slice(0, -1);
    if (common.length > word.length) {
      this.insert(common.slice(word.length));
      this.lastTab = now;
      return;
    }
    if (now - this.lastTab < 900) {
      // doble Tab: mostrar opciones
      this.moveToEnd();
      this.term.write('\r\n');
      const shown = cands.map((c) => {
        const s = c.split('/').filter(Boolean).pop() ?? c;
        return s.replace(/\\(.)/g, '$1') + (suffixFor(c) === '/' ? '/' : '');
      });
      const w = Math.max(...shown.map((s) => s.length)) + 2;
      const per = Math.max(1, Math.floor((this.term.cols || 80) / w));
      let out = '';
      shown.forEach((s, i) => {
        out += s.padEnd(w);
        if ((i + 1) % per === 0) out += '\r\n';
      });
      if (shown.length % per) out += '\r\n';
      this.term.write(out);
      this.curRow = 0;
      this.term.write(this.promptStr);
      const save = this.buf;
      const cur = this.cur;
      this.buf = '';
      this.cur = 0;
      this.insert(save);
      this.cur = cur;
      this.render();
      this.lastTab = 0;
    } else {
      this.term.write('\x07');
      this.lastTab = now;
    }
  }
}
