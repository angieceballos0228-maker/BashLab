// Reglas del camino: qué está desbloqueado y cuánta XP vale cada cosa.
import type { Ejercicio, Leccion, Unidad } from './types';
import type { Progreso } from './progress';
import { SECCIONES, todasLasUnidades } from '../content';

export type EstadoNodo = 'bloqueada' | 'disponible' | 'completada';

export function unidadCompletada(p: Progreso, u: Unidad): boolean {
  const ex = u.lecciones.find((l) => l.examen);
  if (ex && p.lecciones[ex.id]?.completada) return true;
  return u.lecciones.every((l) => p.lecciones[l.id]?.completada);
}

export function unidadDesbloqueada(p: Progreso, u: Unidad): boolean {
  const us = todasLasUnidades();
  const i = us.findIndex((x) => x.id === u.id);
  if (i <= 0) return true;
  return unidadCompletada(p, us[i - 1]);
}

export function estadoLeccion(p: Progreso, u: Unidad, l: Leccion): EstadoNodo {
  if (p.lecciones[l.id]?.completada) return 'completada';
  if (!unidadDesbloqueada(p, u)) return 'bloqueada';
  if (l.examen) return 'disponible'; // el examen sirve también para «saltar» la unidad
  const i = u.lecciones.indexOf(l);
  if (i === 0) return 'disponible';
  return p.lecciones[u.lecciones[i - 1].id]?.completada ? 'disponible' : 'bloqueada';
}

/** La siguiente lección pendiente (para el botón «Continuar»). */
export function siguienteLeccion(p: Progreso): { u: Unidad; l: Leccion } | null {
  for (const s of SECCIONES)
    for (const u of s.unidades)
      for (const l of u.lecciones) if (estadoLeccion(p, u, l) === 'disponible' && !l.examen) return { u, l };
  for (const u of todasLasUnidades()) for (const l of u.lecciones) if (estadoLeccion(p, u, l) === 'disponible') return { u, l };
  return null;
}

export function xpBase(e: Ejercicio): number {
  if (e.xp !== undefined) return e.xp;
  switch (e.tipo) {
    case 'concepto':
      return 0;
    case 'opcion_multiple':
    case 'verdadero_falso':
    case 'emparejar':
    case 'leer_script':
    case 'encontrar_error':
      return 2;
    case 'que_imprime':
    case 'completar':
    case 'ordenar_lineas':
      return 3;
    case 'traducir':
    case 'de_memoria':
      return 4;
    case 'tarea_terminal':
      return 5;
    case 'escribir_script':
      return 8;
  }
}

export const COFRE_XP = 10;
/** Los cofres aparecen después de la lección 2 y 4 de cada unidad. */
export function cofreTras(u: Unidad, i: number): string | null {
  return (i === 1 || i === 3) && i < u.lecciones.length - 1 ? `${u.id}-cofre-${i}` : null;
}
