// Aplicación principal: navegación, progreso y pantallas.
import { useEffect, useState } from 'preact/hooks';
import type { Leccion, Unidad } from '../engine/types';
import {
  cargar,
  guardar,
  actualizarVidas,
  perderVida,
  sumarXP,
  registrarLeccion,
  agregarError,
  quitarError,
  revisarLogros,
  nuevoProgreso,
  msParaVida,
  xpHoy,
  rachaVigente,
  LOGROS,
  VIDAS_MAX,
  type Progreso,
} from '../engine/progress';
import { COFRE_XP } from '../engine/path';
import { buscarEjercicio } from '../content';
import { MapView } from './MapView';
import { LessonPlayer, type ResultadoLeccion } from './Lesson';
import { Lab } from './Lab';
import { Perfil, AjustesView } from './Profile';
import { Conchita } from './Mascot';

type Ruta = 'mapa' | 'lab' | 'perfil' | 'ajustes';
const RUTAS: Ruta[] = ['mapa', 'lab', 'perfil', 'ajustes'];

function rutaDeHash(): Ruta {
  const h = location.hash.replace('#', '') as Ruta;
  return RUTAS.includes(h) ? h : 'mapa';
}

interface Activa {
  u?: Unidad;
  l: Leccion;
  practica?: boolean;
}

interface Resumen {
  r: ResultadoLeccion;
  xp: number;
  l: Leccion;
  aprobado: boolean;
  logros: string[];
  metaCumplida: boolean;
}

