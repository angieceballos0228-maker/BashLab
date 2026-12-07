// Genera salidas doradas corriendo cada caso en bash real.
import { CASES } from '../tests/golden/cases.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = {};
for (const [name, src, stdin] of CASES) {
  const dir = mkdtempSync(join(tmpdir(), 'golden-'));
  writeFileSync(join(dir, 'script.sh'), src + '\n');
  const r = spawnSync('bash', ['script.sh'], {
    cwd: dir,
    input: stdin ?? '',
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', TZ: 'UTC', HOME: '/home/angie', USER: 'angie' },
  });
  out[name] = { stdout: r.stdout, stderr: r.stderr, status: r.status };
  rmSync(dir, { recursive: true, force: true });
}
writeFileSync(new URL('../tests/golden/expected.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(`${Object.keys(out).length} casos generados con ${spawnSync('bash', ['--version']).stdout.toString().split('\n')[0]}`);
