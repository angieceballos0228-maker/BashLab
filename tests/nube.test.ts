import { afterEach, expect, test } from 'vitest';
import { conectarNube } from '../src/engine/nube';

afterEach(() => {
  delete (globalThis as any).claude;
});

test('sin window.claude no hay nube', async () => {
  expect(await conectarNube()).toBeNull();
});

test('lee y escribe en data/users/<id>, una escritura a la vez', async () => {
  const docs = new Map<string, any>();
  let enVuelo = 0;
  let maxVuelo = 0;
  const db = {
    collection: (c: string) => ({
      doc: (k: string) => ({
        get: async () => ({ exists: docs.has(`${c}/${k}`), data: () => docs.get(`${c}/${k}`), metadata: { fromCache: false } }),
        set: async (d: any) => {
          enVuelo++;
          maxVuelo = Math.max(maxVuelo, enVuelo);
          await new Promise((r) => setTimeout(r, 5));
          docs.set(`${c}/${k}`, d);
          enVuelo--;
        },
      }),
    }),
  };
  (globalThis as any).claude = { use: async (n: string) => (n === 'db' ? db : n === 'user' ? { id: async () => 'u123' } : null) };
  const n = (await conectarNube())!;
  expect(await n.leer('progreso')).toBeNull();
  n.escribir('progreso', '{"a":1}', 1);
  n.escribir('progreso', '{"a":2}', 2);
  n.escribir('progreso', '{"a":3}', 3);
  await new Promise((r) => setTimeout(r, 40));
  expect(maxVuelo).toBe(1);
  expect(docs.get('data/users/u123/progreso')).toEqual({ json: '{"a":3}', actualizado: 3 });
  expect(await n.leer('progreso')).toEqual({ json: '{"a":3}', actualizado: 3 });
});
