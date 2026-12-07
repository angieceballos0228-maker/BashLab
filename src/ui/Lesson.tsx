// Reproductor de una lección: cola de ejercicios, pistas, vidas, retroalimentación y resumen.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Ejercicio, Leccion } from '../engine/types';
import type { Veredicto } from '../engine/validate';
import { xpBase } from '../engine/path';
import { componentePara, NOMBRE_TIPO, type Checker } from './exercises';
import { Conchita } from './Mascot';
import { Md } from './md';

export interface ResultadoLeccion {
  aciertos: number;
  total: number;
  xp: number;
  fallados: string[];
  acertados: string[];
  segundos: number;
}

interface Props {
  leccion: Leccion;
  titulo: string;
  vidas: number;
  sinVidas: boolean;
  /** Repaso: no cuesta vidas. */
  practica?: boolean;
  fontSize: number;
  onVidaPerdida: () => void;
  onTerminar: (r: ResultadoLeccion) => void;
  onSalir: () => void;
  onActivarSinVidas: () => void;
  onIrLab: () => void;
}

function pistasDe(ex: Ejercicio): string[] {
  const p = [...(ex.pistas ?? [])];
  const sol = ex.solucionReferencia ?? (ex.solucionEditor ? `nano ${ex.solucionEditor.ruta}` : undefined);
  const genericas: Partial<Record<Ejercicio['tipo'], string>> = {
    opcion_multiple: 'Lee cada opción con calma y descarta las que claramente no son.',
    verdadero_falso: 'Piensa en un ejemplo concreto: ¿se cumple siempre?',
    leer_script: 'Sigue el código línea por línea, como si fueras la computadora.',
    que_imprime: 'Imagina que eres bash: primero se expanden comillas y comodines, luego corre el comando.',
    completar: 'Mira lo que va antes y después de cada hueco.',
    ordenar_lineas: 'Primero el comando, luego las opciones, al final los argumentos.',
    encontrar_error: 'Busca espacios que falten, comillas sin cerrar o palabras mal escritas.',
    emparejar: 'Empieza por las parejas que estás segura y deja las difíciles al final.',
    traducir: 'Piensa primero qué comando hace eso, luego qué opción y sobre qué archivo.',
    de_memoria: 'Piensa en la forma: comando, opciones, argumentos.',
    tarea_terminal: 'Puedes usar ls y pwd para orientarte. Equivocarte en la terminal no cuesta vidas.',
    escribir_script: 'Empieza por lo más simple y prueba seguido con «Probar».',
  };
  if (!p[0]) p[0] = genericas[ex.tipo] ?? 'Relee el enunciado.';
  if (!p[1]) {
    if (sol) p[1] = `Empieza con: ${sol.trim().split(/\s+/)[0]}`;
    else if (ex.huecos) p[1] = `El primer hueco empieza con «${ex.huecos[0][0][0]}».`;
    else if (ex.opciones && ex.correcta !== undefined) p[1] = 'Voy a quitar una opción incorrecta.';
    else if (ex.lineas) p[1] = `La primera pieza es: ${ex.lineas[0]}`;
    else if (ex.lineaError) p[1] = `El error está en la mitad ${ex.lineaError <= ex.codigo!.split('\n').length / 2 ? 'de arriba' : 'de abajo'}.`;
    else p[1] = 'Relee con calma la explicación anterior.';
  }
  if (!p[2]) {
    if (sol) p[2] = `Una solución: ${sol}`;
    else if (ex.huecos) {
      let i = 0;
      p[2] = `Respuesta: ${ex.plantilla!.replace(/___/g, () => ex.huecos![i++][0])}`;
    } else if (ex.opciones && ex.correcta !== undefined) p[2] = `Es: ${ex.opciones[ex.correcta]}`;
    else if (ex.lineas) p[2] = `Orden: ${ex.lineas.join('  →  ')}`;
    else if (ex.lineaError) p[2] = `Es la línea ${ex.lineaError}.`;
    else if (ex.pares) p[2] = ex.pares.map((x) => `${x[0]} = ${x[1]}`).join(' · ');
    else p[2] = 'Pide ayuda en el Laboratorio probando el código.';
  }
  return p.slice(0, 3);
}

