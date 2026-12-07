// Páginas de ayuda en español, cortas, al estilo man.

interface Doc {
  nombre: string;
  sinopsis: string;
  desc: string;
  opc?: [string, string][];
  ej?: [string, string][];
  builtin?: boolean;
}

const D: Record<string, Doc> = {
  echo: { builtin: true, nombre: 'echo - muestra texto', sinopsis: 'echo [-n] [-e] [texto ...]', desc: 'Escribe sus argumentos separados por un espacio y termina con salto de línea.', opc: [['-n', 'no agrega el salto de línea final'], ['-e', 'interpreta escapes como \\n (salto) y \\t (tabulador)']], ej: [['echo hola mundo', 'imprime: hola mundo'], ['echo -e "a\\tb"', 'imprime a y b separados por un tabulador']] },
  printf: { builtin: true, nombre: 'printf - imprime con formato', sinopsis: 'printf [-v var] FORMATO [argumentos ...]', desc: 'Como echo pero con control total. El formato se reutiliza si sobran argumentos. No agrega salto de línea: ponlo con \\n.', opc: [['%s', 'texto'], ['%d', 'número entero'], ['%5.2f', 'decimal con 2 decimales en 5 espacios'], ['%-10s', 'texto alineado a la izquierda en 10 espacios'], ['%05d', 'entero con ceros a la izquierda'], ['-v var', 'guarda el resultado en la variable var en lugar de imprimirlo']], ej: [["printf '%s tiene %d cajas\\n' suc1003 5", 'suc1003 tiene 5 cajas'], ["printf -v hora '%(%H:%M)T' -1", 'guarda la hora actual en $hora']] },
  read: { builtin: true, nombre: 'read - lee una línea de la entrada', sinopsis: 'read [-r] [-p mensaje] [-a arreglo] [-t seg] [-s] [-n N] [nombre ...]', desc: 'Lee una línea y la reparte en las variables usando IFS. La última variable se queda con el resto de la línea.', opc: [['-r', 'no trata \\ como escape (úsalo siempre)'], ['-p MSG', 'muestra MSG antes de leer'], ['-a ARR', 'guarda las palabras en un arreglo'], ['-t N', 'espera máximo N segundos (código >128 si se acaba)'], ['-s', 'no muestra lo que se teclea (claves)'], ['-n N', 'lee solo N caracteres'], ['-u FD', 'lee del descriptor FD']], ej: [['read -r -p "Sucursal: " suc', 'pide un dato y lo guarda en $suc'], ["IFS='|' read -r ip nombre <<< \"10.1.1.1|Caja 1\"", 'parte la línea en el |']] },
  cd: { builtin: true, nombre: 'cd - cambia de carpeta', sinopsis: 'cd [carpeta]', desc: 'Cambia la carpeta actual. Sin argumento va a tu HOME (~).', opc: [['cd ..', 'sube una carpeta'], ['cd -', 'regresa a la carpeta anterior'], ['cd ~', 'va a tu carpeta personal']], ej: [['cd /etc', 'va a /etc'], ['cd logs', 'entra a la carpeta logs que está aquí']] },
  pwd: { builtin: true, nombre: 'pwd - muestra la carpeta actual', sinopsis: 'pwd', desc: 'Imprime la ruta absoluta de la carpeta donde estás (print working directory).', ej: [['pwd', '/home/angie']] },
  ls: { nombre: 'ls - lista archivos y carpetas', sinopsis: 'ls [-l] [-a] [-h] [-1] [-R] [ruta ...]', desc: 'Muestra el contenido de una carpeta. Las carpetas salen en azul y los ejecutables en verde.', opc: [['-l', 'formato largo: permisos, dueño, tamaño, fecha'], ['-a', 'incluye archivos ocultos (los que empiezan con .)'], ['-h', 'tamaños legibles (K, M)'], ['-1', 'uno por línea'], ['-R', 'recursivo'], ['-t', 'ordena por fecha'], ['-r', 'orden inverso']], ej: [['ls -la', 'todo, en formato largo'], ['ls /etc', 'lo que hay en /etc']] },
  mkdir: { nombre: 'mkdir - crea carpetas', sinopsis: 'mkdir [-p] carpeta ...', desc: 'Crea una o varias carpetas nuevas.', opc: [['-p', 'crea también las carpetas intermedias y no se queja si ya existe']], ej: [['mkdir respaldos', 'crea la carpeta respaldos'], ['mkdir -p a/b/c', 'crea a, a/b y a/b/c']] },
  rmdir: { nombre: 'rmdir - borra carpetas vacías', sinopsis: 'rmdir carpeta ...', desc: 'Borra carpetas solo si están vacías.' },
  touch: { nombre: 'touch - crea archivos vacíos', sinopsis: 'touch archivo ...', desc: 'Si el archivo no existe lo crea vacío; si existe, actualiza su fecha.', ej: [['touch notas.txt', 'crea notas.txt']] },
  cat: { nombre: 'cat - muestra el contenido de archivos', sinopsis: 'cat [-n] [archivo ...]', desc: 'Imprime archivos completos (concatena). Sin archivo, lee de la entrada.', opc: [['-n', 'numera las líneas'], ['-A', 'muestra caracteres invisibles ($ al final, ^M de Windows)']], ej: [['cat /etc/hosts', 'muestra el archivo de hosts'], ['cat -n script.sh', 'con número de línea']] },
  cp: { nombre: 'cp - copia archivos', sinopsis: 'cp [-r] origen destino', desc: 'Copia un archivo (o carpeta con -r).', opc: [['-r', 'copia carpetas completas'], ['-i', 'pregunta antes de sobreescribir']], ej: [['cp notas.txt notas.bak', 'hace una copia'], ['cp -r logs respaldo/', 'copia la carpeta logs']] },
  mv: { nombre: 'mv - mueve o renombra', sinopsis: 'mv origen destino', desc: 'Mueve archivos o carpetas. Si el destino es otro nombre en la misma carpeta, renombra.', ej: [['mv viejo.txt nuevo.txt', 'renombra'], ['mv a.txt docs/', 'mueve a la carpeta docs']] },
  rm: { nombre: 'rm - borra archivos', sinopsis: 'rm [-r] [-f] archivo ...', desc: '¡Cuidado! Borra sin papelera de reciclaje: no hay forma de recuperar.', opc: [['-r', 'borra carpetas con todo su contenido'], ['-f', 'no pregunta ni se queja si no existe'], ['-i', 'pregunta antes de cada uno']], ej: [['rm basura.txt', 'borra un archivo'], ['rm -r temporal/', 'borra la carpeta y todo lo de adentro']] },
  chmod: { nombre: 'chmod - cambia permisos', sinopsis: 'chmod MODO archivo ...', desc: 'Cambia permisos de lectura (r), escritura (w) y ejecución (x) para dueño (u), grupo (g) y otros (o).', opc: [['+x', 'da permiso de ejecución'], ['755', 'rwx para el dueño, r-x para los demás'], ['644', 'rw- para el dueño, r-- para los demás']], ej: [['chmod +x mi_script.sh', 'ahora se puede ejecutar con ./mi_script.sh']] },
  head: { nombre: 'head - primeras líneas', sinopsis: 'head [-n N] [archivo ...]', desc: 'Muestra las primeras 10 líneas (o N).', ej: [['head -n 3 tickets.csv', 'las primeras 3 líneas']] },
  tail: { nombre: 'tail - últimas líneas', sinopsis: 'tail [-n N] [archivo ...]', desc: 'Muestra las últimas 10 líneas (o N). Con -n +N empieza desde la línea N.', ej: [['tail -n 5 servicio.log', 'las últimas 5 líneas'], ['tail -n +2 tickets.csv', 'todo menos el encabezado']] },
  wc: { nombre: 'wc - cuenta líneas, palabras y bytes', sinopsis: 'wc [-l] [-w] [-c] [archivo ...]', desc: 'Cuenta. Sin opciones muestra líneas, palabras y bytes.', opc: [['-l', 'solo líneas'], ['-w', 'solo palabras'], ['-c', 'solo bytes']], ej: [['wc -l equipos.txt', 'cuántas líneas tiene'], ['grep ERROR app.log | wc -l', 'cuántas líneas con ERROR']] },
  grep: { nombre: 'grep - busca texto', sinopsis: 'grep [opciones] PATRÓN [archivo ...]', desc: 'Muestra las líneas que contienen el patrón (expresión regular).', opc: [['-i', 'ignora mayúsculas/minúsculas'], ['-v', 'muestra las que NO coinciden'], ['-c', 'cuenta las líneas que coinciden'], ['-n', 'muestra el número de línea'], ['-E', 'regex extendida: | + ? () sin \\'], ['-o', 'muestra solo la parte que coincide'], ['-q', 'no imprime: solo el código de salida'], ['-w', 'palabra completa'], ['-r', 'busca en carpetas']], ej: [['grep -i error servicio.log', 'líneas con error'], ["grep -E 'recepcion|verificador' /etc/hosts", 'una u otra palabra'], ["grep -v '^#' config.txt", 'sin comentarios']] },
  cut: { nombre: 'cut - corta columnas', sinopsis: 'cut -d DELIM -f CAMPOS [archivo]', desc: 'Extrae campos separados por un delimitador o rangos de caracteres.', opc: [['-d X', 'delimitador (uno solo)'], ['-f 1,3', 'campos 1 y 3'], ['-f 2-', 'del 2 en adelante'], ['-c 1-5', 'caracteres del 1 al 5']], ej: [["cut -d '|' -f 1 equipos.txt", 'solo las IPs'], ["cut -d, -f2 tickets.csv", 'segunda columna de un CSV']] },
  sort: { nombre: 'sort - ordena líneas', sinopsis: 'sort [-n] [-r] [-u] [-t SEP -k CAMPO] [archivo]', desc: 'Ordena alfabéticamente (o numéricamente con -n).', opc: [['-n', 'numérico'], ['-r', 'al revés'], ['-u', 'sin repetidos'], ['-t X', 'separador de campos'], ['-k 2,2n', 'ordena por el campo 2, numérico']], ej: [['sort -n numeros.txt', 'de menor a mayor'], ['sort -t . -k 1,1n -k 2,2n -k 3,3n -k 4,4n ips.txt', 'ordena IPs']] },
  uniq: { nombre: 'uniq - quita repetidos consecutivos', sinopsis: 'uniq [-c] [-d] [archivo]', desc: 'Junta líneas iguales que están juntas. Casi siempre va después de sort.', opc: [['-c', 'cuenta cuántas veces aparece'], ['-d', 'solo las repetidas']], ej: [['sort productos.txt | uniq -c', 'cuántas veces sale cada producto']] },
  tr: { nombre: 'tr - traduce o borra caracteres', sinopsis: 'tr [-d] [-s] SET1 [SET2]', desc: 'Cambia caracteres de SET1 por los de SET2.', opc: [['-d', 'borra los caracteres de SET1'], ['-s', 'junta repetidos en uno']], ej: [["tr 'a-z' 'A-Z'", 'a mayúsculas'], ["tr -d '\\r'", 'quita los \\r de Windows']] },
  tee: { nombre: 'tee - copia la salida a un archivo', sinopsis: 'tee [-a] archivo', desc: 'Lee la entrada, la muestra y además la guarda en el archivo.', opc: [['-a', 'agrega al final en lugar de reemplazar']] },
  seq: { nombre: 'seq - secuencia de números', sinopsis: 'seq [inicio [paso]] fin', desc: 'Imprime números uno por línea.', ej: [['seq 5', '1 2 3 4 5 (uno por línea)'], ['seq 0 5 20', '0 5 10 15 20']] },
  date: { nombre: 'date - fecha y hora', sinopsis: 'date [+FORMATO]', desc: 'Muestra la fecha y hora actual. Con + defines el formato.', opc: [['%F', 'AAAA-MM-DD'], ['%T', 'HH:MM:SS'], ['%Y %m %d', 'año, mes, día'], ['%H %M %S', 'hora, minuto, segundo']], ej: [['date +%F', '2026-12-07'], ['hoy=$(date +%Y%m%d)', 'guarda la fecha en una variable']] },
  sleep: { nombre: 'sleep - espera', sinopsis: 'sleep SEGUNDOS', desc: 'Se detiene los segundos indicados (acepta decimales).', ej: [['sleep 2', 'espera 2 segundos']] },
  clear: { nombre: 'clear - limpia la pantalla', sinopsis: 'clear', desc: 'Borra lo que se ve en la terminal (también Ctrl+L).' },
  whoami: { nombre: 'whoami - quién soy', sinopsis: 'whoami', desc: 'Muestra tu nombre de usuario.' },
  hostname: { nombre: 'hostname - nombre del servidor', sinopsis: 'hostname', desc: 'Muestra el nombre de la máquina donde estás.' },
  uname: { nombre: 'uname - información del sistema', sinopsis: 'uname [-a]', desc: 'Muestra el sistema operativo (-a: todo).' },
  id: { nombre: 'id - identidad del usuario', sinopsis: 'id [usuario]', desc: 'Muestra uid, gid y grupos.' },
  env: { nombre: 'env - variables de entorno', sinopsis: 'env', desc: 'Lista las variables exportadas (las que heredan los programas).' },
  export: { builtin: true, nombre: 'export - exporta variables', sinopsis: 'export NOMBRE[=valor] ...', desc: 'Marca variables para que los programas y scripts que lances las reciban.', ej: [['export CEDA_DIRBASE=/opt/ficticias', 'la verán los scripts hijos']] },
  unset: { builtin: true, nombre: 'unset - borra variables', sinopsis: 'unset [-f] nombre ...', desc: 'Elimina variables (o funciones con -f).' },
  declare: { builtin: true, nombre: 'declare - declara variables con atributos', sinopsis: 'declare [-a] [-A] [-i] [-r] [-x] [-n] [-p] nombre[=valor]', desc: 'Crea variables con atributos.', opc: [['-a', 'arreglo indexado'], ['-A', 'arreglo asociativo (clave → valor)'], ['-i', 'entero'], ['-r', 'solo lectura'], ['-x', 'exportada'], ['-n', 'referencia a otra variable (nameref)'], ['-p', 'muestra cómo está declarada']] },
  local: { builtin: true, nombre: 'local - variable local de una función', sinopsis: 'local [-a] nombre[=valor] ...', desc: 'Crea variables que solo existen dentro de la función actual.' },
  readonly: { builtin: true, nombre: 'readonly - variables de solo lectura', sinopsis: 'readonly nombre[=valor]', desc: 'Ya no se pueden cambiar ni borrar.' },
  source: { builtin: true, nombre: 'source (o .) - ejecuta un archivo en este shell', sinopsis: 'source archivo [args]   ó   . archivo', desc: 'Lee y ejecuta los comandos del archivo en el shell actual: las variables y funciones que defina se quedan. Así se cargan librerías.', ej: [['. ./mi_libreria.sh', 'carga las funciones de la librería']] },
  '.': { builtin: true, nombre: '. - igual que source', sinopsis: '. archivo [args]', desc: 'Ver source.' },
  exit: { builtin: true, nombre: 'exit - termina el shell o script', sinopsis: 'exit [N]', desc: 'Sale con el código N (0 = éxito). Sin N usa el código del último comando.' },
  return: { builtin: true, nombre: 'return - sale de una función', sinopsis: 'return [N]', desc: 'Termina la función con el código N.' },
  shift: { builtin: true, nombre: 'shift - recorre los argumentos', sinopsis: 'shift [N]', desc: 'Quita $1 y recorre los demás: $2 pasa a ser $1.' },
  set: { builtin: true, nombre: 'set - opciones del shell y argumentos', sinopsis: 'set [-euxo pipefail] [-- args]', desc: 'Activa opciones o cambia los argumentos posicionales.', opc: [['-e', 'sale al primer error'], ['-u', 'error si usas una variable no definida'], ['-x', 'muestra cada comando antes de ejecutarlo (depurar)'], ['-o pipefail', 'un pipe falla si falla cualquiera de sus partes'], ['-- a b', '$1=a, $2=b']] },
  trap: { builtin: true, nombre: 'trap - atrapa señales', sinopsis: "trap 'comandos' SEÑAL ...", desc: 'Ejecuta comandos cuando llega una señal (INT = Ctrl+C, HUP = se cerró la terminal, TERM = kill) o al salir (EXIT).', opc: [["trap '' INT", 'ignora Ctrl+C'], ['trap - INT', 'regresa al comportamiento normal'], ['trap -p', 'muestra los traps activos']], ej: [["trap 'echo adios' EXIT", 'al terminar imprime adios']] },
  kill: { builtin: true, nombre: 'kill - manda una señal a un proceso', sinopsis: 'kill [-SEÑAL] PID ...', desc: 'Por defecto manda TERM (15). kill -l lista las señales.', ej: [['kill 2405', 'termina el proceso 2405'], ['kill -INT 2405', 'como si le dieran Ctrl+C']] },
  test: { builtin: true, nombre: 'test / [ - evalúa condiciones', sinopsis: '[ expresión ]', desc: 'Versión clásica de [[ ]]. Necesita espacios: [ "$a" = "$b" ].', opc: [['-f ARCH', 'existe y es archivo'], ['-d DIR', 'existe y es carpeta'], ['-z TXT', 'texto vacío'], ['-n TXT', 'texto no vacío'], ['A -eq B', 'números iguales (también -ne -lt -le -gt -ge)'], ['A = B', 'textos iguales']] },
  '[': { builtin: true, nombre: '[ - igual que test', sinopsis: '[ expresión ]', desc: 'Ver test. El último argumento debe ser ].' },
  '[[': { builtin: true, nombre: '[[ - condición mejorada de bash', sinopsis: '[[ expresión ]]', desc: 'Compara textos, números, patrones y regex. Lleva espacios después de [[ y antes de ]].', opc: [['== PATRÓN', 'coincide con un comodín, ej. [[ $st == 2* ]]'], ['=~ REGEX', 'coincide con expresión regular'], ['-z / -n', 'vacío / no vacío'], ['-f / -d / -e', 'archivo / carpeta / existe'], ['&& || !', 'y, o, no']] },
  if: { builtin: true, nombre: 'if - decisiones', sinopsis: 'if COMANDO; then ...; elif ...; then ...; else ...; fi', desc: 'Ejecuta un bloque si el comando termina con código 0.' },
  for: { builtin: true, nombre: 'for - repite para cada elemento', sinopsis: 'for x in lista; do ...; done   |   for ((i=0; i<n; i++)); do ...; done', desc: 'Repite el bloque una vez por elemento.' },
  while: { builtin: true, nombre: 'while - repite mientras', sinopsis: 'while COMANDO; do ...; done', desc: 'Repite mientras el comando termine con código 0.' },
  until: { builtin: true, nombre: 'until - repite hasta que', sinopsis: 'until COMANDO; do ...; done', desc: 'Repite mientras el comando falle.' },
  case: { builtin: true, nombre: 'case - elige por patrón', sinopsis: 'case PALABRA in patrón1|patrón2) ... ;; *) ... ;; esac', desc: 'Compara la palabra con cada patrón y ejecuta el primero que coincide.' },
  type: { builtin: true, nombre: 'type - qué es un comando', sinopsis: 'type nombre', desc: 'Dice si es builtin, función, alias, palabra reservada o programa (y dónde está).' },
  command: { builtin: true, nombre: 'command - ejecuta saltándose funciones', sinopsis: 'command [-v] nombre [args]', desc: 'Ejecuta el comando real aunque exista una función o alias con ese nombre. Con -v dice dónde está.' },
  which: { nombre: 'which - dónde está un programa', sinopsis: 'which programa', desc: 'Busca el programa en las carpetas del PATH.' },
  man: { nombre: 'man - manual de un comando', sinopsis: 'man comando', desc: 'Muestra la página de ayuda (aquí, en español y corta).' },
  help: { builtin: true, nombre: 'help - ayuda de los builtins', sinopsis: 'help [builtin]', desc: 'Ayuda de los comandos internos de bash.' },
  history: { builtin: true, nombre: 'history - comandos anteriores', sinopsis: 'history [N]', desc: 'Lista los comandos que has escrito. También puedes usar las flechas ↑ ↓.' },
  nano: { nombre: 'nano - editor de texto', sinopsis: 'nano archivo', desc: 'Editor sencillo en la terminal. Ctrl+O guarda, Ctrl+X sale, Ctrl+K corta línea, Ctrl+U pega, Ctrl+W busca.' },
  bash: { nombre: 'bash - el shell', sinopsis: 'bash [-x] [script.sh [args]]', desc: 'Ejecuta un script (no necesita permiso de ejecución). Con -x muestra cada comando.' },
  basename: { nombre: 'basename - nombre sin ruta', sinopsis: 'basename RUTA [SUFIJO]', desc: 'Quita las carpetas de una ruta.', ej: [['basename /opt/a/b.sh .sh', 'b']] },
  dirname: { nombre: 'dirname - carpeta de una ruta', sinopsis: 'dirname RUTA', desc: 'Quita el último componente.', ej: [['dirname /opt/a/b.sh', '/opt/a']] },
  file: { nombre: 'file - tipo de archivo', sinopsis: 'file archivo', desc: 'Adivina qué tipo de archivo es (texto, script, carpeta, CRLF...).' },
  stat: { nombre: 'stat - detalles de un archivo', sinopsis: 'stat archivo', desc: 'Tamaño, permisos, dueño y fechas.' },
  find: { nombre: 'find - busca archivos', sinopsis: 'find [carpeta] [-name PATRÓN] [-type f|d]', desc: 'Recorre carpetas buscando archivos.', ej: [["find . -name '*.log'", 'todos los .log']] },
  ps: { nombre: 'ps - procesos', sinopsis: 'ps [-ef]', desc: 'Lista los procesos que están corriendo.' },
  ln: { nombre: 'ln - crea ligas', sinopsis: 'ln -s destino nombre', desc: 'Crea una liga simbólica (acceso directo).' },
  rev: { nombre: 'rev - invierte cada línea', sinopsis: 'rev [archivo]', desc: 'Escribe cada línea al revés.' },
  nl: { nombre: 'nl - numera líneas', sinopsis: 'nl [archivo]', desc: 'Numera las líneas que no están vacías.' },
  paste: { nombre: 'paste - une archivos lado a lado', sinopsis: 'paste [-d DELIM] [-s] archivo ...', desc: 'Une líneas de varios archivos.' },
  xargs: { nombre: 'xargs - convierte entrada en argumentos', sinopsis: 'xargs comando', desc: 'Toma palabras de la entrada y las pasa como argumentos al comando.' },
  du: { nombre: 'du - espacio usado', sinopsis: 'du [-sh] [ruta]', desc: 'Cuánto ocupa cada carpeta.' },
  df: { nombre: 'df - espacio en disco', sinopsis: 'df [-h]', desc: 'Espacio libre por disco.' },
  true: { builtin: true, nombre: 'true - siempre éxito', sinopsis: 'true', desc: 'No hace nada y termina con código 0.' },
  false: { builtin: true, nombre: 'false - siempre falla', sinopsis: 'false', desc: 'No hace nada y termina con código 1.' },
  ':': { builtin: true, nombre: ': - no hace nada', sinopsis: ':', desc: 'Igual que true. Se usa en while : (ciclo infinito).' },
  let: { builtin: true, nombre: 'let - aritmética', sinopsis: 'let "expr" ...', desc: 'Evalúa expresiones aritméticas. Igual que (( )).' },
  eval: { builtin: true, nombre: 'eval - ejecuta texto como comando', sinopsis: 'eval texto', desc: 'Une los argumentos y los ejecuta como comando. Úsalo con cuidado.' },
  alias: { builtin: true, nombre: 'alias - atajos de comandos', sinopsis: "alias nombre='comando'", desc: 'Crea un atajo.', ej: [["alias ll='ls -l'", 'll ahora hace ls -l']] },
  wait: { builtin: true, nombre: 'wait - espera procesos en segundo plano', sinopsis: 'wait [pid]', desc: 'Espera a que terminen los procesos lanzados con &.' },
  jobs: { builtin: true, nombre: 'jobs - trabajos en segundo plano', sinopsis: 'jobs', desc: 'Lista los procesos lanzados con &.' },
  mapfile: { builtin: true, nombre: 'mapfile - lee líneas a un arreglo', sinopsis: 'mapfile -t arreglo < archivo', desc: 'Cada línea queda en un elemento del arreglo.' },
  getopts: { builtin: true, nombre: 'getopts - procesa opciones -x', sinopsis: 'getopts "ab:" opcion', desc: 'Ayuda a leer opciones como -a o -b valor en un script.' },
  vi: { nombre: 'vi - editor', sinopsis: 'vi archivo', desc: 'Aquí usamos nano, que es más amable.' },
  sed: { nombre: 'sed - edita texto en flujo', sinopsis: "sed [-n] [-E] [-i] 'script' [archivo]", desc: 'Aplica comandos de edición a cada línea (se ve a fondo en la unidad 27).', opc: [['s/a/b/', 'cambia a por b (la primera vez)'], ['s/a/b/g', 'todas las veces'], ['-n + p', 'solo imprime lo que pidas'], ['-i', 'modifica el archivo'], ['d', 'borra la línea']] },
  awk: { nombre: 'awk - procesa columnas', sinopsis: "awk [-F SEP] [-v var=val] 'programa' [archivo]", desc: 'Lenguaje para trabajar con campos ($1, $2, ..., $NF). Se ve a fondo en las unidades 25 y 26.', ej: [["awk -F'|' '{print $1}' equipos.txt", 'primera columna']] },
  ping: { nombre: 'ping - prueba la red', sinopsis: 'ping [-c N] [-w SEG] host', desc: 'Manda paquetes ICMP y mide si el equipo responde. Código 0 si respondió.', opc: [['-c N', 'manda N paquetes y termina'], ['-w N', 'máximo N segundos'], ['-q', 'solo el resumen']] },
};

