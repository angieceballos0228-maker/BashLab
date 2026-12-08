// Progreso, XP, racha, meta diaria y vidas. Se guarda en localStorage (si se puede).

export interface ProgresoLeccion {
  completada: boolean;
  estrellas: number; // 1..3 según precisión
  mejor: number; // % de aciertos
  veces: number;
}

/** Memoria de una habilidad (para la fuerza que baja con el tiempo). */
export interface EstadoHabilidad {
  ok: number;
  total: number;
  /** Aciertos seguidos (0..6): cuanto más alto, más tarda en debilitarse. */
  nivel: number;
  /** Última vez que se practicó (ms). */
  ultimo: number;
}

export interface Ajustes {
  fontSize: number;
  sinVidas: boolean;
  movimientoReducido: boolean;
  meta: number; // 10 | 20 | 30 | 50
  altoContraste: boolean;
  /** Cómo quiere que la llamen (lo escribe la persona). */
  nombre: string;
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
  habilidades: Record<string, EstadoHabilidad>;
  /** Ejercicios calificados en total. */
  hechos: { ok: number; total: number };
  /** Segundos de estudio por día. */
  tiempoPorDia: Record<string, number>;
  /** Última vez que cambió (para fusionar con la copia de la nube). */
  actualizado: number;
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
    ajustes: { fontSize: 15, sinVidas: false, movimientoReducido: false, meta: 20, altoContraste: false, nombre: '' },
    comandosLab: 0,
    creado: Date.now(),
    habilidades: {},
    hechos: { ok: 0, total: 0 },
    tiempoPorDia: {},
    actualizado: 0,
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
  if (!o || typeof o !== 'object' || o.version !== 1) throw new Error('El archivo no parece un progreso de BashLab.');
  const p: Progreso = { ...base, ...o, ajustes: { ...base.ajustes, ...(o.ajustes ?? {}) } };
  if (typeof p.xp !== 'number' || typeof p.lecciones !== 'object') throw new Error('El progreso está incompleto.');
  if (!Array.isArray(p.errores)) p.errores = [];
  if (!Array.isArray(p.logros)) p.logros = [];
  if (!p.habilidades || typeof p.habilidades !== 'object') p.habilidades = {};
  if (!p.hechos || typeof p.hechos.total !== 'number') p.hechos = { ok: 0, total: 0 };
  if (!p.tiempoPorDia || typeof p.tiempoPorDia !== 'object') p.tiempoPorDia = {};
  if (typeof p.actualizado !== 'number') p.actualizado = 0;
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
  primer_script: { titulo: 'Primer script', desc: 'Escribiste un script que pasó todas las pruebas.' },
  practica: { titulo: 'A fortalecer', desc: 'Terminaste una sesión de «Practicar».' },
  cien: { titulo: '100 ejercicios', desc: 'Hiciste 100 ejercicios.' },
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
  dar('cien', (p.hechos?.total ?? 0) >= 100);
  if (!nuevos.length) return { p, nuevos };
  return { p: { ...p, logros: [...p.logros, ...nuevos] }, nuevos };
}


// ---------------------------------------------------------------- habilidades

const DIA_MS = 24 * 60 * 60 * 1000;

/** Días que tarda una habilidad en perder la mitad de su fuerza. */
export function semivida(nivel: number): number {
  return 2 ** Math.min(6, Math.max(0, nivel)); // 1, 2, 4 … 64 días
}

/** Fuerza de 0 a 1: baja con el tiempo y con los errores. */
export function fuerza(h: EstadoHabilidad | undefined, ahora = Date.now()): number {
  if (!h || !h.total) return 0;
  const dias = Math.max(0, (ahora - h.ultimo) / DIA_MS);
  const retencion = 0.5 ** (dias / semivida(h.nivel));
  const precision = (h.ok + 1) / (h.total + 2);
  return Math.max(0, Math.min(1, retencion * (0.4 + 0.6 * precision) + (h.nivel >= 3 ? 0.05 : 0)));
}

/** Fuerza en 0..4 barras (como en la interfaz). */
export function barras(f: number): number {
  return f <= 0 ? 0 : f < 0.35 ? 1 : f < 0.6 ? 2 : f < 0.85 ? 3 : 4;
}

export const UMBRAL_DEBIL = 0.6;

