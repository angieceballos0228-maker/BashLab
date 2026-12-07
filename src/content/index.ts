// Todo el contenido del curso.
import type { Ejercicio, Leccion, Seccion, Unidad } from '../engine/types';
import { U0 } from './a/u0';
import { U1 } from './a/u1';
import { U2 } from './a/u2';
import { U3 } from './a/u3';
import { U4 } from './a/u4';
import { U5 } from './a/u5';

export const SECCIONES: Seccion[] = [
  {
    id: 'A',
    titulo: 'Sección A · Primeros pasos en la terminal',
    descripcion: 'Moverte, crear, leer, buscar y conectar comandos.',
    unidades: [U0, U1, U2, U3, U4, U5],
  },
];

/** Secciones que vienen en fases posteriores (se muestran bloqueadas en el mapa). */
export const PROXIMAS: { id: string; titulo: string; descripcion: string }[] = [
  { id: 'B', titulo: 'Sección B · Tus primeros scripts', descripcion: 'Variables, comillas, condiciones, ciclos y funciones.' },
  { id: 'C', titulo: 'Sección C · Texto como profesional', descripcion: 'Expresiones regulares, sed, awk y reportes.' },
  { id: 'D', titulo: 'Sección D · Redes y servidores', descripcion: 'ping, ssh, sucursales y la librería ceda_script.sh.' },
  { id: 'E', titulo: 'Sección E · Scripts de soporte', descripcion: 'Proyectos reales de supervisión, paso a paso.' },
];

export function todasLasUnidades(): Unidad[] {
  return SECCIONES.flatMap((s) => s.unidades);
}

export function todasLasLecciones(): Leccion[] {
  return todasLasUnidades().flatMap((u) => u.lecciones);
}

const indice = new Map<string, { ej: Ejercicio; leccion: Leccion; unidad: Unidad }>();
for (const u of todasLasUnidades()) for (const l of u.lecciones) for (const e of l.ejercicios) indice.set(e.id, { ej: e, leccion: l, unidad: u });

export function buscarEjercicio(id: string) {
  return indice.get(id);
}

export function totalEjercicios(): number {
  return indice.size;
}
