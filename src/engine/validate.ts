// Validadores: deciden si una respuesta es correcta, ejecutando de verdad en el intérprete.
import type { Check, Ejercicio } from './types';
import { featuresOf, featureName } from './features';
import { runScript, type RunResult } from '../shell/session';
import { createDeltasim } from '../world/deltasim';
import type { Machine } from '../shell/interpreter';
import { modeString } from '../vfs/vfs';

export interface Veredicto {
  ok: boolean;
  /** Explicación corta para la persona (en español). */
  motivo?: string;
  /** Salida obtenida (para mostrarla). */
  salida?: string;
  esperado?: string;
}

const HOME = '/home/angie';

/** Mundo nuevo con el setup del ejercicio aplicado. */
export async function mundoPara(setup?: string): Promise<Machine> {
  const m = createDeltasim();
  if (setup) await runScript(setup + '\n', { machine: m, cwd: HOME, name: 'setup' });
  return m;
}

export async function correr(m: Machine, src: string, o: { cwd?: string; stdin?: string; args?: string[]; name?: string } = {}): Promise<RunResult> {
  return runScript(src.endsWith('\n') ? src : src + '\n', { machine: m, cwd: o.cwd ?? HOME, stdin: o.stdin ?? '', args: o.args, name: o.name ?? 'bash', interactive: !o.name, speed: 1000 });
}

