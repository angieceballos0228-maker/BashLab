// Un componente por tipo de ejercicio. Cada uno "registra" su función de revisión.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Ejercicio } from '../engine/types';
import { aplicarChecks, mundoPara, normaliza, salidaDe, validarComando, validarCompletar, validarScript, correr, type Veredicto } from '../engine/validate';
import type { Machine } from '../shell/interpreter';
import type { CommandRecord } from '../term/terminal';
import { explicarError, erroresDePrincipiante, avisos, type Nota } from '../engine/explain';
import { TerminalView } from './TerminalView';
import { ConchitaPanel } from './ConchitaPanel';
import { Md } from './md';
import { resaltar } from './Nano';
import { Conchita } from './Mascot';

export interface Checker {
  listo: boolean;
  revisar: () => Promise<Veredicto>;
  /** Si es true, el botón dice «Continuar» y no se califica. */
  sinCalificar?: boolean;
}

export interface ExProps {
  ex: Ejercicio;
  bind: (c: Checker) => void;
  bloqueado: boolean; // ya se respondió
  /** Para tareas en terminal: avisa que ya se cumplió. */
  autoOk?: () => void;
  fontSize?: number;
  /** Pista de nivel 2 en opción múltiple: opciones descartadas. */
  descartadas?: number[];
}

function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

export function Codigo({ src, numeros }: { src: string; numeros?: boolean }) {
  const ls = src.split('\n');
  return (
    <pre class="code hl">
      {ls.map((l, i) => (
        <div key={i} class="code-line">
          {numeros && <span class="ln">{i + 1}</span>}
          <span dangerouslySetInnerHTML={{ __html: resaltar(l).replace(/\n$/, '') || ' ' }} />
        </div>
      ))}
    </pre>
  );
}

