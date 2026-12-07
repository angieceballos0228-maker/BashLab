// Perfil, estadísticas, logros, exportar/importar y ajustes.
import { useState } from 'preact/hooks';
import { LOGROS, exportar, validarImportado, xpHoy, rachaVigente, hoy, type Progreso, type Ajustes } from '../engine/progress';
import { todasLasLecciones, totalEjercicios } from '../content';
import { Conchita } from './Mascot';

export function Perfil({ p, onImportar, onReiniciar }: { p: Progreso; onImportar: (p: Progreso) => void; onReiniciar: () => void }) {
  const [texto, setTexto] = useState('');
  const [msg, setMsg] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const lecs = todasLasLecciones();
  const hechas = lecs.filter((l) => p.lecciones[l.id]?.completada).length;
  const precision = (() => {
    const v = Object.values(p.lecciones);
    return v.length ? Math.round(v.reduce((a, b) => a + b.mejor, 0) / v.length) : 0;
  })();
  const dias = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const k = hoy(d);
    return { k, xp: p.xpPorDia[k] ?? 0, n: ['D', 'L', 'M', 'M', 'J', 'V', 'S'][d.getDay()] };
  });
  const max = Math.max(p.ajustes.meta, ...dias.map((d) => d.xp));
  const json = exportar(p);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(json);
      setMsg('Copiado. Guárdalo en un archivo de texto o en tus notas.');
    } catch {
      setTexto(json);
      setMsg('No se pudo copiar automáticamente: el texto quedó en el recuadro, cópialo a mano.');
    }
  };
  const importar = (raw: string) => {
    try {
      const np = validarImportado(JSON.parse(raw));
      onImportar(np);
      setMsg('¡Progreso importado!');
      setTexto('');
    } catch (e) {
      setMsg(`No se pudo importar: ${(e as Error).message}`);
    }
  };
  return (
    <div class="perfil">
      <section class="tarjeta perfil-head">
        <Conchita humor="feliz" size={100} />
        <div>
          <h1>Angie</h1>
          <p class="muted">Aprendiendo Bash con Conchita</p>
        </div>
      </section>
      <section class="stats">
        <div class="stat">
          <b>{p.xp}</b>
          <span>XP total</span>
        </div>
        <div class="stat">
          <b>🔥 {rachaVigente(p)}</b>
          <span>Racha (mejor: {p.mejorRacha})</span>
        </div>
        <div class="stat">
          <b>
            {hechas}/{lecs.length}
          </b>
          <span>Lecciones</span>
        </div>
        <div class="stat">
          <b>{precision}%</b>
          <span>Precisión promedio</span>
        </div>
        <div class="stat">
          <b>{p.comandosLab}</b>
          <span>Comandos en el Laboratorio</span>
        </div>
        <div class="stat">
          <b>{totalEjercicios()}</b>
          <span>Ejercicios disponibles</span>
        </div>
      </section>
      <section class="tarjeta">
        <h2>Últimos 7 días</h2>
        <div class="barras" role="img" aria-label={`XP por día: ${dias.map((d) => d.xp).join(', ')}`}>
          {dias.map((d) => (
            <div key={d.k} class="barra-dia">
              <div class="barra-v" style={{ height: `${Math.round((d.xp / max) * 100)}%` }} title={`${d.xp} XP`} />
              <small>{d.n}</small>
            </div>
          ))}
          <div class="meta-linea" style={{ bottom: `${(p.ajustes.meta / max) * 100}%` }}>
            <span>meta {p.ajustes.meta}</span>
          </div>
        </div>
        <p class="muted">Hoy llevas {xpHoy(p)} de {p.ajustes.meta} XP.</p>
      </section>
      <section class="tarjeta">
        <h2>Logros</h2>
        <div class="logros">
          {Object.entries(LOGROS).map(([k, l]) => (
            <div key={k} class={`logro ${p.logros.includes(k) ? 'si' : ''}`}>
              <span>{p.logros.includes(k) ? '🏅' : '○'}</span>
              <div>
                <b>{l.titulo}</b>
                <small>{l.desc}</small>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section class="tarjeta">
        <h2>Guardar o pasar tu progreso</h2>
        <p class="muted">Tu progreso se guarda en este navegador. Para llevarlo a otra computadora, cópialo y pégalo allá.</p>
        <div class="fila">
          <button class="btn sec" onClick={copiar}>
            📋 Copiar progreso
          </button>
          <label class="btn sec">
            📂 Importar desde archivo
            <input
              type="file"
              accept=".json,.txt,application/json,text/plain"
              class="sr-only"
              onChange={async (e) => {
                const f = (e.target as HTMLInputElement).files?.[0];
                if (f) importar(await f.text());
              }}
            />
          </label>
        </div>
        <textarea class="mono" rows={4} placeholder="…o pega aquí tu progreso y presiona Importar" value={texto} onInput={(e) => setTexto((e.target as HTMLTextAreaElement).value)} aria-label="Progreso en texto" />
        <div class="fila">
          <button class="btn" disabled={!texto.trim()} onClick={() => importar(texto)}>
            Importar texto
          </button>
          {confirmar ? (
            <>
              <span>¿Borrar TODO tu progreso?</span>
              <button class="btn peligro" onClick={() => (setConfirmar(false), onReiniciar(), setMsg('Progreso reiniciado.'))}>
                Sí, borrar
              </button>
              <button class="btn sec" onClick={() => setConfirmar(false)}>
                No
              </button>
            </>
          ) : (
            <button class="btn sec" onClick={() => setConfirmar(true)}>
              Reiniciar progreso
            </button>
          )}
        </div>
        {msg && <p role="status">{msg}</p>}
      </section>
    </div>
  );
}

export function AjustesView({ a, onCambio }: { a: Ajustes; onCambio: (a: Ajustes) => void }) {
  const set = <K extends keyof Ajustes>(k: K, v: Ajustes[K]) => onCambio({ ...a, [k]: v });
  return (
    <div class="ajustes tarjeta">
      <h1>Ajustes</h1>
      <fieldset>
        <legend>Meta diaria</legend>
        <div class="fila">
          {[10, 20, 30, 50].map((m) => (
            <button key={m} class={`chip ${a.meta === m ? 'sel' : ''}`} onClick={() => set('meta', m)} aria-pressed={a.meta === m}>
              {m} XP {m === 10 ? '· tranqui' : m === 20 ? '· normal' : m === 30 ? '· en serio' : '· intensa'}
            </button>
          ))}
        </div>
      </fieldset>
      <label class="check">
        <input type="checkbox" checked={a.sinVidas} onChange={(e) => set('sinVidas', (e.target as HTMLInputElement).checked)} />
        Modo sin vidas (equivocarte no cuesta nada)
      </label>
      <label class="check">
        <input type="checkbox" checked={a.movimientoReducido} onChange={(e) => set('movimientoReducido', (e.target as HTMLInputElement).checked)} />
        Reducir animaciones
      </label>
      <label class="check">
        <input type="checkbox" checked={a.altoContraste} onChange={(e) => set('altoContraste', (e.target as HTMLInputElement).checked)} />
        Alto contraste
      </label>
      <label class="rango">
        Tamaño de letra de la terminal: {a.fontSize}px
        <input type="range" min={12} max={22} value={a.fontSize} onInput={(e) => set('fontSize', Number((e.target as HTMLInputElement).value))} />
      </label>
      <p class="muted">Todo funciona sin internet y sin servidor: los comandos corren dentro de esta página. Todos los datos (empresa, IPs, empleados, sucursales) son ficticios.</p>
    </div>
  );
}
