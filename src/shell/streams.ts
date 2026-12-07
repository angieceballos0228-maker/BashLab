// Flujos de entrada/salida: pipes, archivos, terminal y capturas.

export class SigPipe extends Error {}

export interface Out {
  write(s: string): void | Promise<void>;
  isTTY?: boolean;
  close?(): void;
}

export interface TtyInput {
  /** Pide una línea (o n caracteres) al usuario en la terminal. null = EOF (Ctrl+D). */
  readTTY(opts: { silent?: boolean; n?: number; timeout?: number; prompt?: string }): Promise<string | null | 'timeout'>;
}

/** Fuente de entrada con búfer compartido (para que varios read lean en orden). */
export class In {
  buf = '';
  eof = false;
  isTTY = false;
  tty?: TtyInput;
  constructor(private src?: () => Promise<string | null>) {}

  static fromString(s: string): In {
    const r = new In();
    r.buf = s;
    r.eof = true;
    return r;
  }

  static empty(): In {
    const r = new In();
    r.eof = true;
    return r;
  }

  static tty(t: TtyInput): In {
    const r = new In();
    r.isTTY = true;
    r.tty = t;
    return r;
  }

  private async fill(): Promise<boolean> {
    if (this.eof) return false;
    if (this.isTTY) {
      const line = await this.tty!.readTTY({});
      if (line === null || line === 'timeout') {
        this.eof = line === null ? false : false;
        return false;
      }
      this.buf += line;
      return true;
    }
    if (!this.src) {
      this.eof = true;
      return false;
    }
    const chunk = await this.src();
    if (chunk === null) {
      this.eof = true;
      return false;
    }
    this.buf += chunk;
    return true;
  }

  /** Lee hasta el delimitador (incluido en gotDelim). null si no hay nada. */
  async readUntil(delim = '\n'): Promise<{ text: string; gotDelim: boolean } | null> {
    for (;;) {
      const i = delim === '' ? this.buf.indexOf('\0') : this.buf.indexOf(delim);
      if (i >= 0) {
        const text = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + Math.max(delim.length, 1));
        return { text, gotDelim: true };
      }
      if (!(await this.fill())) {
        if (this.buf === '') return null;
        const text = this.buf;
        this.buf = '';
        return { text, gotDelim: false };
      }
    }
  }

  async readN(n: number): Promise<string | null> {
    while (this.buf.length < n) if (!(await this.fill())) break;
    if (this.buf === '') return null;
    const t = this.buf.slice(0, n);
    this.buf = this.buf.slice(n);
    return t;
  }

  async readAll(): Promise<string> {
    while (await this.fill()) {
      /* sigue */
    }
    const t = this.buf;
    this.buf = '';
    return t;
  }

  /** Lectura por trozos (para cat y comandos de flujo). */
  async readChunk(): Promise<string | null> {
    if (this.buf) {
      const t = this.buf;
      this.buf = '';
      return t;
    }
    if (!(await this.fill())) return null;
    const t = this.buf;
    this.buf = '';
    return t;
  }
}

/** Tubería asíncrona con contrapresión simple. */
export class Pipe {
  private chunks: string[] = [];
  private size = 0;
  private closedW = false;
  closedR = false;
  private waiters: (() => void)[] = [];
  private drainWaiters: (() => void)[] = [];

  writer: Out = {
    write: (s: string) => this.write(s),
    close: () => this.closeWrite(),
  };

  reader: In = new In(() => this.read());

  private wake() {
    const w = this.waiters;
    this.waiters = [];
    w.forEach((f) => f());
  }

  async write(s: string) {
    if (this.closedR) throw new SigPipe();
    if (!s) return;
    this.chunks.push(s);
    this.size += s.length;
    this.wake();
    if (this.size > 65536) {
      await new Promise<void>((res) => this.drainWaiters.push(res));
      if (this.closedR) throw new SigPipe();
    }
  }

  closeWrite() {
    this.closedW = true;
    this.wake();
  }

  closeRead() {
    this.closedR = true;
    this.chunks = [];
    this.size = 0;
    const d = this.drainWaiters;
    this.drainWaiters = [];
    d.forEach((f) => f());
  }

  async read(): Promise<string | null> {
    for (;;) {
      if (this.chunks.length) {
        const t = this.chunks.join('');
        this.chunks = [];
        this.size = 0;
        const d = this.drainWaiters;
        this.drainWaiters = [];
        d.forEach((f) => f());
        return t;
      }
      if (this.closedW) return null;
      await new Promise<void>((res) => this.waiters.push(res));
    }
  }
}

export class Capture implements Out {
  text = '';
  write(s: string) {
    this.text += s;
  }
}

export const NullOut: Out = { write() {} };
