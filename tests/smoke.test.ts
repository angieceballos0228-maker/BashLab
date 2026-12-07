import { describe, it, expect } from 'vitest';
import { runScript } from '../src/shell/session';

describe('humo', () => {
  it('echo', async () => {
    const r = await runScript('echo hola mundo\nx=5; echo "$x y ${x}"\necho $((x*2+1))');
    expect(r.stdout).toBe('hola mundo\n5 y 5\n11\n');
  });
  it('pipes y archivos', async () => {
    const r = await runScript('cd ~; grep -c Red tickets.csv; cat equipos.txt | grep -v "^#" | grep -v "^$" | wc -l; ls');
    console.log(r.stdout, r.stderr);
    expect(r.stdout.split('\n')[0]).toBe('4');
  });
});
