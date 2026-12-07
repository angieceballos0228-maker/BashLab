// Panel "Conchita te explica": traduce errores y da consejos.
import type { Nota } from '../engine/explain';
import { Conchita, type Humor } from './Mascot';

const IDLE = [
  'Escribe un comando y presiona Enter. Si algo sale mal, aquí te explico qué pasó.',
  'Tip: presiona Tab para completar nombres de archivos.',
  'Tip: la flecha ↑ trae el comando anterior.',
  'Tip: si algo no termina, Ctrl+C lo detiene.',
];

export function ConchitaPanel({ notas, compacto }: { notas: Nota[]; compacto?: boolean }) {
  const humor: Humor = notas.some((n) => n.tipo === 'error') ? 'oops' : notas.some((n) => n.tipo === 'aviso') ? 'pensando' : notas.length ? 'feliz' : 'feliz';
  const idle = IDLE[Math.floor(Date.now() / 60000) % IDLE.length];
  return (
    <aside class={`conchita-panel ${compacto ? 'compacto' : ''}`} aria-live="polite" aria-label="Conchita te explica">
      <div class="cp-head">
        <Conchita humor={humor} size={compacto ? 56 : 76} />
        <strong>Conchita te explica</strong>
      </div>
      {notas.length === 0 ? (
        <p class="cp-idle">{idle}</p>
      ) : (
        notas.slice(0, 3).map((n, i) => (
          <div key={i} class={`nota nota-${n.tipo}`}>
            <b>{n.titulo}</b>
            <p>{n.texto}</p>
            {n.ejemplo && (
              <p class="ej">
                Prueba: <code>{n.ejemplo}</code>
              </p>
            )}
          </div>
        ))
      )}
    </aside>
  );
}
