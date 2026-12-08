// Mapa del camino: unidades, lecciones, cofres, repaso y exámenes.
import type { Leccion, Unidad } from '../engine/types';
import type { Progreso } from '../engine/progress';
import { SECCIONES, PROXIMAS } from '../content';
import { estadoLeccion, unidadCompletada, unidadDesbloqueada, cofreTras, siguienteLeccion, COFRE_XP } from '../engine/path';
import { Conchita } from './Mascot';
import { Codigo } from './exercises';

interface Props {
  p: Progreso;
  onAbrir: (u: Unidad, l: Leccion) => void;
  onCofre: (id: string) => void;
  onRepaso: () => void;
  onPracticar: () => void;
  debiles: number;
}

const OFFS = [0, 60, 90, 60, 0, -60, -90, -60];

export function MapView({ p, onAbrir, onCofre, onRepaso, onPracticar, debiles }: Props) {
  const algoHecho = Object.values(p.lecciones).some((l) => l.completada);
  const sig = siguienteLeccion(p);
  return (
    <div class="mapa">
      <section class="mapa-head">
        <Conchita humor={sig ? 'feliz' : 'fiesta'} size={110} />
        <div>
          <h1>{sig ? `¡A practicar${p.ajustes.nombre ? `, ${p.ajustes.nombre}` : ''}!` : '¡Terminaste todo lo disponible!'}</h1>
          <p>{sig ? `Sigue con: ${sig.u.titulo} · ${sig.l.titulo}` : 'Mientras llegan las siguientes secciones, repasa o juega en el Laboratorio.'}</p>
          <div class="fila">
            {sig && (
              <button class="btn grande" onClick={() => onAbrir(sig.u, sig.l)}>
                Continuar ▶
              </button>
            )}
            <button class="btn sec" onClick={onRepaso} disabled={p.errores.length === 0} title={p.errores.length ? '' : 'No tienes errores pendientes'}>
              🔁 Repasar errores ({p.errores.length})
            </button>
            {algoHecho && (
              <button class="btn sec" onClick={onPracticar}>
                💪 Practicar
              </button>
            )}
          </div>
          {debiles > 0 && (
            <p class="aviso-debil">
              {debiles === 1 ? '1 habilidad se está debilitando.' : `${debiles} habilidades se están debilitando.`} Usa <b>Practicar</b> para refrescarlas (y recuperar una vida).
            </p>
          )}
        </div>
      </section>
      {SECCIONES.map((s) => (
        <section key={s.id} class="seccion">
          <h2>{s.titulo}</h2>
          <p class="muted">{s.descripcion}</p>
          {s.unidades.map((u) => {
            const abierta = unidadDesbloqueada(p, u);
            const hecha = unidadCompletada(p, u);
            let n = 0;
            return (
              <article key={u.id} class={`unidad ${abierta ? '' : 'cerrada'} ${hecha ? 'hecha' : ''}`}>
                <header>
                  <div>
                    <small>Unidad {u.id.slice(1)}</small>
                    <h3>{u.titulo}</h3>
                    <p>{u.descripcion}</p>
                  </div>
                  {hecha && <span class="sello">✓ Completada</span>}
                  {!abierta && <span class="sello gris">🔒 Termina la unidad anterior</span>}
                </header>
                <ol class="camino">
                  {u.lecciones.map((l, i) => {
                    const st = estadoLeccion(p, u, l);
                    const pl = p.lecciones[l.id];
                    const off = OFFS[n++ % OFFS.length];
                    const cofre = cofreTras(u, i);
                    const cofreOff = OFFS[n % OFFS.length];
                    if (cofre) n++;
                    return (
                      <>
                        <li key={l.id} style={{ transform: `translateX(${off}px)` }}>
                          <button class={`nodo ${st} ${l.examen ? 'examen' : ''}`} disabled={st === 'bloqueada'} onClick={() => onAbrir(u, l)} aria-label={`${l.titulo} (${st})`}>
                            <span class="nodo-ic">{l.examen ? '🏆' : st === 'completada' ? '★' : st === 'bloqueada' ? '🔒' : '▶'}</span>
                          </button>
                          <div class="nodo-txt">
                            <b>{l.titulo}</b>
                            {pl?.completada ? (
                              <small>
                                {'★'.repeat(pl.estrellas)}
                                {'☆'.repeat(3 - pl.estrellas)} · {pl.mejor}%
                              </small>
                            ) : l.examen && st === 'disponible' && !hecha ? (
                              <small>Apruébalo con 80% para saltar la unidad</small>
                            ) : (
                              <small>{l.ejercicios.length} ejercicios</small>
                            )}
                          </div>
                        </li>
                        {cofre && (
                          <li key={cofre} style={{ transform: `translateX(${cofreOff}px)` }}>
                            <button
                              class={`nodo cofre ${p.cofres[cofre] ? 'completada' : pl?.completada ? 'disponible' : 'bloqueada'}`}
                              disabled={!!p.cofres[cofre] || !pl?.completada}
                              onClick={() => onCofre(cofre)}
                              aria-label={p.cofres[cofre] ? 'Cofre abierto' : `Cofre: ${COFRE_XP} XP`}
                            >
                              <span class="nodo-ic">{p.cofres[cofre] ? '📭' : '🎁'}</span>
                            </button>
                            <div class="nodo-txt">
                              <small>{p.cofres[cofre] ? 'Cofre abierto' : `Cofre sorpresa (+${COFRE_XP} XP)`}</small>
                            </div>
                          </li>
                        )}
                      </>
                    );
                  })}
                </ol>
                {hecha && u.yaEntiendes && (
                  <div class="ya-entiendes">
                    <h4>💡 {u.yaEntiendes.titulo}</h4>
                    <Codigo src={u.yaEntiendes.codigo} />
                    <p>{u.yaEntiendes.explicacion}</p>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      ))}
      {PROXIMAS.map((s) => (
        <section key={s.id} class="seccion proxima">
          <h2>🔒 {s.titulo}</h2>
          <p class="muted">{s.descripcion} · Llega en una próxima fase.</p>
        </section>
      ))}
    </div>
  );
}