// ---------------------------------------------------------------- concepto
export function Concepto({ ex, bind }: ExProps) {
  const [out, setOut] = useState<string | null>(null);
  useEffect(() => bind({ listo: true, sinCalificar: true, revisar: async () => ({ ok: true }) }), [ex.id]);
  return (
    <div class="ex-concepto">
      <div class="concepto-txt">
        <Md text={ex.explicacion ?? ''} />
      </div>
      {ex.codigo && (
        <div class="probar">
          <Codigo src={ex.codigo} />
          <button class="btn sec" onClick={async () => setOut(await salidaDe(ex.codigo!, ex.setup))}>
            ▶ Ver qué hace
          </button>
          {out !== null && <pre class="salida">{out || '(no imprime nada)'}</pre>}
        </div>
      )}
      <div class="concepto-mascota" aria-hidden="true">
        <Conchita humor={ex.codigo ? 'pensando' : 'feliz'} size={150} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- opción múltiple / V-F / leer script
export function Opciones({ ex, bind, bloqueado, descartadas = [] }: ExProps) {
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => {
    bind({ listo: sel !== null, revisar: async () => ({ ok: sel === ex.correcta, motivo: sel === ex.correcta ? undefined : `La respuesta correcta es: ${ex.opciones![ex.correcta!]}` }) });
  }, [sel, ex.id]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (bloqueado || (e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const n = Number(e.key);
      if (n >= 1 && n <= (ex.opciones?.length ?? 0) && !descartadas.includes(n - 1)) setSel(n - 1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [bloqueado, ex.id, descartadas.join()]);
  return (
    <div>
      {ex.codigo && <Codigo src={ex.codigo} numeros={ex.tipo === 'leer_script'} />}
      <div class={`opciones ${ex.tipo === 'verdadero_falso' ? 'vf' : ''}`} role="radiogroup">
        {ex.opciones!.map((o, i) => (
          <button
            key={i}
            role="radio"
            aria-checked={sel === i}
            class={`opcion ${sel === i ? 'sel' : ''} ${bloqueado && i === ex.correcta ? 'buena' : ''} ${bloqueado && sel === i && i !== ex.correcta ? 'mala' : ''}`}
            disabled={bloqueado || descartadas.includes(i)}
            onClick={() => setSel(i)}
          >
            <span class="tecla">{i + 1}</span>
            <span class="txt">{/[`$|>]|^[a-z]+ -/.test(o) ? <code>{o}</code> : o}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ¿qué imprime?
function comparaSalida(a: string, b: string): boolean {
  const lin = (s: string) => normaliza(s).split('\n').map((l) => l.trim());
  const x = lin(a);
  const y = lin(b);
  if (x.join('\n') === y.join('\n')) return true;
  if (/\t/.test(b) || /^\s+\d/m.test(b)) {
    const c = (l: string[]) => l.map((s) => s.replace(/\s+/g, ' ')).join('\n');
    return c(x) === c(y);
  }
  return false;
}

export function QueImprime({ ex, bind, bloqueado }: ExProps) {
  const [esperado, setEsperado] = useState<string | null>(null);
  const [resp, setResp] = useState('');
  const [nada, setNada] = useState(false);
  useEffect(() => {
    let vivo = true;
    void salidaDe(ex.codigo!, ex.setup).then((s) => vivo && setEsperado(ex.respuesta ?? s));
    return () => {
      vivo = false;
    };
  }, [ex.id]);
  useEffect(() => {
    bind({
      listo: esperado !== null && (nada || resp.trim() !== ''),
      revisar: async () => {
        const r = nada ? '' : resp;
        const ok = comparaSalida(r, esperado ?? '');
        return { ok, salida: r, esperado: esperado ?? '', motivo: ok ? undefined : 'La salida real es diferente.' };
      },
    });
  }, [esperado, resp, nada, ex.id]);
  return (
    <div>
      <Codigo src={ex.codigo!} />
      <label class="lbl">Escribe lo que aparecería en la pantalla:</label>
      <textarea class="mono resp" rows={Math.min(8, Math.max(2, (esperado ?? '').split('\n').length))} value={resp} disabled={bloqueado || nada} spellcheck={false} autocapitalize="off" onInput={(e) => setResp((e.target as HTMLTextAreaElement).value)} aria-label="Tu respuesta" />
      <label class="check">
        <input type="checkbox" checked={nada} disabled={bloqueado} onChange={(e) => setNada((e.target as HTMLInputElement).checked)} /> No imprime nada
      </label>
    </div>
  );
}

// ---------------------------------------------------------------- completar
export function Completar({ ex, bind, bloqueado }: ExProps) {
  const segs = ex.plantilla!.split('___');
  const [vals, setVals] = useState<string[]>(() => segs.slice(1).map(() => ''));
  const [foco, setFoco] = useState(0);
  const banco = useMemo(() => (ex.banco ? shuffle(ex.banco) : null), [ex.id]);
  useEffect(() => {
    bind({ listo: vals.every((v) => v.trim()), revisar: () => validarCompletar(ex, vals).then((v) => (v.ok ? v : { ...v, motivo: `Una respuesta correcta: ${fill(ex)}` })) });
  }, [vals.join('\u0000'), ex.id]);
  const set = (i: number, v: string) => setVals(vals.map((x, j) => (j === i ? v : x)));
  return (
    <div>
      <div class="plantilla mono">
        {segs.map((s, i) => (
          <span key={i}>
            <span class="pl-txt">{s}</span>
            {i < segs.length - 1 && (
              <input
                class={`hueco ${foco === i ? 'foco' : ''}`}
                value={vals[i]}
                size={Math.max(3, vals[i].length + 1)}
                disabled={bloqueado}
                spellcheck={false}
                autocapitalize="off"
                aria-label={`Hueco ${i + 1}`}
                onFocus={() => setFoco(i)}
                onInput={(e) => set(i, (e.target as HTMLInputElement).value)}
              />
            )}
          </span>
        ))}
      </div>
      {banco && (
        <div class="banco" aria-label="Banco de palabras">
          {banco.map((w, i) => (
            <button
              key={i}
              class="chip mono"
              disabled={bloqueado}
              onClick={() => {
                const target = vals[foco] === '' ? foco : vals.findIndex((v) => v === '');
                const t = target < 0 ? foco : target;
                set(t, w);
                const nxt = vals.findIndex((v, j) => v === '' && j !== t);
                if (nxt >= 0) setFoco(nxt);
              }}
            >
              {w}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function fill(ex: Ejercicio): string {
  let i = 0;
  return ex.plantilla!.replace(/___/g, () => ex.huecos![i++][0]);
}

// ---------------------------------------------------------------- ordenar líneas
export function Ordenar({ ex, bind, bloqueado }: ExProps) {
  const inicial = useMemo(() => {
    let s = shuffle(ex.lineas!.map((t, i) => ({ t, i })));
    if (s.every((x, k) => x.i === k) && s.length > 1) s = [...s.slice(1), s[0]];
    return s;
  }, [ex.id]);
  const [usadas, setUsadas] = useState<number[]>([]);
  useEffect(() => {
    bind({
      listo: usadas.length === ex.lineas!.length,
      revisar: async () => {
        const r = usadas.map((k) => inicial[k].t).join('\n');
        const ok = r === ex.lineas!.join('\n');
        return { ok, motivo: ok ? undefined : 'El orden correcto es:\n' + ex.lineas!.join('\n') };
      },
    });
  }, [usadas.join(), ex.id]);
  const multilinea = ex.lineas!.some((l) => l.length > 14);
  return (
    <div>
      <div class={`orden-resp ${multilinea ? 'col' : ''}`} aria-label="Tu orden">
        {usadas.length === 0 && <span class="vacio">Toca las piezas en orden</span>}
        {usadas.map((k) => (
          <button key={k} class="chip mono" disabled={bloqueado} onClick={() => setUsadas(usadas.filter((x) => x !== k))}>
            {inicial[k].t}
          </button>
        ))}
      </div>
      <div class={`banco ${multilinea ? 'col' : ''}`}>
        {inicial.map((x, k) => (
          <button key={k} class="chip mono" disabled={bloqueado || usadas.includes(k)} onClick={() => setUsadas([...usadas, k])}>
            {x.t}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- encontrar el error
export const sinEspacios = (x: string) => x.trim().replace(/\s+/g, ' ');

export function revisarError(ex: Ejercicio, sel: number | null, fix: string): Veredicto {
  if (sel !== ex.lineaError) return { ok: false, motivo: `El error está en la línea ${ex.lineaError}.` };
  if (ex.correccion?.length && !ex.correccion.some((c) => sinEspacios(c) === sinEspacios(fix)))
    return { ok: false, motivo: `Encontraste la línea, pero la corrección no quedó. Una forma correcta: \`${ex.correccion[0]}\`` };
  return { ok: true };
}

export function EncontrarError({ ex, bind, bloqueado }: ExProps) {
  const [sel, setSel] = useState<number | null>(null);
  const [fix, setFix] = useState('');
  const lineas = ex.codigo!.split('\n');
  const pideFix = !!ex.correccion?.length;
  useEffect(() => {
    bind({ listo: sel !== null && (!pideFix || fix.trim() !== ''), revisar: async () => revisarError(ex, sel, fix) });
  }, [sel, fix, ex.id]);
  return (
    <div>
      <div class="code hl lineas-click" role="listbox" aria-label="Líneas del código">
        {lineas.map((l, i) => (
          <button
            key={i}
            role="option"
            aria-selected={sel === i + 1}
            disabled={bloqueado}
            class={`code-line btnline ${sel === i + 1 ? 'sel' : ''} ${bloqueado && i + 1 === ex.lineaError ? 'mala' : ''}`}
            onClick={() => {
              setSel(i + 1);
              setFix(l);
            }}
          >
            <span class="ln">{i + 1}</span>
            <span dangerouslySetInnerHTML={{ __html: resaltar(l).replace(/\n$/, '') || ' ' }} />
          </button>
        ))}
      </div>
      {pideFix && sel !== null && (
        <label class="fix-linea">
          <span>Ahora corrige la línea {sel}:</span>
          <input class="mono" value={fix} disabled={bloqueado} spellcheck={false} autocapitalize="off" autocomplete="off" onInput={(e) => setFix((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('btn-revisar')?.click()} />
        </label>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- emparejar
export function Emparejar({ ex, bind, bloqueado }: ExProps) {
  const izq = ex.pares!.map((p) => p[0]);
  const der = useMemo(() => shuffle(ex.pares!.map((p) => p[1])), [ex.id]);
  const [a, setA] = useState<number | null>(null);
  const [hechos, setHechos] = useState<number[]>([]);
  const [fallas, setFallas] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    bind({ listo: hechos.length === izq.length, revisar: async () => ({ ok: fallas === 0, motivo: fallas ? `Tuviste ${fallas} intento${fallas > 1 ? 's' : ''} equivocado${fallas > 1 ? 's' : ''}.` : undefined }) });
  }, [hechos.length, fallas, ex.id]);
  const elegirDer = (txt: string) => {
    if (a === null) return;
    const ok = ex.pares![a][1] === txt;
    if (ok) {
      setHechos([...hechos, a]);
      setA(null);
    } else {
      setFallas(fallas + 1);
      setFlash(txt);
      setTimeout(() => setFlash(null), 500);
    }
  };
  return (
    <div class="emparejar">
      <div class="col">
        {izq.map((t, i) => (
          <button key={i} class={`par mono ${a === i ? 'sel' : ''} ${hechos.includes(i) ? 'hecho' : ''}`} disabled={bloqueado || hechos.includes(i)} onClick={() => setA(i)}>
            {t}
          </button>
        ))}
      </div>
      <div class="col">
        {der.map((t, i) => {
          const usado = hechos.some((h) => ex.pares![h][1] === t);
          return (
            <button key={i} class={`par ${usado ? 'hecho' : ''} ${flash === t ? 'mala' : ''}`} disabled={bloqueado || usado} onClick={() => elegirDer(t)}>
              {t}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- traducir / de memoria
export function Comando({ ex, bind, bloqueado }: ExProps) {
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [ex.id]);
  useEffect(() => {
    bind({ listo: v.trim() !== '', revisar: () => validarComando(ex, v) });
  }, [v, ex.id]);
  return (
    <div class="cmd-input">
      <span class="prompt-mini mono">angie@deltasim:~$</span>
      <input ref={ref} class="mono" value={v} disabled={bloqueado} spellcheck={false} autocapitalize="off" autocomplete="off" aria-label="Escribe el comando" onInput={(e) => setV((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('btn-revisar')?.click()} />
    </div>
  );
}

// ---------------------------------------------------------------- tarea en la terminal
export function Tarea({ ex, bind, bloqueado, autoOk, fontSize }: ExProps) {
  const [m, setM] = useState<Machine | null>(null);
  const [notas, setNotas] = useState<Nota[]>([]);
  const comandos = useRef<string[]>([]);
  const ultimo = useRef<CommandRecord | null>(null);
  const yaOk = useRef(false);
  useEffect(() => {
    let vivo = true;
    comandos.current = [];
    ultimo.current = null;
    yaOk.current = false;
    void mundoPara(ex.setup).then((x) => vivo && setM(x));
    return () => {
      vivo = false;
    };
  }, [ex.id]);
  const revisar = async (): Promise<Veredicto> => {
    if (!m) return { ok: false, motivo: 'La terminal todavía no está lista.' };
    const r = ultimo.current;
    return aplicarChecks(ex.checks ?? [], m, { salida: r ? r.stdout + r.stderr : '', status: r?.status ?? 0, codigo: comandos.current.join('\n'), cwd: r?.cwd ?? ex.cwdInicial ?? '/home/angie', setup: ex.setup, inicio: ex.cwdInicial });
  };
  useEffect(() => {
    bind({ listo: !!m && comandos.current.length > 0, revisar });
  }, [m, ex.id, notas]);
  const onCommand = async (r: CommandRecord) => {
    comandos.current.push(r.input);
    ultimo.current = r;
    const n = [...erroresDePrincipiante(r.input), ...explicarError(r.input, r.stderr, r.status), ...(r.status === 0 ? avisos(r.input) : [])];
    setNotas(n);
    if (!bloqueado && !yaOk.current) {
      const v = await revisar();
      if (v.ok) {
        yaOk.current = true;
        autoOk?.();
      }
    }
  };
  return (
    <div class="tarea">
      {m ? <TerminalView machine={m} cwd={ex.cwdInicial} fontSize={fontSize} onCommand={(r) => void onCommand(r)} class="term-tarea" /> : <div class="term-cargando">Preparando el servidor…</div>}
      <ConchitaPanel notas={notas} compacto />
    </div>
  );
}

// ---------------------------------------------------------------- escribir un script
export function Script({ ex, bind, bloqueado }: ExProps) {
  const [code, setCode] = useState(ex.inicial ?? '#!/bin/bash\n');
  const [out, setOut] = useState<string | null>(null);
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => {
    bind({ listo: code.trim().length > 12, revisar: () => validarScript(ex, code) });
  }, [code, ex.id]);
  const probar = async () => {
    const caso = ex.casos?.[0] ?? {};
    const m = await mundoPara([ex.setup, caso.setup].filter(Boolean).join('\n'));
    const r = await correr(m, code, { args: caso.args, stdin: caso.stdin, name: ex.archivoScript ?? 'script.sh' });
    setOut(`$ bash ${ex.archivoScript ?? 'script.sh'}${caso.args?.length ? ' ' + caso.args.join(' ') : ''}\n${r.stdout}${r.stderr}[código de salida: ${r.status}]`);
  };
  return (
    <div class="script-ed">
      <div class="nano-edit small">
        <pre ref={pre} class="nano-hl" aria-hidden="true" dangerouslySetInnerHTML={{ __html: resaltar(code) }} />
        <textarea
          class="nano-ta"
          value={code}
          disabled={bloqueado}
          spellcheck={false}
          autocapitalize="off"
          aria-label="Tu script"
          onInput={(e) => setCode((e.target as HTMLTextAreaElement).value)}
          onScroll={(e) => {
            if (pre.current) pre.current.scrollTop = (e.target as HTMLTextAreaElement).scrollTop;
          }}
        />
      </div>
      <button class="btn sec" onClick={probar} disabled={bloqueado}>
        ▶ Probar
      </button>
      {out !== null && <pre class="salida">{out}</pre>}
    </div>
  );
}

export function componentePara(tipo: Ejercicio['tipo']) {
  switch (tipo) {
    case 'concepto':
      return Concepto;
    case 'opcion_multiple':
    case 'verdadero_falso':
    case 'leer_script':
      return Opciones;
    case 'que_imprime':
      return QueImprime;
    case 'completar':
      return Completar;
    case 'ordenar_lineas':
      return Ordenar;
    case 'encontrar_error':
      return EncontrarError;
    case 'emparejar':
      return Emparejar;
    case 'traducir':
    case 'de_memoria':
      return Comando;
    case 'tarea_terminal':
      return Tarea;
    case 'escribir_script':
      return Script;
  }
}

export const NOMBRE_TIPO: Record<Ejercicio['tipo'], string> = {
  concepto: 'Concepto',
  opcion_multiple: 'Elige la respuesta',
  verdadero_falso: '¿Verdadero o falso?',
  que_imprime: '¿Qué imprime?',
  completar: 'Completa',
  ordenar_lineas: 'Ordena',
  encontrar_error: 'Encuentra el error',
  traducir: 'Escribe el comando',
  emparejar: 'Une las parejas',
  tarea_terminal: 'En la terminal',
  escribir_script: 'Escribe el script',
  de_memoria: 'De memoria',
  leer_script: 'Lee el código',
};
