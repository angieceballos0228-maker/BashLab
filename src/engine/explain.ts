// "Conchita te explica": traduce errores de bash a español sencillo
// y detecta errores típicos de principiante en lo que se escribió.
import { COMMANDS } from '../commands';
import { BUILTINS } from '../shell/builtins';

export interface Nota {
  tipo: 'error' | 'consejo' | 'aviso' | 'bien';
  titulo: string;
  texto: string;
  ejemplo?: string;
}

const CONOCIDOS = [...new Set([...Object.keys(COMMANDS), ...Object.keys(BUILTINS)])];

function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2][j - 2] + 1 : 99);
  return d[a.length][b.length];
}

export function parecido(cmd: string): string | null {
  let best: string | null = null;
  let bd = 99;
  for (const c of CONOCIDOS) {
    const dd = distancia(cmd.toLowerCase(), c);
    if (dd < bd) (bd = dd), (best = c);
  }
  return bd <= (cmd.length > 4 ? 2 : 1) ? best : null;
}

/** Revisa lo escrito (antes o después de correrlo) buscando errores de principiante. */
export function erroresDePrincipiante(src: string): Nota[] {
  const n: Nota[] = [];
  const lines = src.split('\n');
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    let m: RegExpExecArray | null;
    if ((m = /^([A-Za-z_][A-Za-z0-9_]*)\s+=\s*(.*)$/.exec(l)) || (m = /^([A-Za-z_][A-Za-z0-9_]*)=\s+(\S.*)$/.exec(l)) || (m = /^([A-Za-z_][A-Za-z0-9_]*)\s+=(\S.*)$/.exec(l))) {
      n.push({ tipo: 'error', titulo: 'Espacios alrededor del =', texto: `En bash, al guardar una variable NO van espacios alrededor del =. Bash creyó que «${m[1]}» era un comando.`, ejemplo: `${m[1]}=${m[2].trim()}` });
    }
    if (/\[\[[^\s]|[^\s]\]\]/.test(l) || /(^|\s)\[[^\s\[]/.test(l.replace(/\$\{[^}]*\}|\[[0-9@*]+\]|\[[a-z]-[a-z]\]|\[:[a-z]+:\]/g, '')) && /\bif\b|\bwhile\b|&&|\|\|/.test(l)) {
      n.push({ tipo: 'error', titulo: 'Faltan espacios en [ ] o [[ ]]', texto: 'Los corchetes de una condición necesitan espacio por dentro: [ "$a" = "b" ] y [[ $x -gt 3 ]].', ejemplo: 'if [[ $edad -ge 18 ]]; then' });
    }
    if (/^cd\.\./.test(l)) n.push({ tipo: 'error', titulo: 'cd.. va separado', texto: 'Entre el comando y su argumento va un espacio: cd ..', ejemplo: 'cd ..' });
    if (/^(ls|grep|wc|head|tail|cat|rm|cp|mv)-[a-zA-Z]/.test(l)) n.push({ tipo: 'error', titulo: 'Falta un espacio antes de la opción', texto: 'Las opciones se separan del comando con un espacio.', ejemplo: l.replace(/^([a-z]+)-/, '$1 -') });
    if (/'[^']*\$[A-Za-z_{][^']*'/.test(l) && /^(echo|printf)/.test(l)) n.push({ tipo: 'consejo', titulo: 'Comillas simples', texto: "Dentro de comillas simples ' ' bash NO cambia $variable por su valor. Si quieres el valor, usa comillas dobles \" \"." });
    if (/\(\(\s*[^)]*\d+\.\d+/.test(l)) n.push({ tipo: 'consejo', titulo: 'Bash no hace decimales', texto: 'La aritmética de bash con (( )) y $(( )) solo usa enteros. Para decimales se usa bc o awk.' });
    if (/^(if|elif)\b/.test(l) && !/\bthen\b/.test(l) && lines.length === 1) n.push({ tipo: 'consejo', titulo: 'if necesita then', texto: 'La forma es: if condición; then ...; fi' });
    if (/\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\s+\/(\s|$)/.test(l)) n.push({ tipo: 'aviso', titulo: '¡Cuidado!', texto: 'rm -rf / intentaría borrar TODO el sistema. En un servidor real esto es un desastre. Aquí estás protegida, pero nunca lo hagas.' });
  }
  return n;
}

/** Traduce el error que dio bash a español. */
export function explicarError(input: string, stderr: string, status: number): Nota[] {
  const notas: Nota[] = [];
  const e = stderr.trim();
  if (!e && status === 0) return notas;
  const add = (titulo: string, texto: string, ejemplo?: string, tipo: Nota['tipo'] = 'error') => notas.push({ tipo, titulo, texto, ejemplo });
  let m: RegExpExecArray | null;
  if ((m = /(?:bash: |line \d+: )?\$'([^']*)\\r': command not found/.exec(e))) {
    add('Archivo con finales de línea de Windows', 'El script tiene saltos de línea de Windows (CRLF, se ven como ^M). Bash lee el \\r como parte del comando. Se arregla con: sed -i \'s/\\r$//\' archivo (o dos2unix).');
  } else if ((m = /(?:^|: )([^\s:]+): command not found/.exec(e))) {
    const cmd = m[1];
    const sug = parecido(cmd);
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(cmd) && new RegExp(`^\\s*${cmd}\\s+=`).test(input)) {
      add('Espacios alrededor del =', `Bash pensó que «${cmd}» era un comando porque pusiste espacios alrededor del =. Escríbelo pegado.`, input.trim().replace(/\s*=\s*/, '='));
    } else if (sug && sug !== cmd) {
      add(`«${cmd}» no existe`, `Bash no encontró ningún comando llamado «${cmd}». ¿Quisiste decir «${sug}»?`, input.trim().replace(cmd, sug));
    } else {
      add(`«${cmd}» no existe`, `Bash buscó un programa llamado «${cmd}» y no lo encontró. Revisa cómo lo escribiste (mayúsculas y minúsculas cuentan).`);
    }
  }
  if (/No such file or directory/.test(e) && !/command not found/.test(e)) {
    const f = /'([^']+)': No such file|: ([^:\s]+): No such file/.exec(e);
    add('Ese archivo o carpeta no existe', `No existe ${f ? `«${f[1] ?? f[2]}»` : 'esa ruta'} desde donde estás. Usa pwd para ver dónde estás y ls para ver qué hay. Recuerda que las mayúsculas cuentan.`);
  }
  if (/Permission denied/.test(e)) {
    if (/^\.\/|\s\.\//.test(input) || /^\.\//.test(input.trim())) add('Sin permiso de ejecución', 'Para correr un script con ./ necesita permiso de ejecución. Dáselo con chmod +x archivo, o córrelo con bash archivo.', 'chmod +x script.sh');
    else add('Permiso denegado', 'Tu usuario no tiene permiso para eso. Revisa los permisos con ls -l. Algunos archivos solo los puede leer root.');
  }
  if (/Is a directory/.test(e)) add('Es una carpeta, no un archivo', 'Le diste una carpeta a un comando que esperaba un archivo. Para ver lo que hay dentro de una carpeta usa ls.');
  if (/Not a directory/.test(e)) add('No es una carpeta', 'Intentaste entrar o usar como carpeta algo que es un archivo.');
  if (/missing operand|missing file operand/.test(e)) add('Falta un argumento', 'Al comando le falta decirle sobre qué trabajar (un archivo, una carpeta...).', 'mkdir reportes');
  if (/missing destination file operand/.test(e)) add('Falta el destino', 'cp y mv necesitan dos cosas: el origen y el destino.', 'cp notas.txt copia.txt');
  if ((m = /invalid option -- '(.)'/.exec(e)) || (m = /unrecognized option '([^']+)'/.exec(e))) add('Opción desconocida', `La opción «${m[1]}» no existe para este comando. Revisa con man o con --help.`);
  if (/-r not specified; omitting directory/.test(e)) add('Para copiar carpetas usa -r', 'cp copia archivos. Para copiar una carpeta con todo su contenido necesitas cp -r.', 'cp -r carpeta copia');
  if (/rm: cannot remove '[^']+': Is a directory/.test(e)) add('Para borrar carpetas', 'rm borra archivos. Una carpeta vacía se borra con rmdir; con contenido, rm -r (¡con cuidado!).');
  if (/Directory not empty/.test(e)) add('La carpeta no está vacía', 'rmdir solo borra carpetas vacías. Para borrarla con todo lo de adentro: rm -r carpeta (no hay papelera).');
  if (/File exists/.test(e)) add('Ya existe', 'Ya hay algo con ese nombre. mkdir -p no se queja si la carpeta ya existe.');
  if ((m = /syntax error near unexpected token `([^']*)'/.exec(e))) {
    const t = m[1];
    const tips: Record<string, string> = {
      fi: 'Bash encontró un fi que no esperaba. ¿Te faltó el then después de la condición?',
      done: 'Bash encontró un done inesperado. ¿Te faltó el do?',
      then: '¿Pusiste then sin un if antes, o te faltó el ; antes de then?',
      do: '¿Te faltó el ; antes de do?',
      newline: 'La línea terminó antes de tiempo. Quizá quedó un | o un > sin nada después.',
      '|': 'Hay una tubería | sin comando antes.',
      ')': 'Sobra un paréntesis de cierre.',
      ';;': ';; solo va dentro de case.',
      else: 'Hay un else sin if, o te faltó el then.',
      esac: 'Bash no esperaba el esac. ¿Te faltó un ;; al final de una opción del case?',
    };
    add('Error de sintaxis', tips[t] ?? `Bash no esperaba «${t}» en ese lugar. Revisa que cada if tenga then y fi, cada for/while tenga do y done, y cada case tenga in y esac.`);
  }
  if ((m = /unexpected EOF while looking for matching `(.)'/.exec(e))) add('Comillas o paréntesis sin cerrar', `Abriste un «${m[1]}» y nunca lo cerraste. Cuenta tus comillas.`);
  if (/syntax error: unexpected end of file/.test(e)) add('Falta cerrar un bloque', 'El script terminó y faltó cerrar algo: un fi, un done, un esac o una }.');
  if (/integer expression expected/.test(e)) add('Se esperaba un número', '-eq, -lt, -gt y compañía comparan NÚMEROS. Si comparas texto usa = o !=. Revisa que la variable tenga un número (y no esté vacía).');
  if (/too many arguments/.test(e)) add('Demasiados argumentos', 'Casi siempre es una variable sin comillas que tiene espacios. Usa "$variable" con comillas dobles.', '[ "$nombre" = "Ana Lopez" ]');
  if (/unary operator expected/.test(e)) add('Variable vacía en [ ]', 'Una variable sin comillas estaba vacía y desapareció. Usa comillas: [ "$x" = "si" ], o usa [[ ]].');
  if (/readonly variable/.test(e)) add('Variable de solo lectura', 'Esa variable se declaró con readonly y ya no se puede cambiar.');
  if (/bad substitution/.test(e)) add('Expansión mal escrita', 'Algo dentro de ${ } no tiene una forma válida. Revisa llaves y nombres.');
  if (/ambiguous redirect/.test(e)) add('Redirección ambigua', 'El nombre del archivo después de > o < salió vacío o con espacios. Usa comillas: > "$archivo"');
  if (/division by 0/.test(e)) add('División entre cero', 'No se puede dividir entre 0. Revisa el valor del divisor antes de dividir.');
  if (/cannot overwrite existing file/.test(e)) add('noclobber activado', 'Con set -o noclobber, > no sobrescribe archivos. Usa >| si de verdad quieres reemplazarlo.');
  if (/numeric argument required/.test(e)) add('Se esperaba un número', 'exit y return solo aceptan números (0 a 255).');
  if (/: invalid number/.test(e)) add('Número no válido', 'printf esperaba un número y recibió texto.');
  if (/not in the sudoers/.test(e)) add('Sin permisos de administrador', 'En este servidor tu usuario no puede usar sudo. En el trabajo eso lo pide alguien de infraestructura.');
  if (/cannot access '([^']+)'/.test(e) && !notas.length) add('No se puede acceder', 'Esa ruta no existe o no tienes permiso.');
  if (!notas.length && status === 130) add('Interrumpido con Ctrl+C', 'Detuviste el comando con Ctrl+C. Es la forma normal de parar algo que no termina.', undefined, 'consejo');
  if (!notas.length && e) add('Bash respondió con un mensaje', 'Lee el mensaje con calma: casi siempre dice el comando, el archivo y qué salió mal, en ese orden.', undefined, 'consejo');
  return notas;
}

/** Comentarios sobre comandos que funcionaron pero merecen un aviso. */
export function avisos(input: string): Nota[] {
  const n: Nota[] = [];
  if (/(^|[;&|]\s*)rm\s/.test(input)) n.push({ tipo: 'aviso', titulo: 'rm no tiene papelera', texto: 'Lo que borras con rm desaparece para siempre: no hay papelera ni "deshacer". Antes de borrar, revisa con ls qué vas a borrar.' });
  return n.slice(0, 1);
}
