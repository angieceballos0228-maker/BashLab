import { describe, it, expect } from 'vitest';
import { nuevoProgreso, sumarXP, perderVida, actualizarVidas, REGEN_MS, registrarLeccion, validarImportado, exportar, rachaVigente, revisarLogros } from '../src/engine/progress';
import { explicarError, erroresDePrincipiante, parecido } from '../src/engine/explain';
import { featuresOf } from '../src/engine/features';
import { totalEjercicios, todasLasLecciones } from '../src/content';
import { estadoLeccion, siguienteLeccion } from '../src/engine/path';
import { U0 } from '../src/content/a/u0';
import { nodoAJson, jsonANodo } from '../src/vfs/serialize';
import { createDeltasim } from '../src/world/deltasim';

describe('progreso', () => {
  it('racha: días seguidos suman, un hueco reinicia', () => {
    let p = nuevoProgreso();
    p = sumarXP(p, 10, '2026-12-01');
    p = sumarXP(p, 5, '2026-12-01');
    expect(p.racha).toBe(1);
    p = sumarXP(p, 10, '2026-12-02');
    expect(p.racha).toBe(2);
    p = sumarXP(p, 10, '2026-12-05');
    expect(p.racha).toBe(1);
    expect(p.mejorRacha).toBe(2);
    expect(p.xp).toBe(35);
    expect(p.xpPorDia['2026-12-01']).toBe(15);
    expect(rachaVigente(p, '2026-12-07')).toBe(0);
  });
  it('vidas: se pierden y se regeneran 1 cada 30 min', () => {
    let p = nuevoProgreso();
    p = perderVida(perderVida(p));
    expect(p.vidas).toBe(3);
    const t = p.vidasTs;
    p = actualizarVidas(p, t + REGEN_MS + 1000);
    expect(p.vidas).toBe(4);
    p = actualizarVidas(p, t + 10 * REGEN_MS);
    expect(p.vidas).toBe(5);
  });
  it('modo sin vidas no descuenta', () => {
    const p = nuevoProgreso();
    p.ajustes.sinVidas = true;
    expect(perderVida(p).vidas).toBe(5);
  });
  it('estrellas según precisión y exportar/importar', () => {
    let p = registrarLeccion(nuevoProgreso(), 'u0-l1', 10, 10);
    expect(p.lecciones['u0-l1'].estrellas).toBe(3);
    p = registrarLeccion(p, 'u0-l2', 6, 10);
    expect(p.lecciones['u0-l2'].estrellas).toBe(1);
    const q = validarImportado(JSON.parse(exportar(p)));
    expect(q.lecciones['u0-l2'].mejor).toBe(60);
    expect(() => validarImportado({ hola: 1 })).toThrow();
    expect(revisarLogros(p).nuevos).toContain('primera_leccion');
  });
  it('camino: la primera lección está abierta y la segunda no', () => {
    const p = nuevoProgreso();
    expect(estadoLeccion(p, U0, U0.lecciones[0])).toBe('disponible');
    expect(estadoLeccion(p, U0, U0.lecciones[1])).toBe('bloqueada');
    expect(siguienteLeccion(p)?.l.id).toBe('u0-l1');
  });
});

describe('Conchita te explica', () => {
  it('espacios alrededor del =', () => {
    const n = explicarError('x = 5', 'bash: x: command not found\n', 127);
    expect(n[0].titulo).toMatch(/Espacios/);
    expect(erroresDePrincipiante('nombre = Angie')[0].ejemplo).toBe('nombre=Angie');
  });
  it('comando mal escrito sugiere el correcto', () => {
    expect(parecido('grpe')).toBe('grep');
    expect(explicarError('grpe hola x', 'bash: grpe: command not found\n', 127)[0].texto).toMatch(/grep/);
  });
  it('archivo inexistente, permisos, CRLF y sintaxis', () => {
    expect(explicarError('cat nada', 'cat: nada: No such file or directory\n', 1)[0].titulo).toMatch(/no existe/);
    expect(explicarError('./s.sh', 'bash: ./s.sh: Permission denied\n', 126)[0].texto).toMatch(/chmod \+x/);
    expect(explicarError('bash w.sh', "w.sh: line 1: $'ls\\r': command not found\n", 127)[0].titulo).toMatch(/Windows/);
    expect(explicarError('if true; fi', "bash: syntax error near unexpected token `fi'\n", 2)[0].texto).toMatch(/then/);
    expect(erroresDePrincipiante('if [[$x -gt 3]]; then echo; fi')[0].titulo).toMatch(/espacios/);
  });
});

describe('conceptos (AST)', () => {
  it('detecta comandos, opciones, tuberías y redirecciones', () => {
    const f = featuresOf("grep -iv '^#' a.txt | wc -l > n.txt 2>/dev/null");
    for (const k of ['cmd:grep', 'opt:grep:-i', 'opt:grep:-v', 'pipe', 'cmd:wc', 'redir:>', 'redir:2>', 'sq']) expect(f.has(k)).toBe(true);
    const g = featuresOf('for f in *.log; do if [ -s "$f" ]; then echo "$f"; fi; done');
    for (const k of ['for', 'if', 'glob', 'test', 'var', 'dq', 'test:-s']) expect(g.has(k)).toBe(true);
  });
});

describe('contenido y mundo', () => {
  it('hay suficiente contenido en la Sección A', () => {
    expect(totalEjercicios()).toBeGreaterThanOrEqual(300);
    expect(todasLasLecciones().length).toBeGreaterThanOrEqual(30);
  });
  it('el mundo del Laboratorio se guarda y recupera', () => {
    const m = createDeltasim();
    const j = JSON.parse(JSON.stringify(nodoAJson(m.vfs.lookup('/home/angie'))));
    const n = jsonANodo(j);
    expect(n.children!.get('notas.txt')!.content).toMatch(/Pendientes/);
  });
});
