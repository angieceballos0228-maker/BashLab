import { describe, expect, test } from 'vitest';
import { nuevoProgreso, fuerza, registrarResultados, fusionar, registrarLeccion, ganarVida, perderVida, barras, VIDAS_MAX, sumarXP } from '../src/engine/progress';
import { sesionPractica, habilidadesDebiles, habilidadesAprendidas, libreta, buscarEnLibreta } from '../src/engine/practica';
import { HABILIDADES, SECCIONES, todasLasLecciones } from '../src/content';

const DIA = 24 * 3600 * 1000;

describe('habilidades y dificultad', () => {
  test('todo ejercicio tiene habilidades conocidas y dificultad 1..5', () => {
    for (const l of todasLasLecciones())
      for (const e of l.ejercicios) {
        expect(e.habilidades?.length, e.id).toBeGreaterThan(0);
        for (const h of e.habilidades!) expect(HABILIDADES.has(h), `${e.id}: ${h}`).toBe(true);
        expect(e.dificultad, e.id).toBeGreaterThanOrEqual(1);
        expect(e.dificultad, e.id).toBeLessThanOrEqual(5);
      }
  });
  test('cada lección normal es una habilidad', () => {
    const normales = todasLasLecciones().filter((l) => !l.examen);
    expect(HABILIDADES.size).toBe(normales.length);
  });
});

describe('fuerza', () => {
  const t0 = 1_700_000_000_000;
  test('baja con el tiempo y con errores', () => {
    let p = registrarResultados(nuevoProgreso(), [{ habilidades: ['h'], ok: true }], t0);
    const f0 = fuerza(p.habilidades.h, t0);
    expect(f0).toBeGreaterThan(0.6);
    expect(fuerza(p.habilidades.h, t0 + 5 * DIA)).toBeLessThan(f0 / 2);
    const malo = registrarResultados(p, [{ habilidades: ['h'], ok: false }, { habilidades: ['h'], ok: false }], t0);
    expect(fuerza(malo.habilidades.h, t0)).toBeLessThan(f0);
    expect(malo.hechos).toEqual({ ok: 1, total: 3 });
  });
  test('practicar en días distintos hace que dure más', () => {
    let p = nuevoProgreso();
    for (let d = 0; d < 5; d++) p = registrarResultados(p, [{ habilidades: ['h'], ok: true }], t0 + d * DIA);
    const fin = t0 + 4 * DIA;
    expect(fuerza(p.habilidades.h, fin + 7 * DIA)).toBeGreaterThan(0.6);
  });
  test('barras', () => {
    expect(barras(0)).toBe(0);
    expect(barras(0.2)).toBe(1);
    expect(barras(0.95)).toBe(4);
  });
});

describe('practicar', () => {
  test('sin lecciones no hay práctica', () => {
    expect(sesionPractica(nuevoProgreso()).ejercicios).toHaveLength(0);
  });
  test('elige ejercicios de las habilidades débiles, ya aprendidas, sin conceptos', () => {
    const u0 = SECCIONES[0].unidades[0];
    let p = nuevoProgreso();
    for (const l of u0.lecciones.filter((l) => !l.examen)) p = registrarLeccion(p, l.id, 10, 10);
    const ahora = Date.now();
    // una habilidad fuerte, el resto sin practicar
    const fuerte = u0.lecciones[0].id;
    for (let i = 0; i < 6; i++) p = registrarResultados(p, [{ habilidades: [fuerte], ok: true }], ahora - (6 - i) * DIA);
    expect(habilidadesAprendidas(p, ahora).length).toBe(u0.lecciones.filter((l) => !l.examen).length);
    const debiles = habilidadesDebiles(p, ahora).map((x) => x.h.id);
    expect(debiles).not.toContain(fuerte);
    const s = sesionPractica(p, 12, () => 0.42, ahora);
    expect(s.ejercicios.length).toBeGreaterThan(4);
    expect(new Set(s.ejercicios.map((e) => e.id)).size).toBe(s.ejercicios.length);
    for (const e of s.ejercicios) {
      expect(e.tipo).not.toBe('concepto');
      expect(e.habilidades!.some((h) => s.habilidades.some((x) => x.id === h))).toBe(true);
    }
    expect(s.habilidades.map((h) => h.id)).not.toContain(fuerte);
  });
  test('practicar devuelve una vida', () => {
    let p = perderVida(perderVida(nuevoProgreso()));
    expect(p.vidas).toBe(VIDAS_MAX - 2);
    p = ganarVida(p);
    expect(p.vidas).toBe(VIDAS_MAX - 1);
  });
});

describe('libreta', () => {
  test('se llena con los conceptos de lecciones completadas y se puede buscar', () => {
    expect(libreta(nuevoProgreso())).toHaveLength(0);
    const l = SECCIONES[0].unidades[1].lecciones[0];
    const p = registrarLeccion(nuevoProgreso(), l.id, 5, 5);
    const xs = libreta(p);
    expect(xs.length).toBe(l.ejercicios.filter((e) => e.tipo === 'concepto').length);
    expect(buscarEnLibreta(xs, 'OPCION').length).toBeGreaterThan(0); // sin acentos ni mayúsculas
    expect(buscarEnLibreta(xs, 'zzzz')).toHaveLength(0);
  });
});

describe('fusionar (nube + navegador)', () => {
  test('no pierde avances de ninguna copia', () => {
    const base = nuevoProgreso();
    const a = { ...registrarLeccion(sumarXP(base, 30, '2026-12-01'), 'u0-l1', 9, 10), actualizado: 100, vidas: 2 };
    const b = { ...registrarLeccion(sumarXP(base, 50, '2026-12-02'), 'u0-l2', 10, 10), actualizado: 200, vidas: 4, logros: ['primer_comando'] };
    const f = fusionar(a, b);
    expect(f.lecciones['u0-l1']?.completada).toBe(true);
    expect(f.lecciones['u0-l2']?.completada).toBe(true);
    expect(f.xp).toBe(50);
    expect(f.xpPorDia).toEqual({ '2026-12-01': 30, '2026-12-02': 50 });
    expect(f.vidas).toBe(4); // la copia más reciente manda
    expect(f.logros).toContain('primer_comando');
    expect(f.actualizado).toBe(200);
    expect(fusionar(b, a)).toEqual(f);
  });
  test('un aparato nuevo (progreso vacío) no pisa lo guardado en la cuenta', () => {
    const nuevo = { ...nuevoProgreso(), actualizado: Date.now() };
    const cuenta = { ...registrarLeccion(sumarXP(nuevoProgreso(), 40), 'u0-l1', 9, 10), actualizado: 5, ajustes: { ...nuevoProgreso().ajustes, nombre: 'Luz', meta: 30 } };
    expect(fusionar(nuevo, cuenta)).toEqual(cuenta);
    expect(fusionar(cuenta, nuevo)).toEqual(cuenta);
  });
});