export function App() {
  const [p, setP] = useState<Progreso>(() => actualizarVidas(cargar()));
  const [ruta, setRuta] = useState<Ruta>(rutaDeHash);
  const [activa, setActiva] = useState<Activa | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    guardar(p);
  }, [p]);
  useEffect(() => {
    const h = () => {
      setRuta(rutaDeHash());
      setActiva(null);
      setResumen(null);
    };
    window.addEventListener('hashchange', h);
    const t = setInterval(() => {
      setP((x) => actualizarVidas(x));
      tick((n) => n + 1);
    }, 30000);
    return () => {
      window.removeEventListener('hashchange', h);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('reducido', p.ajustes.movimientoReducido);
    document.documentElement.classList.toggle('contraste', p.ajustes.altoContraste);
  }, [p.ajustes.movimientoReducido, p.ajustes.altoContraste]);

  const ir = (r: Ruta) => {
    setActiva(null);
    setResumen(null);
    if (location.hash !== '#' + r) location.hash = r;
    setRuta(r);
  };

  const abrir = (u: Unidad, l: Leccion) => {
    const q = actualizarVidas(p);
    if (q.vidas <= 0 && !q.ajustes.sinVidas) {
      setAviso(`No tienes vidas. La siguiente llega en ${Math.ceil(msParaVida(q) / 60000)} min. Puedes repasar errores (no cuesta vidas), ir al Laboratorio o activar el modo sin vidas en Ajustes.`);
      return;
    }
    setResumen(null);
    setActiva({ u, l });
  };

  const repaso = () => {
    const ejs = p.errores
      .map((id) => buscarEjercicio(id)?.ej)
      .filter((e): e is NonNullable<typeof e> => !!e && e.tipo !== 'concepto')
      .slice(-12);
    if (!ejs.length) return;
    setActiva({ l: { id: 'repaso', titulo: 'Repaso de errores', introduce: [], ejercicios: ejs }, practica: true });
  };

  const terminar = (r: ResultadoLeccion) => {
    if (!activa) return;
    const l = activa.l;
    const pct = r.total ? r.aciertos / r.total : 1;
    const aprobado = !l.examen || pct >= 0.8;
    let xp = r.xp + (aprobado ? 5 : 0) + (r.fallados.length === 0 && r.total > 0 ? 5 : 0);
    if (l.examen && aprobado) xp += 10;
    const antesMeta = xpHoy(p) >= p.ajustes.meta;
    let q = sumarXP(p, xp);
    if (activa.practica) {
      for (const id of r.acertados) if (!r.fallados.includes(id)) q = quitarError(q, id);
      if (p.errores.length && !q.errores.length && !q.logros.includes('repaso')) q = { ...q, logros: [...q.logros, 'repaso'] };
    } else {
      for (const id of r.fallados) q = agregarError(q, id);
      if (aprobado) q = registrarLeccion(q, l.id, r.aciertos, r.total);
      if (l.examen && aprobado && activa.u) {
        // aprobar el examen completa la unidad (sirve para "saltarla")
        for (const x of activa.u.lecciones) if (!q.lecciones[x.id]?.completada) q = registrarLeccion(q, x.id, 1, 2);
      }
    }
    const { p: q2, nuevos } = revisarLogros(q);
    setP(q2);
    setResumen({ r, xp, l, aprobado, logros: nuevos, metaCumplida: !antesMeta && xpHoy(q2) >= q2.ajustes.meta });
    setActiva(null);
  };

  const cofre = (id: string) => {
    if (p.cofres[id]) return;
    setP(sumarXP({ ...p, cofres: { ...p.cofres, [id]: true } }, COFRE_XP));
    setAviso(`🎁 ¡Abriste un cofre! +${COFRE_XP} XP`);
  };

  const metaPct = Math.min(100, Math.round((xpHoy(p) / p.ajustes.meta) * 100));

  if (activa) {
    return (
      <LessonPlayer
        key={activa.l.id}
        leccion={activa.l}
        titulo={activa.l.titulo}
        vidas={p.vidas}
        sinVidas={p.ajustes.sinVidas}
        practica={activa.practica}
        fontSize={p.ajustes.fontSize}
        onVidaPerdida={() => setP((x) => perderVida(x))}
        onTerminar={terminar}
        onSalir={() => setActiva(null)}
        onActivarSinVidas={() => setP((x) => ({ ...x, ajustes: { ...x.ajustes, sinVidas: true } }))}
        onIrLab={() => ir('lab')}
      />
    );
  }

  return (
    <div class="app">
      <header class="top">
        <a class="marca" href="#mapa" onClick={() => ir('mapa')} aria-label="Conchita Shell, inicio">
          <Conchita size={44} />
          <span>
            Conchita <b>Shell</b>
          </span>
        </a>
        <div class="stats-top">
          <span title="Racha de días">🔥 {rachaVigente(p)}</span>
          <span title="XP total">⚡ {p.xp}</span>
          <span title={p.vidas < VIDAS_MAX ? `Siguiente vida en ${Math.ceil(msParaVida(p) / 60000)} min` : 'Vidas completas'}>{p.ajustes.sinVidas ? '❤ ∞' : `❤ ${p.vidas}`}</span>
          <span class="meta" title={`Meta diaria: ${xpHoy(p)}/${p.ajustes.meta} XP`}>
            <svg viewBox="0 0 36 36" width="30" height="30" aria-hidden="true">
              <circle cx="18" cy="18" r="15" fill="none" stroke="var(--linea)" stroke-width="4" />
              <circle cx="18" cy="18" r="15" fill="none" stroke="var(--ambar)" stroke-width="4" stroke-dasharray={`${(metaPct / 100) * 94.2} 94.2`} transform="rotate(-90 18 18)" stroke-linecap="round" />
            </svg>
            <small>
              {xpHoy(p)}/{p.ajustes.meta}
            </small>
          </span>
        </div>
        <nav class="nav" aria-label="Secciones">
          {(
            [
              ['mapa', '🗺️', 'Aprender'],
              ['lab', '🧪', 'Laboratorio'],
              ['perfil', '🐢', 'Perfil'],
              ['ajustes', '⚙️', 'Ajustes'],
            ] as [Ruta, string, string][]
          ).map(([r, ic, t]) => (
            <a key={r} href={`#${r}`} class={ruta === r ? 'activo' : ''} aria-current={ruta === r ? 'page' : undefined} onClick={() => ir(r)}>
              <span aria-hidden="true">{ic}</span> {t}
            </a>
          ))}
        </nav>
      </header>
      <main class="contenido">
        {aviso && (
          <div class="toast" role="status" onClick={() => setAviso(null)}>
            {aviso} <button class="icon" aria-label="Cerrar">✕</button>
          </div>
        )}
        {resumen ? (
          <div class="resumen tarjeta">
            <Conchita humor={resumen.aprobado ? 'fiesta' : 'pensando'} size={140} />
            <h1>{resumen.aprobado ? (resumen.l.examen ? '¡Examen aprobado!' : '¡Lección terminada!') : 'Te faltó poquito'}</h1>
            {!resumen.aprobado && <p>Para aprobar el examen necesitas 80% de aciertos. Repasa y vuelve a intentarlo: ¡ya casi!</p>}
            <div class="stats">
              <div class="stat">
                <b>+{resumen.xp}</b>
                <span>XP</span>
              </div>
              <div class="stat">
                <b>{resumen.r.total ? Math.round((resumen.r.aciertos / resumen.r.total) * 100) : 100}%</b>
                <span>Precisión</span>
              </div>
              <div class="stat">
                <b>
                  {Math.floor(resumen.r.segundos / 60)}:{String(resumen.r.segundos % 60).padStart(2, '0')}
                </b>
                <span>Tiempo</span>
              </div>
            </div>
            {resumen.metaCumplida && <p class="exito">🎯 ¡Cumpliste tu meta del día!</p>}
            {resumen.logros.map((k) => (
              <p key={k} class="exito">
                🏅 Logro nuevo: <b>{LOGROS[k]?.titulo}</b> — {LOGROS[k]?.desc}
              </p>
            ))}
            {resumen.r.fallados.length > 0 && <p class="muted">Los ejercicios que fallaste quedan en «Repasar errores».</p>}
            <button class="btn grande" onClick={() => setResumen(null)} autoFocus>
              Continuar
            </button>
          </div>
        ) : ruta === 'mapa' ? (
          <MapView p={p} onAbrir={abrir} onCofre={cofre} onRepaso={repaso} />
        ) : ruta === 'lab' ? (
          <Lab fontSize={p.ajustes.fontSize} onComando={() => setP((x) => revisarLogros({ ...x, comandosLab: x.comandosLab + 1 }).p)} />
        ) : ruta === 'perfil' ? (
          <Perfil p={p} onImportar={(np) => setP(actualizarVidas(np))} onReiniciar={() => setP(nuevoProgreso())} />
        ) : (
          <AjustesView a={p.ajustes} onCambio={(a) => setP({ ...p, ajustes: a })} />
        )}
      </main>
      <footer class="pie">Conchita Shell · simulador educativo. Todo (empresa, servidores, IPs, personas) es ficticio. Funciona sin conexión.</footer>
    </div>
  );
}
