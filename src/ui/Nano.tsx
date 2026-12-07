// Editor nano simulado (se dibuja encima de la terminal).
import { useEffect, useRef, useState } from 'preact/hooks';
import type { EditorRequest } from '../term/terminal';

const KW = /\b(if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|return|local|exit|break|continue|select)\b/;

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Resaltado sencillo de bash (comentarios, cadenas, variables, palabras clave). */
export function resaltar(src: string): string {
  const re = /(#[^\n]*)|('[^'\n]*'?)|("(?:\\.|[^"\\\n])*"?)|(\$\{[^}\n]*\}?|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9@#?*$!])|(\b[A-Za-z_]+\b)|(\b\d+\b)/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index));
    const t = m[0];
    if (m[1] && (m.index === 0 || /\s/.test(src[m.index - 1]))) out += `<span class="hl-com">${esc(t)}</span>`;
    else if (m[1]) out += esc(t);
    else if (m[2] || m[3]) out += `<span class="hl-str">${esc(t).replace(/(\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*)/g, '<span class="hl-var">$1</span>')}</span>`;
    else if (m[4]) out += `<span class="hl-var">${esc(t)}</span>`;
    else if (m[5]) out += KW.test(t) && t.match(KW)![0] === t ? `<span class="hl-kw">${t}</span>` : esc(t);
    else out += `<span class="hl-num">${t}</span>`;
    last = m.index + t.length;
  }
  return out + esc(src.slice(last)) + '\n';
}

type Prompt = null | { kind: 'save'; then?: 'exit' } | { kind: 'exit' } | { kind: 'search' };