export function LessonPlayer(p: Props) {
  const [cola, setCola] = useState<Ejercicio[]>(() => [...p.leccion.ejercicios]);
  const [i, setI] = useState(0);
  const [intento, setIntento] = useState(0);
  const [veredicto, setVeredicto] = useState<Veredicto | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [pistas, setPistas] = useState(0);
  const [xp, setXp] = useState(0);
  const [fallados, setFallados] = useState<string[]>([]);
  const [acertados, setAcertados] = useState<string[]>([]);
  const [sinVidasModal, setSinVidasModal] = useState(false);
  const [salirModal, setSalirModal] = useState(false);
  const checker = useRef<Checker | null>(null);
  const [, force] = useState(0);
  const inicio = useRef(Date.now());
  const ex = cola[i];
  const repetidos = useRef(new Map<string, number>());
  const pistasEx = useMemo(() => (ex ? pistasDe(ex) : []), [ex?.id]);
  const total = p.leccion.ejercicios.length;
  const calificables = p.leccion.ejercicios.filter((e) => e.tipo !== 'concepto').length;

  useEffect(() => {
    setVeredicto(null);
    setPistas(0);
  }, [i]);

  const descartadas = useMemo(() => {
    if (!ex || pistas < 2 || !ex.opciones || ex.correcta === undefined) return [];
    const malas = ex.opciones.map((_, k) => k).filter((k) => k !== ex.correcta);
    return malas.slice(0, Math.max(1, malas.length - 1));
  }, [pistas >= 2, ex?.id]);

  if (!ex) return null;
  const Comp = componentePara(ex.tipo);
  const bind = (c: Checker) => {
    checker.current = c;
    force((n) => n + 1);
  };

  const terminar = (fall: string[], acer: string[], xpTot: number) => {
    const aciertos = new Set(acer.filter((a) => !fall.includes(a))).size;
    p.onTerminar({ aciertos, total: calificables, xp: xpTot, fallados: [...new Set(fall)], acertados: [...new Set(acer)], segundos: Math.round((Date.now() - inicio.current) / 1000) });
  };

  const calificar = (v: Veredicto) => {
    setVeredicto(v);
    const c = checker.current;
    if (c?.sinCalificar) return;
    if (v.ok) {
      const rep = repetidos.current.get(ex.id) ?? 0;
      let gan = Math.max(0, xpBase(ex) - pistas);
      if (rep > 0) gan = Math.floor(gan / 2);
      setXp((x) => x + gan);
      setAcertados((a) => [...a, ex.id]);
    } else {
      setFallados((f) => [...f, ex.id]);
      const rep = repetidos.current.get(ex.id) ?? 0;
      if (rep < 2) {
        repetidos.current.set(ex.id, rep + 1);
        setCola((q) => [...q, ex]);
      }
      if (!p.practica && !p.sinVidas) {
        p.onVidaPerdida();
        if (p.vidas - 1 <= 0) setSinVidasModal(true);
      }
    }
  };

  const revisar = async () => {
    const c = checker.current;
    if (!c || revisando) return;
    if (c.sinCalificar) {
      siguiente();
      return;
    }
    if (!c.listo) return;
    setRevisando(true);
    try {
      calificar(await c.revisar());
    } catch (e) {
      calificar({ ok: false, motivo: `Error del simulador: ${(e as Error).message}` });
    } finally {
      setRevisando(false);
    }
  };

  const siguiente = () => {
    if (i + 1 >= cola.length) {
      terminar(fallados, acertados, xp);
      return;
    }
    setI(i + 1);
    setIntento((n) => n + 1);
  };

  const pedirPista = () => {
    if (pistas < 3) setPistas(pistas + 1);
  };

  const progreso = Math.min(100, Math.round((i / cola.length) * 100));
  const c = checker.current;

  return (
    <div class="leccion" onKeyDown={(e) => e.key === 'Enter' && veredicto && (e.target as HTMLElement).tagName !== 'TEXTAREA' && siguiente()}>
      <header class="lec-top">
        <button class="icon" aria-label="Salir de la lección" onClick={() => setSalirModal(true)}>
          ✕
        </button>
        <div class="barra" role="progressbar" aria-valuenow={progreso} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${progreso}%` }} />
        </div>
        <span class="vidas" title="Vidas">
          {p.practica ? '🛟 práctica' : p.sinVidas ? '∞' : `❤ ${p.vidas}`}
        </span>
      </header>
      <main class="lec-main">
        <div class="lec-tipo">
          {NOMBRE_TIPO[ex.tipo]}
          {repetidos.current.get(ex.id) && !veredicto ? ' · otra oportunidad' : ''}
        </div>
        <h2 class="enunciado">
          <Md text={ex.enunciado} />
        </h2>
        <Comp key={`${ex.id}-${intento}`} ex={ex} bind={bind} bloqueado={!!veredicto} fontSize={p.fontSize} descartadas={descartadas} autoOk={() => !veredicto && void revisar()} />
        {pistas > 0 && !veredicto && (
          <div class="pistas" aria-live="polite">
            {pistasEx.slice(0, pistas).map((t, k) => (
              <div key={k} class="pista">
                <b>Pista {k + 1}:</b> {t}
              </div>
            ))}
          </div>
        )}
      </main>
      <footer class={`lec-foot ${veredicto ? (veredicto.ok || c?.sinCalificar ? 'ok' : 'mal') : ''}`}>
        {veredicto && !c?.sinCalificar ? (
          <div class="feedback" role="status">
            <Conchita humor={veredicto.ok ? 'fiesta' : 'oops'} size={64} />
            <div>
              <h3>{veredicto.ok ? ['¡Muy bien!', '¡Eso!', '¡Exacto!', '¡Bien hecho!'][i % 4] : 'Casi…'}</h3>
              {!veredicto.ok && veredicto.motivo && <p class="motivo">{veredicto.motivo}</p>}
              {!veredicto.ok && veredicto.salida !== undefined && veredicto.esperado !== undefined && (
                <div class="diff">
                  <div>
                    <small>Obtuviste</small>
                    <pre>{veredicto.salida || '(nada)'}</pre>
                  </div>
                  <div>
                    <small>Se esperaba</small>
                    <pre>{veredicto.esperado || '(nada)'}</pre>
                  </div>
                </div>
              )}
              {ex.explicacion && ex.tipo !== 'concepto' && <Md text={ex.explicacion} />}
            </div>
          </div>
        ) : (
          <div class="acciones-izq">
            {!c?.sinCalificar && (
              <button class="btn sec" onClick={pedirPista} disabled={pistas >= 3}>
                💡 Pista {pistas > 0 ? `(${pistas}/3)` : ''}
              </button>
            )}
            {pistas > 0 && <small class="muted">Cada pista resta 1 XP de este ejercicio, pero no cuesta vidas.</small>}
          </div>
        )}
        <div class="acciones">
          {veredicto ? (
            <button class="btn" onClick={siguiente} autoFocus>
              Continuar
            </button>
          ) : (
            <button id="btn-revisar" class="btn" onClick={revisar} disabled={!c || (!c.listo && !c.sinCalificar) || revisando}>
              {c?.sinCalificar ? 'Continuar' : revisando ? 'Revisando…' : ex.tipo === 'tarea_terminal' ? 'Revisar' : 'Comprobar'}
            </button>
          )}
        </div>
      </footer>
      {sinVidasModal && (
        <div class="modal" role="dialog" aria-label="Sin vidas">
          <div class="modal-box">
            <Conchita humor="dormida" size={96} />
            <h3>Te quedaste sin vidas</h3>
            <p>Se recupera una vida cada 30 minutos. Mientras, puedes practicar libremente en el Laboratorio, o activar el modo sin vidas (sin castigo por equivocarte).</p>
            <div class="fila">
              <button class="btn" onClick={() => (setSinVidasModal(false), p.onActivarSinVidas())}>
                Activar modo sin vidas
              </button>
              <button class="btn sec" onClick={p.onIrLab}>
                Ir al Laboratorio
              </button>
              <button class="btn sec" onClick={p.onSalir}>
                Salir
              </button>
            </div>
          </div>
        </div>
      )}
      {salirModal && (
        <div class="modal" role="dialog" aria-label="Salir">
          <div class="modal-box">
            <Conchita humor="pensando" size={96} />
            <h3>¿Salir de la lección?</h3>
            <p>Perderás el avance de esta lección (las vidas que ya usaste no regresan).</p>
            <div class="fila">
              <button class="btn" onClick={() => setSalirModal(false)}>
                Seguir aprendiendo
              </button>
              <button class="btn sec" onClick={p.onSalir}>
                Salir
              </button>
            </div>
          </div>
        </div>
      )}
      <span class="sr-only">
        Ejercicio {Math.min(i + 1, total)} de {cola.length}
      </span>
    </div>
  );
}
