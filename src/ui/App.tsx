// Aplicación principal: navegación, progreso y pantallas.
import { useEffect, useRef, useState } from 'preact/hooks';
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
  registrarResultados,
  sumarTiempo,
  ganarVida,
  fusionar,
  validarImportado,
  virgen,
  LOGROS,
  VIDAS_MAX,
  type Progreso,
} from '../engine/progress';
import { COFRE_XP } from '../engine/path';
import { buscarEjercicio, HABILIDADES } from '../content';
import { sesionPractica, habilidadesDebiles } from '../engine/practica';
import { nube, marcarLabSincronizado, nombreDeCuenta, type EstadoNube } from '../engine/nube';
import { Bienvenida } from './Bienvenida';
import { LibretaView } from './Libreta';
import { MapView } from './MapView';
import { LessonPlayer, type ResultadoLeccion } from './Lesson';
import { Lab } from './Lab';
import { Perfil, AjustesView } from './Profile';
import { Conchita } from './Mascot';

type Ruta = 'mapa' | 'lab' | 'libreta' | 'perfil' | 'ajustes';
const RUTAS: Ruta[] = ['mapa', 'lab', 'libreta', 'perfil', 'ajustes'];

function rutaDeHash(): Ruta {
  const h = location.hash.replace('#', '') as Ruta;
  return RUTAS.includes(h) ? h : 'mapa';
}

interface Activa {
  u?: Unidad;
  l: Leccion;
  practica?: boolean;
  /** Sesión de «Practicar» (devuelve una vida al terminar). */
  fortalecer?: boolean;
}

interface Resumen {
  r: ResultadoLeccion;
  xp: number;
  l: Leccion;
  aprobado: boolean;
  logros: string[];
  metaCumplida: boolean;
  habilidades: string[];
  vidaGanada: boolean;
}

