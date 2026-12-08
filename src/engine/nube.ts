// Guardado en la cuenta de claude.ai (capacidad `db` del artifact).
// Si la app se abre como archivo suelto, `window.claude` no existe y todo queda en localStorage.

export type EstadoNube = 'buscando' | 'local' | 'conectando' | 'nube' | 'error';

interface Ref {
  get(): Promise<{ exists: boolean; data(): any; metadata?: { fromCache?: boolean } }>;
  set(d: unknown): Promise<unknown>;
}

export interface Nube {
  leer(clave: string): Promise<{ json: string; actualizado: number } | null>;
  escribir(clave: string, json: string, actualizado: number): void;
}

function conTiempo<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error('tiempo agotado')), ms);
    p.then(
      (v) => (clearTimeout(t), ok(v)),
      (e) => (clearTimeout(t), mal(e)),
    );
  });
}

/** Conecta con el almacenamiento privado de la persona. Devuelve null si no hay nube. */
export async function conectarNube(): Promise<Nube | null> {
  const c = (globalThis as any).claude;
  if (!c || typeof c.use !== 'function') return null;
  const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
  if (!db || !user) return null;
  const id = await conTiempo<string>(user.id(), 15000);
  if (!id) return null;
  const col = db.collection('data/users/' + id);
  const refs = new Map<string, Ref>();
  const ref = (k: string): Ref => {
    if (!refs.has(k)) refs.set(k, col.doc(k));
    return refs.get(k)!;
  };
  // Una escritura a la vez por documento; si llegan varias, solo se manda la última.
  const pendiente = new Map<string, { json: string; actualizado: number }>();
  const ocupado = new Set<string>();
  const vaciar = async (k: string) => {
    if (ocupado.has(k)) return;
    ocupado.add(k);
    try {
      while (pendiente.has(k)) {
        const d = pendiente.get(k)!;
        pendiente.delete(k);
        try {
          await ref(k).set(d);
        } catch {
          /* se reintenta con el siguiente cambio */
        }
      }
    } finally {
      ocupado.delete(k);
    }
  };
  return {
    async leer(k) {
      const s = await conTiempo(ref(k).get(), 10000);
      if (!s.exists) {
        if (s.metadata?.fromCache) throw new Error('sin respuesta del servidor');
        return null;
      }
      const d = s.data();
      return typeof d?.json === 'string' ? { json: d.json, actualizado: Number(d.actualizado) || 0 } : null;
    },
    escribir(k, json, actualizado) {
      pendiente.set(k, { json, actualizado });
      void vaciar(k);
    },
  };
}

let promesa: Promise<Nube | null> | null = null;

/** La conexión (una sola por página). */
export function nube(): Promise<Nube | null> {
  return (promesa ??= conectarNube().catch(() => null));
}

// ---------------------------------------------------------------- Laboratorio

const LAB_KEY = 'conchita-shell-lab-v1';
const LAB_TS = 'conchita-shell-lab-ts';
let labListo = false;

function leerTs(): number {
  try {
    return Number(localStorage.getItem(LAB_TS)) || 0;
  } catch {
    return 0;
  }
}

/** Copia de la nube del Laboratorio: si es más nueva, reemplaza la local (antes de abrirlo). */
let labRemoto: string | null = null;
export function marcarLabSincronizado(r: { json: string; actualizado: number } | null) {
  if (r && r.actualizado > leerTs()) {
    labRemoto = r.json;
    try {
      localStorage.setItem(LAB_KEY, r.json);
      localStorage.setItem(LAB_TS, String(r.actualizado));
    } catch {
      /* sin almacenamiento: se usa labRemoto */
    }
  }
  labListo = true;
}

/** El mundo guardado del Laboratorio (JSON), de la nube o de este navegador. */
export function labGuardado(): string | null {
  try {
    return localStorage.getItem(LAB_KEY) ?? labRemoto;
  } catch {
    return labRemoto;
  }
}

export function guardarLab(json: string | null) {
  const ts = Date.now();
  try {
    if (json === null) localStorage.removeItem(LAB_KEY);
    else localStorage.setItem(LAB_KEY, json);
    localStorage.setItem(LAB_TS, String(ts));
  } catch {
    /* sin almacenamiento */
  }
  labRemoto = json;
  if (labListo) void nube().then((n) => n?.escribir('lab', json ?? '', ts));
}

/** Nombre de pila de la cuenta (solo para sugerirlo; la persona decide cómo la llamamos). */
export async function nombreDeCuenta(): Promise<string> {
  try {
    const c = (globalThis as any).claude;
    if (!c || typeof c.use !== 'function') return '';
    const user = await c.use('user');
    const yo = user ? await conTiempo<any>(user.me(), 8000) : null;
    return String(yo?.name || '').trim().split(/\s+/)[0] ?? '';
  } catch {
    return '';
  }
}
