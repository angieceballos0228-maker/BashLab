// Mi libreta: referencia que se llena sola con cada concepto aprendido.
import { useMemo, useState } from 'preact/hooks';
import type { Progreso } from '../engine/progress';
import { libreta, buscarEnLibreta } from '../engine/practica';
import { Md } from './md';
import { Codigo } from './exercises';
import { Conchita } from './Mascot';

export function LibretaView({ p }: { p: Progreso }) {
  const [q, setQ] = useState('');
  const todas = useMemo(() => libreta(p), [p.lecciones]);
  const xs = buscarEnLibreta(todas, q);
  const grupos: { titulo: string; items: typeof xs }[] = [];
  for (const e of xs) {
    const g = grupos[grupos.length - 1];
    if (g && g.titulo === e.unidadTitulo) g.items.push(e);
    else grupos.push({ titulo: e.unidadTitulo, items: [e] });
  }
  return (
    <div class="libreta">
      <section class="tarjeta libreta-head">
        <div>
          <h1>Mi libreta</h1>
          <p class="muted">Cada concepto que aprendes queda aquí, con su ejemplo. Llevas {todas.length}.</p>
        </div>
        <input type="search" class="buscador" placeholder="Buscar: comillas, grep, carpeta…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="Buscar en la libreta" />
      </section>
      {todas.length === 0 ? (
        <section class="tarjeta vacio">
          <Conchita humor="pensando" size={100} />
          <p>Tu libreta está vacía. Termina tu primera lección y aquí aparecerán los conceptos que aprendas.</p>
        </section>
      ) : xs.length === 0 ? (
        <section class="tarjeta vacio">
          <p>Nada coincide con «{q}». Prueba con otra palabra.</p>
        </section>
      ) : (
        grupos.map((g) => (
          <section key={g.titulo} class="libreta-grupo">
            <h2>{g.titulo}</h2>
            <div class="libreta-items">
              {g.items.map((e) => (
                <article key={e.id} class="tarjeta entrada">
                  <h3>{e.titulo}</h3>
                  <small class="muted">{e.leccion}</small>
                  <Md text={e.texto} />
                  {e.ejemplo && <Codigo src={e.ejemplo} />}
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
