// «Practicar»: sesiones con las habilidades más débiles, y «Mi libreta».
import type { Ejercicio } from './types';
import { fuerza, UMBRAL_DEBIL, type Progreso } from './progress';
import { HABILIDADES, SECCIONES, type Habilidad } from '../content';

export interface FuerzaHabilidad {
  h: Habilidad;
  f: number;
}

/** Habilidades de lecciones ya completadas, de la más débil a la más fuerte. */
export function habilidadesAprendidas(p: Progreso, ahora = Date.now()): FuerzaHabilidad[] {
  const r: FuerzaHabilidad[] = [];
  for (const h of HABILIDADES.values()) {
    if (!p.lecciones[h.leccion]?.completada) continue;
    // Si se completó saltando la unidad (examen) y nunca se practicó, cuenta como «a medias».
    const e = p.habilidades[h.id];
    r.push({ h, f: e ? fuerza(e, ahora) : 0.5 });
  }
  return r.sort((a, b) => a.f - b.f);
}

export function habilidadesDebiles(p: Progreso, ahora = Date.now()): FuerzaHabilidad[] {
  return habilidadesAprendidas(p, ahora).filter((x) => x.f < UMBRAL_DEBIL);
}

function mezclar<T>(a: T[], rnd: () => number): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

/**
 * Arma una sesión de práctica: hasta 4 habilidades (las más débiles),
 * con prioridad a los ejercicios que se fallaron antes.
 */
export function sesionPractica(p: Progreso, n = 12, rnd = Math.random, ahora = Date.now()): { ejercicios: Ejercicio[]; habilidades: Habilidad[] } {
  const aprendidas = habilidadesAprendidas(p, ahora);
  if (!aprendidas.length) return { ejercicios: [], habilidades: [] };
  const debiles = aprendidas.filter((x) => x.f < UMBRAL_DEBIL);
  const elegidas = (debiles.length ? debiles : aprendidas).slice(0, 4).map((x) => x.h);
  const ids = new Set(elegidas.map((h) => h.id));
  const errores = new Set(p.errores);
  const porHab = new Map<string, Ejercicio[]>();
  for (const s of SECCIONES)
    for (const u of s.unidades)
      for (const l of u.lecciones) {
        if (!p.lecciones[l.id]?.completada && !l.examen) continue;
        for (const e of l.ejercicios) {
          if (e.tipo === 'concepto') continue;
          const h = e.habilidades?.find((x) => ids.has(x));
          if (!h) continue;
          if (!porHab.has(h)) porHab.set(h, []);
          porHab.get(h)!.push(e);
        }
      }
  // Por habilidad: primero los fallados, luego el resto al azar.
  const colas = elegidas
    .map((h) => {
      const xs = mezclar(porHab.get(h.id) ?? [], rnd);
      return [...xs.filter((e) => errores.has(e.id)), ...xs.filter((e) => !errores.has(e.id))];
    })
    .filter((c) => c.length);
  const out: Ejercicio[] = [];
  const vistos = new Set<string>();
  while (out.length < n && colas.some((c) => c.length)) {
    for (const c of colas) {
      const e = c.shift();
      if (e && !vistos.has(e.id) && out.length < n) {
        vistos.add(e.id);
        out.push(e);
      }
    }
  }
  return { ejercicios: mezclar(out, rnd), habilidades: elegidas };
}

// ---------------------------------------------------------------- Mi libreta

export interface EntradaLibreta {
  id: string;
  titulo: string;
  texto: string;
  ejemplo?: string;
  leccion: string;
  unidad: string;
  unidadTitulo: string;
}

/** Cada tarjeta de concepto de las lecciones completadas es una entrada de la libreta. */
export function libreta(p: Progreso): EntradaLibreta[] {
  const r: EntradaLibreta[] = [];
  for (const s of SECCIONES)
    for (const u of s.unidades) {
      const examenOk = u.lecciones.some((l) => l.examen && p.lecciones[l.id]?.completada);
      for (const l of u.lecciones) {
        if (l.examen || !(p.lecciones[l.id]?.completada || examenOk)) continue;
        for (const e of l.ejercicios)
          if (e.tipo === 'concepto') r.push({ id: e.id, titulo: e.enunciado, texto: e.explicacion ?? '', ejemplo: e.codigo, leccion: l.titulo, unidad: u.id, unidadTitulo: u.titulo });
      }
    }
  return r;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function buscarEnLibreta(xs: EntradaLibreta[], q: string): EntradaLibreta[] {
  const t = sinAcentos(q.trim());
  if (!t) return xs;
  const palabras = t.split(/\s+/);
  return xs.filter((e) => {
    const s = sinAcentos(`${e.titulo} ${e.texto} ${e.ejemplo ?? ''} ${e.leccion}`);
    return palabras.every((w) => s.includes(w));
  });
}
