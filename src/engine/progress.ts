// Progreso, XP, racha, meta diaria y vidas. Se guarda en localStorage (si se puede).

export interface ProgresoLeccion {
  completada: boolean;
  estrellas: number; // 1..3 según precisión
  mejor: number; // % de aciertos
  veces: number;
}

export interface Ajustes {
  fontSize: number;
  sinVidas: boolean;
  movimientoReducido: boolean;
  meta: number; // 10 | 20 | 30 | 50
  altoContraste: boolean;
}

export interface Progreso {
  version: 1;
  xp: number;
  racha: number;
  mejorRacha: number;
  ultimoDia: string;
  xpPorDia: Record<string, number>;
  vidas: number;
  vidasTs: number; // última vez que se calcularon
  lecciones: Record<string, ProgresoLeccion>;
  cofres: Record<string, boolean>;
  errores: string[]; // ids de ejercicios para repasar
  logros: string[];
  ajustes: Ajustes;
  comandosLab: number;
  creado: number;
}

export const VIDAS_MAX = 5;
export const REGEN_MS = 30 * 60 * 1000;
const KEY = 'conchita-shell-progreso-v1';

export function hoy(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function nuevoProgreso(): Progreso {
  return {
    version: 1,
    xp: 0,
    racha: 0,
    mejorRacha: 0,
    ultimoDia: '',
    xpPorDia: {},
    vidas: VIDAS_MAX,
    vidasTs: Date.now(),
    lecciones: {},
    cofres: {},
    errores: [],
    logros: [],
    ajustes: { fontSize: 15, sinVidas: false, movimientoReducido: false, meta: 20, altoContraste: false },
    comandosLab: 0,
    creado: Date.now(),
  };
}

export function cargar(): Progreso {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return validarImportado(JSON.parse(raw));
  } catch {
    /* sin almacenamiento o dato dañado */
  }
  return nuevoProgreso();
}

export function guardar(p: Progreso) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* sin almacenamiento: el progreso vive solo en esta pestaña */
  }
}

/** Acepta un objeto importado y lo completa con valores por defecto. */
export function validarImportado(o: any): Progreso {
  const base = nuevoProgreso();
  if (!o || typeof o !== 'object' || o.version !== 1) throw new Error('El archivo no parece un progreso de Conchita Shell.');
  const p: Progreso = { ...base, ...o, ajustes: { ...base.ajustes, ...(o.ajustes ?? {}) } };
  if (typeof p.xp !== 'number' || typeof p.lecciones !== 'object') throw new Error('El progreso está incompleto.');
  if (!Array.isArray(p.errores)) p.errores = [];
  if (!Array.isArray(p.logros)) p.logros = [];
  return p;
}

export function exportar(p: Progreso): string {
  return JSON.stringify(p, null, 1);
}

/** Recalcula vidas regeneradas con el paso del tiempo. */
export function actualizarVidas(p: Progreso, ahora = Date.now()): Progreso {
  if (p.vidas >= VIDAS_MAX) return { ...p, vidasTs: ahora };
  const n = Math.floor((ahora - p.vidasTs) / REGEN_MS);
  if (n <= 0) return p;
  const vidas = Math.min(VIDAS_MAX, p.vidas + n);
  return { ...p, vidas, vidasTs: vidas >= VIDAS_MAX ? ahora : p.vidasTs + n * REGEN_MS };
}

export function msParaVida(p: Progreso, ahora = Date.now()): number {
  if (p.vidas >= VIDAS_MAX) return 0;
  return Math.max(0, REGEN_MS - (ahora - p.vidasTs));
}

export function perderVida(p: Progreso): Progreso {
  if (p.ajustes.sinVidas) return p;
  const q = actualizarVidas(p);
  return { ...q, vidas: Math.max(0, q.vidas - 1), vidasTs: q.vidas >= VIDAS_MAX ? Date.now() : q.vidasTs };
}

function diaAnterior(d: string): string {
  const [y, m, dd] = d.split('-').map(Number);
  return hoy(new Date(y, m - 1, dd - 1));
}

