// Pequeño "lenguaje" para escribir lecciones de forma compacta.
import type { Check, Ejercicio, Leccion, CasoPrueba } from '../engine/types';

type Extra = Partial<Ejercicio>;
type Sin = Omit<Ejercicio, 'id'> & { id?: string };

/** Tarjeta de explicación (no se califica). */
export const concepto = (enunciado: string, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'concepto', enunciado, explicacion, ...x });

/** Opción múltiple. La primera opción de `opciones` NO es necesariamente la correcta: se indica con `correcta`. */
export const om = (enunciado: string, opciones: string[], correcta: number, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'opcion_multiple', enunciado, opciones, correcta, explicacion, ...x });

export const vf = (enunciado: string, verdadero: boolean, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'verdadero_falso', enunciado, opciones: ['Verdadero', 'Falso'], correcta: verdadero ? 0 : 1, explicacion, ...x });

/** ¿Qué imprime? La respuesta se calcula ejecutando el código en el intérprete. */
export const qi = (codigo: string, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'que_imprime', enunciado: x.enunciado ?? '¿Qué imprime este comando?', codigo, explicacion, ...x });

/** Completar: la plantilla usa ___ para cada hueco. */
export const comp = (enunciado: string, plantilla: string, huecos: (string | string[])[], banco: string[] | undefined, explicacion: string, x: Extra = {}): Sin => ({
  tipo: 'completar',
  enunciado,
  plantilla,
  huecos: huecos.map((h) => (Array.isArray(h) ? h : [h])),
  banco,
  explicacion,
  ...x,
});

export const ord = (enunciado: string, lineas: string[], explicacion: string, x: Extra = {}): Sin => ({ tipo: 'ordenar_lineas', enunciado, lineas, explicacion, ...x });

export const err = (enunciado: string, codigo: string, lineaError: number, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'encontrar_error', enunciado, codigo, lineaError, explicacion, ...x });

/** Traducir: de español a comando. Se valida ejecutando y comparando con la referencia. */
export const trad = (enunciado: string, solucionReferencia: string, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'traducir', enunciado, solucionReferencia, explicacion, ...x });

export const mem = (enunciado: string, solucionReferencia: string, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'de_memoria', enunciado, solucionReferencia, explicacion, ...x });

export const emp = (enunciado: string, pares: [string, string][], explicacion: string, x: Extra = {}): Sin => ({ tipo: 'emparejar', enunciado, pares, explicacion, ...x });

export const tarea = (enunciado: string, checks: Check[], solucionReferencia: string, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'tarea_terminal', enunciado, checks, solucionReferencia, explicacion, ...x });

export const script = (enunciado: string, solucionReferencia: string, explicacion: string, x: Extra & { casos?: CasoPrueba[] } = {}): Sin => ({ tipo: 'escribir_script', enunciado, solucionReferencia, explicacion, ...x });

export const leer = (codigo: string, enunciado: string, opciones: string[], correcta: number, explicacion: string, x: Extra = {}): Sin => ({ tipo: 'leer_script', codigo, enunciado, opciones, correcta, explicacion, ...x });

export function leccion(id: string, titulo: string, introduce: string[], ejercicios: Sin[], examen = false): Leccion {
  return { id, titulo, introduce, examen, ejercicios: ejercicios.map((e, i) => ({ ...e, id: e.id ?? `${id}-${String(i + 1).padStart(2, '0')}` }) as Ejercicio) };
}

// Atajos para checks
export const archivo = (ruta: string, extra: Omit<Extract<Check, { t: 'archivo' }>, 't' | 'ruta'> = {}): Check => ({ t: 'archivo', ruta, ...extra });
export const noExiste = (ruta: string): Check => ({ t: 'archivo', ruta, existe: false });
export const carpeta = (ruta: string): Check => ({ t: 'archivo', ruta, dir: true });
export const cwd = (ruta: string): Check => ({ t: 'cwd', ruta });
export const salida = (x: Omit<Extract<Check, { t: 'salida' }>, 't'>): Check => ({ t: 'salida', ...x });
export const salidaDe = (comando: string): Check => ({ t: 'salida_de', comando });
export const usa = (feature: string): Check => ({ t: 'usa', feature });