/** Registra el resultado de varios ejercicios en sus habilidades y en el total. */
export function registrarResultados(p: Progreso, res: { habilidades: string[]; ok: boolean }[], ahora = Date.now()): Progreso {
  const habilidades = { ...p.habilidades };
  let ok = 0;
  for (const r of res) {
    if (r.ok) ok++;
    for (const id of r.habilidades) {
      const h = habilidades[id] ?? { ok: 0, total: 0, nivel: 0, ultimo: ahora };
      habilidades[id] = {
        ok: h.ok + (r.ok ? 1 : 0),
        total: h.total + 1,
        nivel: r.ok ? Math.min(6, h.nivel + (ahora - h.ultimo > DIA_MS / 2 || h.total === 0 ? 1 : 0.34)) : Math.max(0, h.nivel - 2),
        ultimo: ahora,
      };
    }
  }
  return { ...p, habilidades, hechos: { ok: p.hechos.ok + ok, total: p.hechos.total + res.length } };
}

export function sumarTiempo(p: Progreso, segundos: number, dia = hoy()): Progreso {
  return { ...p, tiempoPorDia: { ...p.tiempoPorDia, [dia]: (p.tiempoPorDia[dia] ?? 0) + Math.max(0, Math.round(segundos)) } };
}

/** Recuperar una vida (por terminar una práctica). */
export function ganarVida(p: Progreso): Progreso {
  const q = actualizarVidas(p);
  if (q.vidas >= VIDAS_MAX) return q;
  const vidas = q.vidas + 1;
  return { ...q, vidas, vidasTs: vidas >= VIDAS_MAX ? Date.now() : q.vidasTs };
}

// ---------------------------------------------------------------- fusionar copias

function maxPorClave(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const r = { ...a };
  for (const [k, v] of Object.entries(b)) r[k] = Math.max(r[k] ?? 0, v);
  return r;
}

/**
 * Junta dos copias del progreso (este navegador y la nube) sin perder avances:
 * lecciones, cofres y logros se suman; XP y rachas toman el máximo;
 * lo demás (vidas, ajustes, errores) viene de la copia más reciente.
 */
/** Un progreso recién creado, sin nada hecho todavía. */
export function virgen(p: Progreso): boolean {
  return p.xp === 0 && Object.keys(p.lecciones).length === 0 && !p.ajustes.nombre && p.comandosLab === 0;
}

export function fusionar(a: Progreso, b: Progreso): Progreso {
  if (virgen(a)) return b;
  if (virgen(b)) return a;
  const [nuevo, viejo] = (a.actualizado ?? 0) >= (b.actualizado ?? 0) ? [a, b] : [b, a];
  const lecciones: Record<string, ProgresoLeccion> = { ...viejo.lecciones };
  for (const [k, l] of Object.entries(nuevo.lecciones)) {
    const o = lecciones[k];
    lecciones[k] = o
      ? { completada: o.completada || l.completada, estrellas: Math.max(o.estrellas, l.estrellas), mejor: Math.max(o.mejor, l.mejor), veces: Math.max(o.veces, l.veces) }
      : l;
  }
  const habilidades = { ...viejo.habilidades };
  for (const [k, h] of Object.entries(nuevo.habilidades)) if (!habilidades[k] || habilidades[k].ultimo <= h.ultimo) habilidades[k] = h;
  const ultimoDia = nuevo.ultimoDia >= viejo.ultimoDia ? nuevo.ultimoDia : viejo.ultimoDia;
  const racha = nuevo.ultimoDia === viejo.ultimoDia ? Math.max(nuevo.racha, viejo.racha) : nuevo.ultimoDia > viejo.ultimoDia ? nuevo.racha : viejo.racha;
  return {
    ...nuevo,
    xp: Math.max(a.xp, b.xp),
    racha,
    ultimoDia,
    mejorRacha: Math.max(a.mejorRacha, b.mejorRacha),
    xpPorDia: maxPorClave(a.xpPorDia, b.xpPorDia),
    tiempoPorDia: maxPorClave(a.tiempoPorDia ?? {}, b.tiempoPorDia ?? {}),
    lecciones,
    cofres: { ...viejo.cofres, ...nuevo.cofres },
    logros: [...new Set([...viejo.logros, ...nuevo.logros])],
    habilidades,
    hechos: a.hechos.total >= b.hechos.total ? a.hechos : b.hechos,
    comandosLab: Math.max(a.comandosLab, b.comandosLab),
    creado: Math.min(a.creado, b.creado),
    actualizado: Math.max(a.actualizado ?? 0, b.actualizado ?? 0),
  };
}
