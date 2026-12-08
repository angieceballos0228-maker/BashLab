import { describe, it, expect } from 'vitest';
import { SECCIONES, todasLasLecciones } from '../src/content';
import { featuresOf } from '../src/engine/features';
import { validarComando, validarCompletar, validarScript, mundoPara, correr, aplicarChecks, salidaDe, normaliza } from '../src/engine/validate';
import type { Ejercicio } from '../src/engine/types';

const SINTAXIS = new Set([
  'pipe', 'var', 'assign', 'if', 'for', 'cfor', 'while', 'until', 'case', 'func', 'cmdsubst', 'backtick', 'arith', 'glob', 'brace', 'tilde',
  'sq', 'dq', 'escape', 'ansi', 'lista', 'and', 'or', 'bg', 'heredoc', 'herestring', 'array', 'cond', 'arithcmd', 'subshell', 'group', 'select', 'posicional', 'status',
]);
const cuenta = (f: string) => f.startsWith('cmd:') || f.startsWith('redir:') || SINTAXIS.has(f);

function codigos(e: Ejercicio): string[] {
  const out: string[] = [];
  if (e.solucionReferencia) out.push(e.solucionReferencia);
  if (e.codigo && e.tipo !== 'encontrar_error') out.push(e.codigo);
  if (e.plantilla && e.huecos) {
    let i = 0;
    out.push(e.plantilla.replace(/___/g, () => e.huecos![i++]?.[0] ?? ''));
  }
  return out;
}

describe('estructura del contenido', () => {
  const ids = new Set<string>();
  for (const l of todasLasLecciones()) {
    it(`lección ${l.id} tiene entre 10 y 15 ejercicios`, () => {
      expect(l.ejercicios.length).toBeGreaterThanOrEqual(10);
      expect(l.ejercicios.length).toBeLessThanOrEqual(15);
    });
    for (const e of l.ejercicios) {
      it(`${e.id} (${e.tipo}) está bien formado`, () => {
        expect(ids.has(e.id)).toBe(false);
        ids.add(e.id);
        expect(e.enunciado.length).toBeGreaterThan(1);
        switch (e.tipo) {
          case 'opcion_multiple':
          case 'verdadero_falso':
          case 'leer_script':
            expect(e.opciones!.length).toBeGreaterThanOrEqual(2);
            expect(e.correcta).toBeGreaterThanOrEqual(0);
            expect(e.correcta!).toBeLessThan(e.opciones!.length);
            if (e.tipo === 'leer_script') expect(e.codigo).toBeTruthy();
            break;
          case 'que_imprime':
            expect(e.codigo).toBeTruthy();
            break;
          case 'completar':
            expect((e.plantilla!.match(/___/g) ?? []).length).toBe(e.huecos!.length);
            if (e.banco) for (const h of e.huecos!) expect(e.banco).toContain(h[0]);
            break;
          case 'ordenar_lineas':
            expect(e.lineas!.length).toBeGreaterThanOrEqual(2);
            break;
          case 'encontrar_error':
            expect(e.lineaError).toBeGreaterThanOrEqual(1);
            expect(e.lineaError!).toBeLessThanOrEqual(e.codigo!.split('\n').length);
            // pide corregir la línea, y la línea original no cuenta como corrección
            expect(e.correccion?.length).toBeGreaterThan(0);
            {
              const orig = e.codigo!.split('\n')[e.lineaError! - 1].trim().replace(/\s+/g, ' ');
              for (const c of e.correccion!) expect(c.trim().replace(/\s+/g, ' ')).not.toBe(orig);
            }
            break;
          case 'emparejar':
            expect(e.pares!.length).toBeGreaterThanOrEqual(2);
            expect(new Set(e.pares!.map((p) => p[0])).size).toBe(e.pares!.length);
            expect(new Set(e.pares!.map((p) => p[1])).size).toBe(e.pares!.length);
            break;
          case 'traducir':
          case 'de_memoria':
          case 'tarea_terminal':
          case 'escribir_script':
            expect(e.solucionReferencia || e.solucionEditor).toBeTruthy();
            break;
        }
      });
    }
  }
});

describe('cada solución de referencia pasa su validador', () => {
  for (const l of todasLasLecciones()) {
    for (const e of l.ejercicios) {
      if (e.tipo === 'traducir' || e.tipo === 'de_memoria') {
        it(`${e.id}`, async () => {
          const v = await validarComando(e, e.solucionReferencia!);
          expect(v.motivo ?? 'ok').toBe('ok');
        });
      } else if (e.tipo === 'escribir_script') {
        it(`${e.id}`, async () => {
          const v = await validarScript(e, e.solucionReferencia!);
          expect(v.motivo ?? 'ok').toBe('ok');
        });
      } else if (e.tipo === 'completar') {
        it(`${e.id}`, async () => {
          const v = await validarCompletar(e, e.huecos!.map((h) => h[0]));
          expect(v.ok).toBe(true);
        });
      } else if (e.tipo === 'tarea_terminal') {
        it(`${e.id}`, async () => {
          const m = await mundoPara(e.setup);
          let salida = '';
          let status = 0;
          let cwd = e.cwdInicial ?? '/home/angie';
          let codigo = e.solucionReferencia ?? '';
          if (e.solucionEditor) {
            const ruta = e.solucionEditor.ruta.startsWith('/') ? e.solucionEditor.ruta : `/home/angie/${e.solucionEditor.ruta}`;
            m.vfs.writeFile(ruta, e.solucionEditor.texto, { user: m.users.angie });
          } else {
            const r = await correr(m, codigo, { cwd });
            salida = r.stdout + r.stderr;
            status = r.status;
            cwd = r.sh.cwd;
          }
          const v = await aplicarChecks(e.checks ?? [], m, { salida, status, codigo, cwd, setup: e.setup, inicio: e.cwdInicial });
          expect(v.motivo ?? 'ok').toBe('ok');
        });
      } else if (e.tipo === 'que_imprime') {
        it(`${e.id} tiene salida calculable`, async () => {
          const s = await salidaDe(e.codigo!, e.setup);
          if (e.respuesta !== undefined) expect(normaliza(s)).toBe(normaliza(e.respuesta));
          if (e.opciones && e.correcta !== undefined) expect(normaliza(e.opciones[e.correcta])).toBe(normaliza(s));
        });
      }
    }
  }
});

describe('no se usan conceptos que aún no se enseñan', () => {
  const conocidos = new Set<string>(); // se acumula de una sección a la siguiente
  for (const s of SECCIONES) {
    for (const u of s.unidades) {
      for (const l of u.lecciones) {
        for (const f of l.introduce) conocidos.add(f);
        const snapshot = new Set(conocidos);
        it(`${l.id}`, () => {
          const faltan: string[] = [];
          for (const e of l.ejercicios) {
            for (const c of codigos(e)) {
              for (const f of featuresOf(c)) {
                if (f === 'error:sintaxis') continue;
                if (cuenta(f) && !snapshot.has(f)) faltan.push(`${e.id}: ${f}  ←  ${c.split('\n')[0]}`);
              }
            }
          }
          expect(faltan).toEqual([]);
        });
      }
    }
  }
});
