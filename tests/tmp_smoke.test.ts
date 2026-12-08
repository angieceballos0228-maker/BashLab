import { test } from 'vitest';
import { featuresOf } from '../src/engine/features';
import { todasLasLecciones } from '../src/content';
test('w', () => {
  const k = new Set<string>(); for (const l of todasLasLecciones()) for (const f of l.introduce) k.add(f);
  console.log('TAUGHT', [...k].sort().join(' '));
  for (const c of ['./s.sh', 'bash s.sh', 'scripts/hola.sh', 'x=5; echo "$x ${x}"', 'echo $((1+2)); ((a++)); h=$(date)', 'read -p "n: " -r n', 'echo $1 $# "$@" $0; shift', '[[ -f a ]] && echo si || exit 1', 'export A=1', "echo \\$a 'b'", 'f=x; echo "${f}s"'])
    console.log(c, '=>', [...featuresOf(c)].join(' '));
});
