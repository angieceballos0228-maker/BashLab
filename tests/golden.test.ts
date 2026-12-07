import { describe, it, expect } from 'vitest';
import { CASES } from './golden/cases.mjs';
import expected from './golden/expected.json';
import { runScript } from '../src/shell/session';
import { createDeltasim } from '../src/world/deltasim';
import { setClock } from '../src/vfs/vfs';

process.env.TZ = 'UTC';
const KNOWN = new Set<string>(
  // diferencias documentadas en DIFERENCIAS_CON_BASH.md
  ['printf dinero', 'dev stderr', 'codigos senal'],
);

describe('salidas doradas (bash 5.2 real vs intérprete)', () => {
  setClock(null);
  for (const [name, src, stdin] of CASES as [string, string, string?][]) {
    const exp = (expected as Record<string, { stdout: string; stderr: string; status: number }>)[name];
    const t = KNOWN.has(name) ? it.skip : it;
    t(name, async () => {
      const m = createDeltasim();
      m.vfs.mkdir('/home/angie/golden', { user: m.users.angie });
      m.vfs.writeFile('/home/angie/golden/script.sh', src + '\n', { user: m.users.angie });
      const r = await runScript(src + '\n', { machine: m, cwd: '/home/angie/golden', stdin, name: 'script.sh' });
      expect({ stdout: r.stdout, stderr: r.stderr, status: r.status }).toEqual(exp);
    });
  }
});