export function normaliza(s: string): string {
  return s
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

/** Salida esperada de un "¿qué imprime?" (se obtiene corriendo el código). */
export async function salidaDe(codigo: string, setup?: string, stdin?: string): Promise<string> {
  const m = await mundoPara(setup);
  const r = await correr(m, codigo, { stdin });
  return r.stdout + r.stderr;
}

export function checarFeatures(ex: Ejercicio, codigo: string): Veredicto | null {
  const f = featuresOf(codigo);
  if (f.has('error:sintaxis')) return { ok: false, motivo: 'Tu código tiene un error de sintaxis.' };
  for (const d of ex.debeUsar ?? []) {
    const alts = d.split('|');
    if (!alts.some((a) => f.has(a))) return { ok: false, motivo: `Funciona la idea, pero este ejercicio pide usar ${alts.map(featureName).join(' o ')}.` };
  }
  for (const d of ex.noDebeUsar ?? []) {
    if (f.has(d)) return { ok: false, motivo: `En este ejercicio no se vale usar ${featureName(d)}.` };
  }
  return null;
}

/** Aplica comprobaciones sobre el mundo y lo último que se ejecutó. */
export async function aplicarChecks(checks: Check[], m: Machine, ctx: { salida: string; status: number; codigo: string; cwd: string; setup?: string; inicio?: string }): Promise<Veredicto> {
  const f = featuresOf(ctx.codigo);
  for (const c of checks) {
    switch (c.t) {
      case 'archivo': {
        const ruta = c.ruta.startsWith('/') ? c.ruta : `${HOME}/${c.ruta}`;
        const n = m.vfs.tryLookup(ruta);
        const corto = c.ruta;
        if (c.existe === false) {
          if (n) return { ok: false, motivo: `${corto} todavía existe.` };
          continue;
        }
        if (!n) return { ok: false, motivo: `No encuentro ${corto}.` };
        if (c.dir && n.type !== 'dir') return { ok: false, motivo: `${corto} debería ser una carpeta.` };
        if (c.dir === false && n.type !== 'file') return { ok: false, motivo: `${corto} debería ser un archivo.` };
        if (c.contenido !== undefined && normaliza(n.content ?? '') !== normaliza(c.contenido))
          return { ok: false, motivo: `${corto} no tiene el contenido esperado.`, salida: n.content ?? '', esperado: c.contenido };
        if (c.contiene !== undefined && !(n.content ?? '').includes(c.contiene)) return { ok: false, motivo: `${corto} debería contener «${c.contiene}».` };
        if (c.ejecutable !== undefined && (modeString(n)[3] === 'x') !== c.ejecutable)
          return { ok: false, motivo: c.ejecutable ? `${corto} todavía no tiene permiso de ejecución (chmod +x).` : `${corto} no debería ser ejecutable.` };
        if (c.modo !== undefined && modeString(n).slice(1) !== c.modo) return { ok: false, motivo: `Los permisos de ${corto} deberían ser ${c.modo}.` };
        break;
      }
      case 'salida': {
        const s = normaliza(ctx.salida);
        if (c.igual !== undefined && s !== normaliza(c.igual)) return { ok: false, motivo: 'La salida no es la esperada.', salida: ctx.salida, esperado: c.igual };
        if (c.contiene !== undefined && !s.includes(c.contiene)) return { ok: false, motivo: `La salida debería incluir «${c.contiene}».`, salida: ctx.salida };
        if (c.regex !== undefined && !new RegExp(c.regex, 'm').test(s)) return { ok: false, motivo: 'La salida no tiene la forma esperada.', salida: ctx.salida };
        break;
      }
      case 'salida_de': {
        const m2 = await mundoPara(ctx.setup);
        const r = await correr(m2, c.comando, { cwd: ctx.inicio ?? HOME });
        if (normaliza(ctx.salida) !== normaliza(r.stdout + r.stderr))
          return { ok: false, motivo: 'La salida no coincide con lo que se pedía.', salida: ctx.salida, esperado: r.stdout + r.stderr };
        break;
      }
      case 'cwd': {
        const ruta = c.ruta.startsWith('/') ? c.ruta : `${HOME}/${c.ruta}`.replace(/\/$/, '');
        if (ctx.cwd !== ruta) return { ok: false, motivo: `Deberías terminar en ${c.ruta} (ahora estás en ${ctx.cwd}).` };
        break;
      }
      case 'usa':
        if (!c.feature.split('|').some((x) => f.has(x))) return { ok: false, motivo: `Se pedía usar ${featureName(c.feature.split('|')[0])}.` };
        break;
      case 'no_usa':
        if (f.has(c.feature)) return { ok: false, motivo: `Aquí no se vale ${featureName(c.feature)}.` };
        break;
      case 'status':
        if (ctx.status !== c.codigo) return { ok: false, motivo: `El código de salida debería ser ${c.codigo} y fue ${ctx.status}.` };
        break;
    }
  }
  return { ok: true };
}

/** traducir / de_memoria: ejecuta la respuesta y la compara con la solución de referencia. */
export async function validarComando(ex: Ejercicio, respuesta: string): Promise<Veredicto> {
  const r0 = respuesta.trim();
  if (!r0) return { ok: false, motivo: 'Escribe un comando.' };
  const feat = checarFeatures(ex, r0);
  if (feat) return feat;
  const m1 = await mundoPara(ex.setup);
  const r1 = await correr(m1, r0, { cwd: ex.cwdInicial });
  const salida1 = r1.stdout + r1.stderr;
  if (ex.checks?.length) {
    const v = await aplicarChecks(ex.checks, m1, { salida: salida1, status: r1.status, codigo: r0, cwd: r1.sh.cwd, setup: ex.setup, inicio: ex.cwdInicial });
    if (!v.ok) return { ...v, salida: v.salida ?? salida1 };
  }
  if (ex.solucionReferencia) {
    const m2 = await mundoPara(ex.setup);
    const r2 = await correr(m2, ex.solucionReferencia, { cwd: ex.cwdInicial });
    const salida2 = r2.stdout + r2.stderr;
    if (normaliza(salida1) !== normaliza(salida2)) {
      return { ok: false, motivo: r1.stderr ? 'Tu comando dio un error.' : 'Tu comando corre, pero su salida es distinta a la esperada.', salida: salida1, esperado: salida2 };
    }
    if (!ex.checks?.length && r1.status !== r2.status) return { ok: false, motivo: 'La salida coincide, pero el código de salida no.', salida: salida1 };
  }
  return { ok: true, salida: salida1 };
}

/** escribir_script: corre el script con los casos de prueba (ocultos) y compara contra la referencia. */
export async function validarScript(ex: Ejercicio, codigo: string): Promise<Veredicto> {
  if (!codigo.trim()) return { ok: false, motivo: 'El script está vacío.' };
  const feat = checarFeatures(ex, codigo);
  if (feat) return feat;
  const casos = ex.casos?.length ? ex.casos : [{}];
  const nombre = ex.archivoScript ?? 'script.sh';
  for (const [i, caso] of casos.entries()) {
    const setup = [ex.setup, caso.setup].filter(Boolean).join('\n');
    const m1 = await mundoPara(setup);
    const r1 = await correr(m1, codigo, { args: caso.args, stdin: caso.stdin, name: nombre });
    let esperado = caso.salida;
    let stEsp: number | undefined;
    if (esperado === undefined && ex.solucionReferencia) {
      const m2 = await mundoPara(setup);
      const r2 = await correr(m2, ex.solucionReferencia, { args: caso.args, stdin: caso.stdin, name: nombre });
      esperado = r2.stdout + r2.stderr;
      stEsp = r2.status;
    }
    const salida = r1.stdout + r1.stderr;
    const desc = casos.length > 1 ? ` (prueba ${i + 1} de ${casos.length}${caso.args?.length ? `: argumentos ${caso.args.join(' ')}` : ''})` : '';
    if (esperado !== undefined && normaliza(salida) !== normaliza(esperado)) {
      return { ok: false, motivo: `La salida no es la esperada${desc}.`, salida, esperado };
    }
    if (stEsp !== undefined && r1.status !== stEsp) return { ok: false, motivo: `El código de salida debería ser ${stEsp} y fue ${r1.status}${desc}.`, salida };
    if (ex.checks?.length) {
      const v = await aplicarChecks(ex.checks, m1, { salida, status: r1.status, codigo, cwd: r1.sh.cwd, setup });
      if (!v.ok) return v;
    }
  }
  return { ok: true };
}

/** completar: cada hueco contra sus respuestas válidas; si no, se prueba ejecutando. */
export async function validarCompletar(ex: Ejercicio, valores: string[]): Promise<Veredicto> {
  const huecos = ex.huecos ?? [];
  const exacto = huecos.every((acc, i) => acc.some((a) => a.trim() === (valores[i] ?? '').trim()));
  if (exacto) return { ok: true };
  if (ex.solucionReferencia && ex.plantilla && valores.every((v) => v.trim())) {
    let i = 0;
    const lleno = ex.plantilla.replace(/___/g, () => valores[i++] ?? '');
    const v = await validarComando({ ...ex, debeUsar: ex.debeUsar, checks: ex.checks }, lleno);
    if (v.ok) return v;
  }
  return { ok: false, motivo: 'Algún hueco no es correcto.' };
}

export function compararSalida(respuesta: string, esperado: string): boolean {
  return normaliza(respuesta) === normaliza(esperado);
}
