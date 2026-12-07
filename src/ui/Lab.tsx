// Laboratorio: terminal libre con Conchita al lado y botón para reiniciar el mundo.
import { useMemo, useRef, useState } from 'preact/hooks';
import { TerminalView } from './TerminalView';
import { ConchitaPanel } from './ConchitaPanel';
import { createDeltasim } from '../world/deltasim';
import { explicarError, erroresDePrincipiante, avisos, type Nota } from '../engine/explain';
import type { Machine } from '../shell/interpreter';
import { nodoAJson, jsonANodo } from '../vfs/serialize';
import type { CommandRecord } from '../term/terminal';

const KEY = 'conchita-shell-lab-v1';

function cargarMundo(): Machine {
  const m = createDeltasim();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const home = jsonANodo(JSON.parse(raw));
      m.vfs.lookup('/home').children!.set('angie', home);
    }
  } catch {
    /* se usa el mundo nuevo */
  }
  return m;
}

function guardarMundo(m: Machine) {
  try {
    localStorage.setItem(KEY, JSON.stringify(nodoAJson(m.vfs.lookup('/home/angie'))));
  } catch {
    /* sin almacenamiento */
  }
}

let mundoActual: Machine | null = null;

const GREETING =
  '\x1b[1;33mLaboratorio de Conchita\x1b[0m · servidor \x1b[1mdeltasim\x1b[0m (simulado, sin red real)\r\n' +
  'Aquí puedes practicar lo que quieras. Escribe \x1b[1mhelp\x1b[0m o \x1b[1mman ls\x1b[0m si necesitas ayuda.\r\n\r\n';

const CHULETA: [string, string][] = [
  ['pwd', '¿dónde estoy?'],
  ['ls -la', 'ver todo'],
  ['cd carpeta', 'entrar'],
  ['cd ..', 'subir'],
  ['cat archivo', 'ver archivo'],
  ['grep -i texto archivo', 'buscar'],
  ['wc -l archivo', 'contar líneas'],
  ['nano archivo', 'editar'],
  ['cmd > archivo', 'guardar salida'],
  ['cmd1 | cmd2', 'tubería'],
];

export function Lab({ fontSize, onComando }: { fontSize: number; onComando: () => void }) {
  const [rk, setRk] = useState(0);
  const [notas, setNotas] = useState<Nota[]>([]);
  const [confirmar, setConfirmar] = useState(false);
  const m = useMemo(() => {
    if (!mundoActual || rk > 0) mundoActual = rk > 0 ? createDeltasim() : cargarMundo();
    return mundoActual;
  }, [rk]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const onCommand = (r: CommandRecord) => {
    setNotas([...erroresDePrincipiante(r.input), ...explicarError(r.input, r.stderr, r.status), ...(r.status === 0 ? avisos(r.input) : [])]);
    onComando();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => guardarMundo(m), 400);
  };

  return (
    <div class="lab">
      <div class="lab-main">
        <div class="lab-bar">
          <h2>Laboratorio</h2>
          {confirmar ? (
            <span class="fila">
              ¿Seguro? Se pierden tus archivos del Laboratorio.
              <button
                class="btn peligro"
                onClick={() => {
                  try {
                    localStorage.removeItem(KEY);
                  } catch {
                    /* nada */
                  }
                  setConfirmar(false);
                  setNotas([]);
                  setRk(rk + 1);
                }}
              >
                Sí, reiniciar
              </button>
              <button class="btn sec" onClick={() => setConfirmar(false)}>
                No
              </button>
            </span>
          ) : (
            <button class="btn sec" onClick={() => setConfirmar(true)}>
              ↺ Reiniciar mundo
            </button>
          )}
        </div>
        <TerminalView machine={m} fontSize={fontSize} greeting={GREETING} historyKey="conchita-shell-historial" onCommand={onCommand} resetKey={rk} class="term-lab" />
      </div>
      <div class="lab-side">
        <ConchitaPanel notas={notas} />
        <details class="chuleta" open>
          <summary>Acordeón rápido</summary>
          <table>
            <tbody>
              {CHULETA.map(([c, d]) => (
                <tr key={c}>
                  <td>
                    <code>{c}</code>
                  </td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </div>
  );
}