export function Nano({ req, onClose }: { req: EditorRequest; onClose: () => void }) {
  const [text, setText] = useState(req.content);
  const [name, setName] = useState(req.path);
  const [mod, setMod] = useState(false);
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [answer, setAnswer] = useState('');
  const [status, setStatus] = useState(req.content ? `[ Se leyeron ${req.content.split('\n').length - (req.content.endsWith('\n') ? 1 : 0)} líneas ]` : '[ Archivo nuevo ]');
  const [clip, setClip] = useState<string[]>([]);
  const [lastCut, setLastCut] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const pre = useRef<HTMLPreElement>(null);
  const gut = useRef<HTMLDivElement>(null);
  const ans = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ta.current?.focus();
  }, []);
  useEffect(() => {
    if (prompt) setTimeout(() => ans.current?.focus(), 0);
    else setTimeout(() => ta.current?.focus(), 0);
  }, [prompt]);

  const sync = () => {
    if (!ta.current) return;
    if (pre.current) {
      pre.current.scrollTop = ta.current.scrollTop;
      pre.current.scrollLeft = ta.current.scrollLeft;
    }
    if (gut.current) gut.current.scrollTop = ta.current.scrollTop;
  };

  const change = (v: string) => {
    setText(v);
    setMod(true);
    setLastCut(false);
  };

  const doSave = (fname: string, then?: 'exit') => {
    if (!fname) {
      setStatus('[ Se canceló ]');
      setPrompt(null);
      return;
    }
    const contenido = text.endsWith('\n') || text === '' ? text : text + '\n';
    const e = req.save(fname, contenido);
    if (e) {
      setStatus(`[ Error al escribir ${fname}: ${e} ]`);
      setPrompt(null);
      return;
    }
    setName(fname);
    setMod(false);
    const n = contenido ? contenido.split('\n').length - 1 : 0;
    setStatus(`[ Se escribieron ${n} línea${n === 1 ? '' : 's'} ]`);
    setPrompt(null);
    if (then === 'exit') onClose();
  };

  const lineBounds = () => {
    const el = ta.current!;
    const pos = el.selectionStart;
    const s = text.lastIndexOf('\n', pos - 1) + 1;
    let e = text.indexOf('\n', pos);
    e = e < 0 ? text.length : e + 1;
    return { s, e };
  };

  const cut = () => {
    const { s, e } = lineBounds();
    const line = text.slice(s, e);
    if (!line && s >= text.length) return;
    setClip(lastCut ? [...clip, line] : [line]);
    setLastCut(true);
    const v = text.slice(0, s) + text.slice(e);
    setText(v);
    setMod(true);
    setTimeout(() => {
      ta.current!.selectionStart = ta.current!.selectionEnd = s;
    }, 0);
  };

  const paste = () => {
    if (!clip.length) return;
    const { s } = lineBounds();
    let add = clip.join('');
    if (!add.endsWith('\n')) add += '\n';
    const v = text.slice(0, s) + add + text.slice(s);
    setText(v);
    setMod(true);
    setLastCut(false);
    setTimeout(() => {
      ta.current!.selectionStart = ta.current!.selectionEnd = s + add.length;
    }, 0);
  };

  const exit = () => {
    if (mod) setPrompt({ kind: 'exit' });
    else onClose();
  };

  const accion = (k: string) => {
    switch (k) {
      case 'o':
        setAnswer(name);
        setPrompt({ kind: 'save' });
        break;
      case 'x':
        exit();
        break;
      case 'k':
        cut();
        break;
      case 'u':
        paste();
        break;
      case 'w':
        setAnswer('');
        setPrompt({ kind: 'search' });
        break;
      case 'g':
        setStatus('Ayuda: ^O guarda, ^X sale, ^K corta la línea, ^U la pega, ^W busca. Muévete con las flechas.');
        break;
      case 'c': {
        const el = ta.current!;
        const before = text.slice(0, el.selectionStart);
        const ln = before.split('\n').length;
        const col = before.length - before.lastIndexOf('\n');
        setStatus(`[ línea ${ln}/${text.split('\n').length}, columna ${col} ]`);
        break;
      }
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (['o', 'x', 'k', 'u', 'w', 'g', 'c'].includes(k)) {
        e.preventDefault();
        accion(k);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const el = ta.current!;
      const s = el.selectionStart;
      change(text.slice(0, s) + '\t' + text.slice(el.selectionEnd));
      setTimeout(() => (el.selectionStart = el.selectionEnd = s + 1), 0);
    }
  };

  const onPromptKey = (e: KeyboardEvent) => {
    if (!prompt) return;
    if (e.key === 'Escape' || (e.ctrlKey && e.key.toLowerCase() === 'c')) {
      e.preventDefault();
      setPrompt(null);
      setStatus('[ Se canceló ]');
      return;
    }
    if (prompt.kind === 'exit') {
      const k = e.key.toLowerCase();
      if (k === 's' || k === 'y') {
        e.preventDefault();
        setAnswer(name);
        setPrompt({ kind: 'save', then: 'exit' });
      } else if (k === 'n') {
        e.preventDefault();
        onClose();
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (prompt.kind === 'save') doSave(answer.trim(), prompt.then);
      else if (prompt.kind === 'search') {
        const el = ta.current!;
        const from = el.selectionEnd;
        let i = text.indexOf(answer, from);
        if (i < 0) i = text.indexOf(answer);
        setPrompt(null);
        if (i < 0 || !answer) setStatus(`[ "${answer}" no se encontró ]`);
        else
          setTimeout(() => {
            el.focus();
            el.selectionStart = i;
            el.selectionEnd = i + answer.length;
          }, 0);
      }
    }
  };

  const lines = text.split('\n').length;
  return (
    <div class="nano" role="dialog" aria-label={`Editor nano: ${name || 'archivo nuevo'}`} onKeyDown={(e) => prompt && onPromptKey(e as unknown as KeyboardEvent)}>
      <div class="nano-title">
        <span>GNU nano (simulado)</span>
        <span>{name || 'Búfer nuevo'}</span>
        <span>{mod ? 'Modificado' : ''}</span>
      </div>
      <div class="nano-body">
        <div class="nano-gutter" ref={gut} aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <div class="nano-edit">
          <pre ref={pre} class="nano-hl" aria-hidden="true" dangerouslySetInnerHTML={{ __html: resaltar(text) }} />
          <textarea
            ref={ta}
            class="nano-ta"
            value={text}
            spellcheck={false}
            autocapitalize="off"
            autocomplete="off"
            aria-label="Contenido del archivo"
            onInput={(e) => change((e.target as HTMLTextAreaElement).value)}
            onScroll={sync}
            onKeyDown={(e) => onKey(e as unknown as KeyboardEvent)}
            readOnly={!!prompt}
          />
        </div>
      </div>
      <div class="nano-status">
        {prompt?.kind === 'exit' ? (
          <span>
            ¿Guardar los cambios? <b>S</b> Sí · <b>N</b> No · <b>^C</b> Cancelar
            <input ref={ans} class="nano-hidden" aria-label="Responde S o N" onKeyDown={(e) => onPromptKey(e as unknown as KeyboardEvent)} />
            <button class="mini" onClick={() => (setAnswer(name), setPrompt({ kind: 'save', then: 'exit' }))}>
              Sí
            </button>
            <button class="mini" onClick={onClose}>
              No
            </button>
            <button class="mini" onClick={() => setPrompt(null)}>
              Cancelar
            </button>
          </span>
        ) : prompt ? (
          <label class="nano-prompt">
            {prompt.kind === 'save' ? 'Nombre del archivo a escribir: ' : 'Buscar: '}
            <input ref={ans} value={answer} onInput={(e) => setAnswer((e.target as HTMLInputElement).value)} onKeyDown={(e) => onPromptKey(e as unknown as KeyboardEvent)} />
          </label>
        ) : (
          <span>{status}</span>
        )}
      </div>
      <div class="nano-keys">
        {[
          ['^G', 'Ayuda', 'g'],
          ['^O', 'Guardar', 'o'],
          ['^W', 'Buscar', 'w'],
          ['^K', 'Cortar', 'k'],
          ['^U', 'Pegar', 'u'],
          ['^C', 'Posición', 'c'],
          ['^X', 'Salir', 'x'],
        ].map(([k, l, a]) => (
          <button key={k} class="nano-key" onClick={() => accion(a)} title={`Ctrl+${a.toUpperCase()}`}>
            <b>{k}</b> {l}
          </button>
        ))}
      </div>
      <p class="nano-hint">Tip: el navegador no deja usar Ctrl+W, así que para buscar usa el botón ^W.</p>
    </div>
  );
}
