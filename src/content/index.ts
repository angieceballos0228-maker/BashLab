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
  { id: 'B', titulo: 'Sección B · Tus primeros scripts', descripcion: 'Tu primer script, variables, comillas, cuentas, read y argumentos.' },
  { id: 'C', titulo: 'Sección C · Decisiones y repeticiones', descripcion: 'Códigos de salida, if, case, for, while y leer archivos línea por línea.' },
  { id: 'D', titulo: 'Sección D · Organizar tu código', descripcion: 'Funciones, arreglos, asociativos, expansiones, source y librerías.' },
  { id: 'E', titulo: 'Sección E · Procesar texto como experta', descripcion: 'Expresiones regulares, cut/sort/uniq, awk, sed y tablas con printf.' },
  { id: 'F', titulo: 'Sección F · Hablar con otros servidores', descripcion: 'Here-docs, local vs remoto, ssh/rsh y dbaccess (todo simulado).' },
  { id: 'G', titulo: 'Sección G · Programas robustos', descripcion: 'Señales y trap, read avanzado, monitoreo en vivo y depuración.' },
  { id: 'H', titulo: 'Sección H · Jefe final: los scripts reales', descripcion: 'La librería ceda_script.sh, cinco scripts reales, proyecto final, examen y certificado.' },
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