/** Suma XP y actualiza racha y XP del día. */
export function sumarXP(p: Progreso, xp: number, dia = hoy()): Progreso {
  let racha = p.racha;
  if (p.ultimoDia !== dia) racha = p.ultimoDia === diaAnterior(dia) ? p.racha + 1 : 1;
  const xpPorDia = { ...p.xpPorDia, [dia]: (p.xpPorDia[dia] ?? 0) + xp };
  return { ...p, xp: p.xp + xp, racha, mejorRacha: Math.max(p.mejorRacha, racha), ultimoDia: dia, xpPorDia };
}

/** Racha vigente (si ayer no se practicó, ya se rompió). */
export function rachaVigente(p: Progreso, dia = hoy()): number {
  if (p.ultimoDia === dia || p.ultimoDia === diaAnterior(dia)) return p.racha;
  return 0;
}

export function xpHoy(p: Progreso, dia = hoy()): number {
  return p.xpPorDia[dia] ?? 0;
}

export function registrarLeccion(p: Progreso, id: string, aciertos: number, total: number): Progreso {
  const pct = total ? Math.round((aciertos / total) * 100) : 100;
  const estrellas = pct >= 95 ? 3 : pct >= 80 ? 2 : 1;
  const prev = p.lecciones[id];
  const l: ProgresoLeccion = {
    completada: true,
    estrellas: Math.max(estrellas, prev?.estrellas ?? 0),
    mejor: Math.max(pct, prev?.mejor ?? 0),
    veces: (prev?.veces ?? 0) + 1,
  };
  return { ...p, lecciones: { ...p.lecciones, [id]: l } };
}

export function agregarError(p: Progreso, exId: string): Progreso {
  if (p.errores.includes(exId)) return p;
  return { ...p, errores: [...p.errores, exId].slice(-200) };
}

export function quitarError(p: Progreso, exId: string): Progreso {
  return { ...p, errores: p.errores.filter((e) => e !== exId) };
}

export const LOGROS: Record<string, { titulo: string; desc: string }> = {
  primer_comando: { titulo: 'Primer comando', desc: 'Escribiste tu primer comando en la terminal.' },
  primera_leccion: { titulo: 'Primer paso', desc: 'Terminaste tu primera lección.' },
  perfecta: { titulo: 'Sin un error', desc: 'Terminaste una lección con 100% de aciertos.' },
  racha_3: { titulo: 'Constancia', desc: 'Racha de 3 días.' },
  racha_7: { titulo: 'Una semana', desc: 'Racha de 7 días.' },
  unidad: { titulo: 'Unidad completa', desc: 'Aprobaste un examen de unidad.' },
  xp_500: { titulo: '500 XP', desc: 'Juntaste 500 puntos de experiencia.' },
  lab_50: { titulo: 'Exploradora', desc: '50 comandos en el Laboratorio.' },
  repaso: { titulo: 'Aprender del error', desc: 'Corregiste todos tus errores pendientes.' },
};

export function revisarLogros(p: Progreso): { p: Progreso; nuevos: string[] } {
  const tiene = new Set(p.logros);
  const nuevos: string[] = [];
  const dar = (k: string, cond: boolean) => {
    if (cond && !tiene.has(k)) nuevos.push(k);
  };
  const lecs = Object.values(p.lecciones);
  dar('primera_leccion', lecs.some((l) => l.completada));
  dar('perfecta', lecs.some((l) => l.mejor === 100));
  dar('racha_3', p.mejorRacha >= 3);
  dar('racha_7', p.mejorRacha >= 7);
  dar('xp_500', p.xp >= 500);
  dar('lab_50', p.comandosLab >= 50);
  dar('unidad', Object.keys(p.lecciones).some((k) => k.endsWith('-examen') && p.lecciones[k].completada));
  dar('primer_comando', p.comandosLab > 0 || lecs.length > 0);
  if (!nuevos.length) return { p, nuevos };
  return { p: { ...p, logros: [...p.logros, ...nuevos] }, nuevos };
}
