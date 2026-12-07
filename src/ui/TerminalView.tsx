// Componente que monta la terminal (xterm), el editor nano y la barra de teclas para celular.
import { useEffect, useRef, useState } from 'preact/hooks';
import { TermSession, type CommandRecord, type EditorRequest } from '../term/terminal';
import type { Machine } from '../shell/interpreter';
import { Nano } from './Nano';

interface Props {
  machine: Machine;
  cwd?: string;
  fontSize?: number;
  greeting?: string;
  historyKey?: string;
  onCommand?: (r: CommandRecord) => void;
  onReady?: (t: TermSession) => void;
  /** Cambia este número para reiniciar la terminal con otra máquina. */
  resetKey?: number;
  class?: string;
}

const TECLAS: [string, string][] = [
  ['Tab', '\t'],
  ['Ctrl+C', '\x03'],
  ['↑', '\x1b[A'],
  ['↓', '\x1b[B'],
  ['←', '\x1b[D'],
  ['→', '\x1b[C'],
  ['|', '|'],
  ['>', '>'],
  ['~', '~'],
  ['/', '/'],
  ['-', '-'],
  ['$', '$'],
  ['"', '"'],
  ["'", "'"],
];

export function TerminalView(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const sess = useRef<TermSession | null>(null);
  const [editor, setEditor] = useState<{ req: EditorRequest; done: () => void } | null>(null);
  const cb = useRef(p.onCommand);
  cb.current = p.onCommand;

  useEffect(() => {
    if (!host.current) return;
    const t = new TermSession(host.current, {
      machine: p.machine,
      fontSize: p.fontSize,
      greeting: p.greeting,
      historyKey: p.historyKey,
      cwd: p.cwd,
      onCommand: (r) => cb.current?.(r),
      openEditor: (req) =>
        new Promise<void>((resolve) => {
          setEditor({ req, done: resolve });
        }),
    });
    sess.current = t;
    p.onReady?.(t);
    setTimeout(() => t.focus(), 50);
    return () => {
      t.dispose();
      sess.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.resetKey ?? 0]);

  useEffect(() => {
    if (p.fontSize) sess.current?.setFontSize(p.fontSize);
  }, [p.fontSize]);

  return (
    <div class={`termwrap ${p.class ?? ''}`}>
      <div class="term" ref={host} onClick={() => sess.current?.focus()} />
      <div class="keybar" role="toolbar" aria-label="Teclas especiales">
        {TECLAS.map(([l, s]) => (
          <button
            key={l}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              sess.current?.input(s);
              sess.current?.focus();
            }}
          >
            {l}
          </button>
        ))}
      </div>
      {editor && (
        <Nano
          req={editor.req}
          onClose={() => {
            const d = editor.done;
            setEditor(null);
            d();
          }}
        />
      )}
    </div>
  );
}