export function manText(name: string): string | null {
  const d = D[name];
  if (!d) return null;
  const B = (s: string) => `\x1b[1m${s}\x1b[0m`;
  let s = `${B(name.toUpperCase())}(1)                Manual de Conchita Shell                ${B(name.toUpperCase())}(1)\n\n`;
  s += `${B('NOMBRE')}\n       ${d.nombre}\n\n${B('SINOPSIS')}\n       ${d.sinopsis}\n\n${B('DESCRIPCIÓN')}\n       ${d.desc}\n`;
  if (d.opc?.length) {
    s += `\n${B('OPCIONES MÁS USADAS')}\n`;
    for (const [o, t] of d.opc) s += `       ${B(o)}\n              ${t}\n`;
  }
  if (d.ej?.length) {
    s += `\n${B('EJEMPLOS')}\n`;
    for (const [c, t] of d.ej) s += `       ${c}\n              ${t}\n`;
  }
  return s + '\n';
}

export function helpText(name: string): string | null {
  const d = D[name];
  if (!d || !d.builtin) return null;
  let s = `${name}: ${d.sinopsis}\n    ${d.nombre}\n\n    ${d.desc}\n`;
  if (d.opc?.length) {
    s += '\n    Opciones:\n';
    for (const [o, t] of d.opc) s += `      ${o.padEnd(14)} ${t}\n`;
  }
  if (d.ej?.length) {
    s += '\n    Ejemplos:\n';
    for (const [c, t] of d.ej) s += `      ${c}\n          → ${t}\n`;
  }
  return s;
}

export const HELP_LIST =
  'GNU bash, versión 5.2.21(1)-release (simulada por Conchita Shell)\n' +
  'Estos comandos son internos del shell. Escribe `help nombre` para saber más.\n' +
  'Para los demás comandos usa `man nombre`.\n\n' +
  Object.entries(D)
    .filter(([, d]) => d.builtin)
    .map(([k, d]) => ` ${k.padEnd(10)} ${d.sinopsis}`)
    .join('\n') +
  '\n';

export function hasMan(name: string): boolean {
  return !!D[name];
}