export function App() {
  const [p, setP] = useState<Progreso>(() => actualizarVidas(cargar()));
  const [ruta, setRuta] = useState<Ruta>(rutaDeHash);
  const [activa, setActiva] = useState<Activa | null>(null);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [, tick] = useState(0);
  const [estadoNube, setEstadoNube] = useState<EstadoNube>('buscando');
  const nubeLista = useRef(false); // ya se leyó la copia de la nube
  const desdeNube = useRef(false);

  useEffect(() => {
    const nada = virgen(p); // aún no hay nada que guardar (no pisar la copia de la nube)
    const q = desdeNube.current || nada ? p : { ...p, actualizado: Date.now() };
    desdeNube.current = false;
    guardar(q);
    if (nubeLista.current && !nada) void nube().then((n) => n?.escribir('progreso', JSON.stringify(q), q.actualizado));
  }, [p]);

  // Quien ya estudiaba antes de que existiera el nombre: se sugiere el de su cuenta.
  useEffect(() => {
    if (estadoNube !== 'nube' || p.ajustes.nombre || virgen(p)) return;
    void nombreDeCuenta().then((n) => n && setP((x) => (x.ajustes.nombre ? x : { ...x, ajustes: { ...x.ajustes, nombre: n } })));
  }, [estadoNube]);

  // Guardado en la cuenta (solo cuando la app corre en claude.ai).
  useEffect(() => {
    let vivo = true;
    const espera = setTimeout(() => setEstadoNube((e) => (e === 'buscando' ? 'local' : e)), 8000);
    const sincronizar = async () => {
      const n = await nube();
      if (!vivo) return;
      if (!n) {
        setEstadoNube((e) => (e === 'buscando' ? 'local' : e));
        return;
      }
      if (!nubeLista.current) setEstadoNube('conectando');
      try {
        const [rp, rl] = await Promise.all([n.leer('progreso'), n.leer('lab')]);
        if (!vivo) return;
        if (rp) {
          const remoto = validarImportado(JSON.parse(rp.json));
          setP((local) => {
            const f = actualizarVidas(fusionar(local, remoto));
            desdeNube.current = f.actualizado === remoto.actualizado && JSON.stringify(f) === JSON.stringify(remoto);
            return f;
          });
        }
        marcarLabSincronizado(rl);
        const primera = !nubeLista.current;
        nubeLista.current = true;
        setEstadoNube('nube');
        if (primera && !rp) setP((x) => ({ ...x })); // sube la copia local
      } catch {
        if (vivo) setEstadoNube(nubeLista.current ? 'nube' : 'error');
      }
    };
    void sincronizar();
    const vis = () => document.visibilityState === 'visible' && void sincronizar();
    document.addEventListener('visibilitychange', vis);
    const reintento = setInterval(() => !nubeLista.current && void sincronizar(), 60000);
    return () => {
      vivo = false;
      clearTimeout(espera);
      document.removeEventListener('visibilitychange', vis);
      clearInterval(reintento);
    };
  }, []);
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

  const practicar = () => {
    const s = sesionPractica(p);
    if (!s.ejercicios.length) {
      setAviso('Termina tu primera lección para poder practicar.');
      return;
    }
    const titulo = 'Practicar: ' + s.habilidades.map((h) => h.nombre).join(' · ');
    setActiva({ l: { id: 'practica', titulo, introduce: [], ejercicios: s.ejercicios }, practica: true, fortalecer: true });
  };

  const terminar = (r: ResultadoLeccion) => {
    if (!activa) return;
    const l = activa.l;
    const pct = r.total ? r.aciertos / r.total : 1;
    const aprobado = !l.examen || pct >= 0.8;
    let xp = r.xp + (aprobado ? 5 : 0) + (r.fallados.length === 0 && r.total > 0 ? 5 : 0);
    if (l.examen && aprobado) xp += 10;
    const antesMeta = xpHoy(p) >= p.ajustes.meta;
    let q = sumarTiempo(sumarXP(p, xp), r.segundos);
    // Fuerza por habilidad: un ejercicio fallado cuenta como error aunque luego se acierte.
    const res = [...new Set([...r.acertados, ...r.fallados])]
      .map((id) => ({ e: buscarEjercicio(id)?.ej, ok: !r.fallados.includes(id) }))
      .filter((x) => x.e && x.e.tipo !== 'concepto')
      .map((x) => ({ habilidades: x.e!.habilidades ?? [], ok: x.ok }));
    q = registrarResultados(q, res);
    const reforzadas = [...new Set(res.filter((x) => x.ok).flatMap((x) => x.habilidades))].map((h) => HABILIDADES.get(h)?.nombre).filter((x): x is string => !!x);
    const scriptOk = r.acertados.some((id) => !r.fallados.includes(id) && buscarEjercicio(id)?.ej.tipo === 'escribir_script');
    if (scriptOk && !q.logros.includes('primer_script')) q = { ...q, logros: [...q.logros, 'primer_script'] };
    let vidaGanada = false;
    if (activa.fortalecer && r.total > 0) {
      const antes = actualizarVidas(q).vidas;
      q = ganarVida(q);
      vidaGanada = q.vidas > antes;
      if (!q.logros.includes('practica')) q = { ...q, logros: [...q.logros, 'practica'] };
    }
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
    const extra = [scriptOk && !p.logros.includes('primer_script') ? 'primer_script' : '', activa.fortalecer && !p.logros.includes('practica') ? 'practica' : ''].filter(Boolean);
    setResumen({ r, xp, l, aprobado, logros: [...extra, ...nuevos], metaCumplida: !antesMeta && xpHoy(q2) >= q2.ajustes.meta, habilidades: reforzadas, vidaGanada });
    setActiva(null);
  };

  const cofre = (id: string) => {
    if (p.cofres[id]) return;
    setP(sumarXP({ ...p, cofres: { ...p.cofres, [id]: true } }, COFRE_XP));
    setAviso(`🎁 ¡Abriste un cofre! +${COFRE_XP} XP`);
  };

  // Primera vez: pedir el nombre (cuando ya se sabe si hay progreso guardado en la cuenta).
  if (virgen(p) && estadoNube !== 'buscando' && estadoNube !== 'conectando') {
    return <Bienvenida enCuenta={estadoNube === 'nube'} onListo={(nombre, meta) => setP((x) => ({ ...x, ajustes: { ...x.ajustes, nombre, meta } }))} />;
  }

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
        <a class="marca" href="#mapa" onClick={() => ir('mapa')} aria-label="BashLab, inicio">
          <Conchita size={44} />
          <span>
            Bash<b>Lab</b>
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
              ['libreta', '📓', 'Libreta'],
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
            {resumen.habilidades.length > 0 && (
              <p class="muted">
                💪 Reforzaste: <b>{resumen.habilidades.slice(0, 5).join(', ')}</b>
                {resumen.habilidades.length > 5 ? ` y ${resumen.habilidades.length - 5} más` : ''}
              </p>
            )}
            {resumen.vidaGanada && <p class="exito">❤ Recuperaste una vida por practicar.</p>}
            {resumen.r.fallados.length > 0 && <p class="muted">Los ejercicios que fallaste quedan en «Repasar errores».</p>}
            <button class="btn grande" onClick={() => setResumen(null)} autoFocus>
              Continuar
            </button>
          </div>
        ) : ruta === 'mapa' ? (
          <MapView p={p} onAbrir={abrir} onCofre={cofre} onRepaso={repaso} onPracticar={practicar} debiles={habilidadesDebiles(p).length} />
        ) : ruta === 'lab' ? (
          <Lab fontSize={p.ajustes.fontSize} onComando={() => setP((x) => revisarLogros({ ...x, comandosLab: x.comandosLab + 1 }).p)} />
        ) : ruta === 'libreta' ? (
          <LibretaView p={p} />
        ) : ruta === 'perfil' ? (
          <Perfil p={p} nube={estadoNube} onImportar={(np) => setP(actualizarVidas(np))} onReiniciar={() => setP(nuevoProgreso())} />
        ) : (
          <AjustesView a={p.ajustes} onCambio={(a) => setP({ ...p, ajustes: a })} />
        )}
      </main>
      <footer class="pie">
        BashLab · simulador educativo. Todo (empresa, servidores, IPs, personas) es ficticio. Funciona sin conexión.{' '}
        {estadoNube === 'nube' ? '☁️ Progreso guardado en tu cuenta.' : '💾 Progreso guardado en este navegador.'}
      </footer>
    </div>
  );
}
