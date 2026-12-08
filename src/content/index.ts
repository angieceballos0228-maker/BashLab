// Todo el contenido del curso.
import type { Ejercicio, Leccion, Seccion, Unidad } from '../engine/types';
import { featuresOf } from '../engine/features';
import { U0 } from './a/u0';
import { U1 } from './a/u1';
import { U2 } from './a/u2';
import { U3 } from './a/u3';
import { U4 } from './a/u4';
import { U5 } from './a/u5';
import { U6 } from './b/u6';
import { U7 } from './b/u7';
import { U8 } from './b/u8';
import { U9 } from './b/u9';
import { U10 } from './b/u10';
import { U11 } from './c/u11';
import { U12 } from './c/u12';
import { U13 } from './c/u13';
import { U14 } from './c/u14';
import { U15 } from './c/u15';
import { U16 } from './c/u16';

export const SECCIONES: Seccion[] = [
  {
    id: 'A',
    titulo: 'Sección A · Primeros pasos en la terminal',
    descripcion: 'Moverte, crear, leer, buscar y conectar comandos.',
    unidades: [U0, U1, U2, U3, U4, U5],
  },
  {
    id: 'B',
    titulo: 'Sección B · Tus primeros scripts',
    descripcion: 'Guardar comandos en archivos, variables, comillas, cuentas y argumentos.',
    unidades: [U6, U7, U8, U9, U10],
  },
  {
    id: 'C',
    titulo: 'Sección C · Decisiones y repeticiones',
    descripcion: 'Códigos de salida, if, case, for, while y leer archivos línea por línea.',
    unidades: [U11, U12, U13, U14, U15, U16],
  },
];

/** Secciones que vienen en fases posteriores (se muestran bloqueadas en el mapa). */
export const PROXIMAS: { id: string; titulo: string; descripcion: string }[] = [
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

export interface Habilidad {
  id: string;
  nombre: string;
  unidad: string;
  seccion: string;
  /** Lección donde se aprende (la fuerza solo cuenta cuando ya se completó). */
  leccion: string;
}

const DIFICULTAD: Record<Ejercicio['tipo'], 1 | 2 | 3 | 4 | 5> = {
  concepto: 1,
  opcion_multiple: 1,
  verdadero_falso: 1,
  emparejar: 2,
  que_imprime: 2,
  completar: 2,
  ordenar_lineas: 2,
  leer_script: 3,
  encontrar_error: 3,
  traducir: 3,
  tarea_terminal: 3,
  de_memoria: 4,
  escribir_script: 5,
};

function codigoDe(e: Ejercicio): string {
  return e.solucionReferencia ?? e.lineas?.join('\n') ?? (e.tipo === 'encontrar_error' ? '' : e.codigo ?? '');
}

const COMUNES = new Set(['sq', 'dq', 'var', 'lista', 'escape', 'redir', 'comment', 'shebang', 'cmd:echo', 'assign', 'error:sintaxis']);

function rasgos(src: string): Set<string> {
  if (!src) return new Set();
  try {
    return new Set([...featuresOf(src)].filter((k) => !COMUNES.has(k)));
  } catch {
    return new Set();
  }
}

/** Catálogo de habilidades, en orden del curso. */
export const HABILIDADES = new Map<string, Habilidad>();

// Completa `habilidades` y `dificultad` de cada ejercicio.
for (const s of SECCIONES)
  for (const u of s.unidades) {
    const normales = u.lecciones.filter((l) => !l.examen);
    const rasgosDe = new Map<string, Set<string>>();
    for (const l of normales) {
      const h = l.habilidad ?? l.id;
      if (!HABILIDADES.has(h)) HABILIDADES.set(h, { id: h, nombre: l.titulo, unidad: u.id, seccion: s.id, leccion: l.id });
      const r = new Set<string>();
      for (const e of l.ejercicios) for (const k of rasgos(codigoDe(e))) r.add(k);
      rasgosDe.set(l.id, r);
    }
    for (const l of u.lecciones)
      for (const e of l.ejercicios) {
        e.dificultad ??= l.examen ? (Math.min(5, DIFICULTAD[e.tipo] + 1) as 1 | 2 | 3 | 4 | 5) : DIFICULTAD[e.tipo];
        if (e.habilidades?.length) continue;
        if (!l.examen) {
          e.habilidades = [l.habilidad ?? l.id];
          continue;
        }
        // En el examen: la lección de la unidad con más rasgos en común.
        const mios = rasgos(codigoDe(e));
        let mejor: Leccion | undefined;
        let pts = 0;
        for (const x of normales) {
          const r = rasgosDe.get(x.id)!;
          let n = 0;
          for (const k of mios) if (r.has(k)) n++;
          if (n >= pts && n > 0) (mejor = x), (pts = n);
        }
        mejor ??= normales[normales.length - 1];
        e.habilidades = [mejor ? mejor.habilidad ?? mejor.id : u.id];
      }
  }

const indice = new Map<string, { ej: Ejercicio; leccion: Leccion; unidad: Unidad }>();
for (const u of todasLasUnidades()) for (const l of u.lecciones) for (const e of l.ejercicios) indice.set(e.id, { ej: e, leccion: l, unidad: u });

export function buscarEjercicio(id: string) {
  return indice.get(id);
}

export function totalEjercicios(): number {
  return indice.size;
}
