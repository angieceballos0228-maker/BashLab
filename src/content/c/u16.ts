// Sección C · Unidad 16: Leer archivos línea por línea
import { concepto, om, vf, qi, comp, ord, err, trad, mem, emp, tarea, script, leer, leccion, archivo, salida, usa } from '../dsl';
import type { Unidad } from '../../engine/types';

/** Uniformes pendientes, con el formato de «unload» (cada fila termina en |). Datos ficticios. */
const UNIFORMES = `cat > practicas/uniformes.txt <<'FIN'
1201|Ana López|Camisa M|2026-11-03|
1207|Luis Pérez|Pantalón 32|2026-11-04|

1215|Sofía Ruiz|Chaleco S|2026-11-06|
FIN`;

/** Lista de equipos con comentarios y líneas vacías. */
const EQUIPOS = `cat > practicas/equipos.txt <<'FIN'
# IP|Equipo
10.15.3.10|Servidor

10.15.3.21|Caja 1
# la caja 2 está en reparación
10.15.3.23|Caja 3
FIN`;

export const U16: Unidad = {
  id: 'u16',
  seccion: 'C',
  titulo: 'Leer archivos línea por línea',
  descripcion: 'El ciclo que más vas a ver en los scripts de soporte.',
  yaEntiendes: {
    titulo: 'Ya entiendes esto (de uniformes_pendientes.sh)',
    codigo: "while IFS='|' read -r empleado nombre producto recepcion _; do\n    [[ -z $empleado ]] && continue\n    echo \"$empleado|$nombre|$producto|$recepcion\"\ndone <<< \"$salida\"",
    explicacion:
      'Recorre lo que devolvió la consulta, línea por línea. `IFS=\'|\'` separa por barras, `read -r` reparte los campos en variables con nombre, y `_` recoge lo que sobra (cada fila del «unload» termina en |). Si la línea viene vacía, `continue` la salta. Y `<<< "$salida"` le da a while el texto guardado en una variable. ¡Así arma el script real su tabla de uniformes pendientes!',
  },
  lecciones: [
    leccion('u16-l1', 'while read: línea por línea', [], [
      concepto(
        'La receta',
        'Para recorrer un archivo **línea por línea**:\n\n```\nwhile IFS= read -r linea; do\n    echo "Línea: $linea"\ndone < archivo.txt\n```\n\n• `< archivo.txt` (al final, después de done) le da el archivo al ciclo.\n• `read -r linea` lee una línea por vuelta; cuando se acaba el archivo, falla y el ciclo termina.\n• `IFS=` evita que se borren los espacios del principio y del final.',
      ),
      qi('while IFS= read -r linea; do\n    echo "> $linea"\ndone < notas.txt', 'Una vuelta por línea.'),
      vf('`for linea in $(cat archivo)` recorre el archivo línea por línea.', false, '¡Trampa común! Así se parte por palabras, no por líneas: «Las Palmas» serían dos vueltas. Usa while read.'),
      qi('n=0\nwhile IFS= read -r l; do\n    ((n++))\ndone < sucursales.txt\necho "Leí $n líneas"', 'Un contador dentro del ciclo.'),
      ord('Ordena.', ['while IFS= read -r linea; do', '    echo "$linea"', 'done < sucursales.txt'], 'El archivo entra por el done.'),
      err('¿Qué línea está mal?', 'while IFS= read -r l; do\n    echo "$l"\ndone > notas.txt', 3, 'Con > se escribe en el archivo (¡y se borra lo que tenía!). Para leer va <.', { correccion: ['done < notas.txt'] }),
      script(
        'Escribe un script que lea sucursales.txt línea por línea e imprima cada una con un guion adelante: `- 1001 Centro`.',
        '#!/bin/bash\nwhile IFS= read -r linea; do\n    echo "- $linea"\ndone < sucursales.txt\n',
        'La receta básica.',
        { archivoScript: 'lista.sh', debeUsar: ['while', 'cmd:read', 'redir:<'] },
      ),
      emp('Une.', [['IFS=', 'Conserva espacios de las orillas'], ['read -r', 'Lee una línea tal cual'], ['done < f', 'El archivo entra al ciclo'], ['while', 'Repite mientras read pueda leer']], 'Las piezas de la receta.'),
      leer('while IFS= read -r l; do\n    echo "${l}!"\ndone < sucursales.txt', '¿Cuántas líneas imprime?', ['1', '12', '24', 'Ninguna'], 1, 'Una por cada sucursal.'),
      comp('Completa la receta.', 'while IFS= read ___ linea; do\n    echo "$linea"\ndone ___ notas.txt', [['-r'], ['<']], ['-r', '<', '-p', '>', '|'], 'read -r y <.'),
      mem('Con while read, muestra cada línea de notas.txt.', 'while IFS= read -r l; do echo "$l"; done < notas.txt', 'La receta en una línea.', { debeUsar: ['while', 'cmd:read'] }),
    ]),
    leccion('u16-l2', "Columnas con IFS='|'", ['herestring', 'redir:<<<'], [
      concepto(
        'Separar campos',
        '`IFS` dice qué carácter separa los campos. Con `IFS=\'|\'` y varias variables, read reparte cada columna:\n\n```\nwhile IFS=\'|\' read -r ip equipo; do\n    echo "$equipo tiene la IP $ip"\ndone < practicas/equipos.txt\n```\n\nPoner `IFS=...` justo antes de read lo cambia **solo para ese read**.',
      ),
      qi("IFS='|' read -r ip equipo <<< '10.15.3.21|Caja 1'\necho \"$equipo => $ip\"", 'Separó por la barra. `<<<` le da a read un texto como si fuera una línea de archivo (lo verás a fondo en la lección 4).', { enunciado: '¿Qué imprime? (<<< le pasa ese texto a read)' }),
      script(
        'Escribe un script que lea practicas/equipos.txt (formato IP|Equipo) y muestre `Equipo: IP` por línea. Todavía no te preocupes por comentarios ni vacías.',
        "#!/bin/bash\nwhile IFS='|' read -r ip equipo; do\n    echo \"$equipo: $ip\"\ndone < practicas/equipos.txt\n",
        'Dos columnas, dos variables.',
        { archivoScript: 'equipos.sh', debeUsar: ['while', 'cmd:read'], setup: "printf '10.15.3.10|Servidor\\n10.15.3.21|Caja 1\\n10.15.3.23|Caja 3\\n' > practicas/equipos.txt" },
      ),
      concepto(
        'La variable basura: _',
        'Si una línea tiene más columnas de las que te importan, la **última variable se queda con todo lo que sobra**. Para no ensuciar tus datos, se pone una variable extra llamada `_` (guion bajo) que recoge el resto:\n\n`IFS=\'|\' read -r empleado nombre producto recepcion _`\n\nEn los archivos de «unload», cada fila **termina en |**, así que sin `_` la última columna quedaría con una barra pegada.',
      ),
      leer("IFS='|' read -r a b <<< 'x|y|z|'", '¿Qué guarda b?', ['y', 'y|z|', 'z', 'y|z'], 1, 'La última variable se lleva el resto. Por eso existe _.'),
      leer("IFS='|' read -r a b _ <<< 'x|y|z|'", '¿Qué guarda b ahora?', ['y', 'y|z|', 'z', 'Nada'], 0, '_ se quedó con lo sobrante.'),
      script(
        'Lee practicas/uniformes.txt (empleado|nombre|producto|recepcion|) y muestra `NOMBRE: PRODUCTO` por línea. Usa `_` para lo que sobra. (Tiene una línea vacía: por ahora saldrá como `: `.)',
        "#!/bin/bash\nwhile IFS='|' read -r empleado nombre producto recepcion _; do\n    echo \"$nombre: $producto\"\ndone < practicas/uniformes.txt\n",
        'En la siguiente lección quitas esa línea vacía.',
        { archivoScript: 'uniformes.sh', debeUsar: ['while', 'cmd:read'], setup: UNIFORMES },
      ),
      vf("`IFS=',' read -r a b` sirve para archivos CSV sencillos.", true, 'Mismo truco con comas. (Ojo: si un campo trae comas adentro, ya no basta.)'),
      emp('Une.', [["IFS='|'", 'Separar por barras'], ["IFS=','", 'Separar por comas'], ['_', 'Recoge lo que sobra'], ['IFS=', 'No separar (línea completa)']], 'IFS.'),
      script(
        'Escribe un script que lea tickets.csv con `IFS=,` y muestre solo `FOLIO ESTATUS` (columnas 1 y 4) de cada línea, incluyendo el encabezado.',
        '#!/bin/bash\nwhile IFS=, read -r folio suc cat estatus _; do\n    echo "$folio $estatus"\ndone < tickets.csv\n',
        'Una variable por columna que te interesa, y _ para el resto.',
        { archivoScript: 'folios.sh', debeUsar: ['while', 'cmd:read'] },
      ),
      comp('Completa para separar por barras.', "while ___'|' read -r ip nombre; do", ['IFS='], ['IFS=', 'FS=', 'SEP=', '-d'], 'IFS.'),
    ]),
    leccion('u16-l3', 'Saltar vacías y comentarios', [], [
      concepto(
        'Limpiar mientras lees',
        'Los archivos reales traen **líneas vacías** y **comentarios**. Con continue los saltas:\n\n```\nwhile IFS=\'|\' read -r ip equipo; do\n    [[ -z $ip ]] && continue          # vacía\n    [[ $ip == \\#* ]] && continue      # comentario\n    echo "$equipo: $ip"\ndone < practicas/equipos.txt\n```\n\nEl `#` del patrón va escapado (`\\#`) para que bash no lo tome como el inicio de un comentario.',
      ),
      script(
        'Muestra `Equipo: IP` de practicas/equipos.txt saltando las líneas vacías y las que empiezan con #.',
        "#!/bin/bash\nwhile IFS='|' read -r ip equipo; do\n    [[ -z $ip ]] && continue\n    [[ $ip == \\#* ]] && continue\n    echo \"$equipo: $ip\"\ndone < practicas/equipos.txt\n",
        'Dos continue y listo.',
        { archivoScript: 'equipos.sh', debeUsar: ['while', 'cmd:continue'], setup: EQUIPOS },
      ),
      script(
        'Muestra `NOMBRE: PRODUCTO` de practicas/uniformes.txt, ahora saltando la línea vacía (si `empleado` está vacío).',
        "#!/bin/bash\nwhile IFS='|' read -r empleado nombre producto recepcion _; do\n    [[ -z $empleado ]] && continue\n    echo \"$nombre: $producto\"\ndone < practicas/uniformes.txt\n",
        '¡Esta es la línea exacta del script real!',
        { archivoScript: 'uniformes.sh', debeUsar: ['while', 'cmd:continue'], setup: UNIFORMES },
      ),
      qi('n=0\nwhile IFS= read -r l; do\n    [[ -z $l ]] && continue\n    ((n++))\ndone < equipos.txt\necho $n', 'Cuenta las líneas que no están vacías (los comentarios sí cuentan aquí).'),
      vf('`[[ $l == #* ]]` (sin \\) funciona para detectar comentarios.', false, 'Sin escapar, bash toma el # como inicio de comentario y la línea queda incompleta.'),
      script(
        'Cuenta cuántos equipos (líneas que no son vacías ni comentario) hay en practicas/equipos.txt e imprime `Equipos: N`.',
        "#!/bin/bash\nn=0\nwhile IFS='|' read -r ip equipo; do\n    [[ -z $ip || $ip == \\#* ]] && continue\n    ((n++))\ndone < practicas/equipos.txt\necho \"Equipos: $n\"\n",
        'Las dos condiciones juntas con ||.',
        { archivoScript: 'cuenta.sh', debeUsar: ['while', 'arithcmd'], setup: EQUIPOS },
      ),
      err('¿Qué línea deja pasar las líneas vacías?', "while IFS='|' read -r ip eq; do\n    [[ -n $ip ]] && continue\n    echo \"$eq\"\ndone < practicas/equipos.txt", 2, '-n es «no vacía»: así se salta las buenas y deja las vacías. Va -z.', { correccion: ['    [[ -z $ip ]] && continue', '[[ -z $ip ]] && continue'] }),
      emp('Une.', [['[[ -z $x ]] && continue', 'Salta vacías'], ['[[ $x == \\#* ]] && continue', 'Salta comentarios'], ['((n++))', 'Cuenta'], ['done < f', 'Lee el archivo']], 'Limpieza.'),
      om('En una línea vacía con `IFS=\'|\' read -r ip eq`, ¿qué vale ip?', ['|', 'Vacío', 'La línea anterior', 'Un error'], 1, 'No hay nada que repartir.'),
      tarea('Muestra las líneas de equipos.txt (el de tu carpeta) que no son comentarios ni vacías, usando while read y continue.', [usa('while'), usa('cmd:continue'), salida({ contiene: '10.15.3.41|Verificador' })], "while IFS= read -r l; do [[ -z $l || $l == \\#* ]] && continue; echo \"$l\"; done < equipos.txt", 'Lo mismo que grep -v, pero con un ciclo (que te deja hacer más cosas con cada línea).'),
    ]),
    leccion('u16-l4', 'Here-string <<< y archivos de Windows', [], [
      concepto(
        '<<<: un texto como entrada',
        '`<<<` (here-string) le da a un comando **un texto** como si fuera un archivo:\n\n`read -r a b <<< "uno dos"`\n\nCon un ciclo, sirve para recorrer lo que tienes guardado en una variable:\n\n```\nwhile IFS=\'|\' read -r ip eq; do\n    echo "$eq"\ndone <<< "$lista"\n```',
      ),
      qi('read -r a b <<< "1003 Las Palmas"\necho "$b ($a)"', 'El texto entró a read como si fuera una línea de un archivo.'),
      qi('lista=$(grep -v "^#" equipos.txt | head -n 2)\nwhile IFS="|" read -r ip eq; do\n    echo "$eq"\ndone <<< "$lista"', 'Primero se guarda en la variable y luego el ciclo la recorre.'),
      vf('`<<< "$var"` le pasa a un comando el contenido de la variable.', true, 'Sin crear un archivo temporal.'),
      script(
        'Guarda en `datos` la salida de `grep Abierto tickets.csv` y recórrela con while + `<<<` imprimiendo solo el folio de cada ticket.',
        '#!/bin/bash\ndatos=$(grep Abierto tickets.csv)\nwhile IFS=, read -r folio _; do\n    echo "$folio"\ndone <<< "$datos"\n',
        'Así trabajan los scripts reales: consultan, guardan en una variable y luego recorren.',
        { archivoScript: 'abiertos.sh', debeUsar: ['while', 'herestring', 'cmdsubst'] },
      ),
      concepto(
        'Archivos de Windows: CRLF',
        'Los archivos hechos en Windows terminan cada línea con **\\r\\n** (CRLF) en vez de solo \\n. Ese `\\r` invisible arruina comparaciones: `"Caja 1\\r"` no es igual a `"Caja 1"`.\n\n• Para verlo: `cat -A archivo` (aparece `^M` al final).\n• Para quitarlo: `tr -d \'\\r\' < archivo > limpio.txt`\n\n(En la Sección E verás otra forma con sed: `sed -i \'s/\\r$//\' archivo`.)',
      ),
      tarea('Mira el archivo windows.txt con `cat -A` y fíjate en el final de cada línea.', [salida({ contiene: '^M$' })], 'cat -A windows.txt', 'Ese ^M es el \\r de Windows.'),
      tarea("Quita los \\r de windows.txt con tr y guarda el resultado en practicas/limpio.txt.", [archivo('practicas/limpio.txt', { contiene: 'Archivo copiado desde Windows\n' })], "tr -d '\\r' < windows.txt > practicas/limpio.txt", 'tr -d borra los caracteres que le digas.'),
      om('Un script lee un archivo de Windows y `[[ $l == "Caja 1" ]]` nunca se cumple. ¿Por qué?', ['Por las mayúsculas', 'Cada línea trae un \\r invisible al final', 'Falta IFS', 'Porque read no lee archivos de Windows'], 1, 'La línea es «Caja 1\\r».'),
      emp('Une.', [['<<<', 'Texto como entrada'], ['\\r\\n', 'Fin de línea de Windows'], ['cat -A', 'Ver caracteres invisibles'], ["tr -d '\\r'", 'Quitar los \\r']], 'Repaso.'),
      comp('Completa para recorrer la variable.', 'while IFS= read -r l; do\n    echo "$l"\ndone ___ "$texto"', ['<<<'], ['<<<', '<', '<<', '|'], 'here-string.'),
    ]),
    leccion(
      'u16-examen',
      'Examen de la unidad',
      [],
      [
        qi("IFS='|' read -r a b c <<< '1|2|3'\necho \"$c-$a\"", 'Reparte por barras.'),
        om('¿Cuál recorre un archivo línea por línea correctamente?', ['for l in $(cat f)', 'while IFS= read -r l; do …; done < f', 'while read f; do …; done', 'cat f | for l'], 1, 'La receta de while read.'),
        vf('En `read -r a b _`, la variable _ recoge lo que sobra.', true, 'Es la variable basura.'),
        script('Lee practicas/uniformes.txt, salta vacías, y al final imprime `Pendientes: N`.', "#!/bin/bash\nn=0\nwhile IFS='|' read -r empleado nombre producto recepcion _; do\n    [[ -z $empleado ]] && continue\n    ((n++))\ndone < practicas/uniformes.txt\necho \"Pendientes: $n\"\n", 'Contador + continue.', { archivoScript: 'pendientes.sh', debeUsar: ['while', 'cmd:continue'], setup: UNIFORMES }),
        err('¿Qué línea arruina el archivo?', "while IFS= read -r l; do\n    echo \"$l\"\ndone > equipos.txt", 3, 'Con > se vacía equipos.txt. Para leer va <.', { correccion: ['done < equipos.txt'] }),
        script('Escribe un script que lea tickets.csv (sin el encabezado: salta la línea si el folio es `folio`) y muestre los folios de la sucursal 1003.', '#!/bin/bash\nwhile IFS=, read -r folio suc _; do\n    [[ $folio == folio ]] && continue\n    [[ $suc == 1003 ]] && echo "$folio"\ndone < tickets.csv\n', 'continue para el encabezado y una condición para filtrar.', { archivoScript: 'suc1003.sh', debeUsar: ['while', 'cmd:read'] }),
        emp('Une.', [['IFS=', 'Línea completa'], ["IFS='|'", 'Columnas por barra'], ['<<<', 'Desde una variable'], ['< f', 'Desde un archivo']], 'Repaso.'),
        leer("while IFS='|' read -r ip eq; do\n    [[ $ip == \\#* ]] && continue\n    echo \"$eq\"\ndone < equipos.txt", '¿Qué hace?', ['Imprime las IPs', 'Imprime los nombres de equipo, sin comentarios (las vacías salen como líneas en blanco)', 'Imprime solo los comentarios', 'Nada'], 1, 'Solo salta comentarios; para las vacías faltaría [[ -z $ip ]].'),
        tarea('Cuenta con while read cuántas líneas tiene tickets.csv e imprime solo el número.', [usa('while'), salida({ igual: '11' })], 'n=0; while IFS= read -r l; do ((n++)); done < tickets.csv; echo $n', 'Igual que wc -l, pero con un ciclo.'),
        mem("Con <<<, haz que read guarde 'root' en usr y '1003' en suc a partir del texto \"root 1003\", y luego imprime usr@sucSUC.ff.", 'read -r usr suc <<< "root 1003"\necho "$usr@suc$suc.ff"', 'read con here-string.', { debeUsar: ['herestring'] }),
        comp('Completa para que la última columna no quede con la | final.', "IFS='|' read -r emp nom prod rec ___", ['_'], ['_', '-', '...', '$_'], 'La variable basura.'),
      ],
      true,
    ),
  ],
};
