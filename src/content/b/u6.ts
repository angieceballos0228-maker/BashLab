// Sección B · Unidad 6: Mi primer script
import { concepto, om, vf, qi, comp, ord, err, trad, mem, emp, tarea, script, leer, leccion, archivo, salida, usa } from '../dsl';
import type { Unidad } from '../../engine/types';

/** Deja listo practicas/hola.sh (sin permiso de ejecución). */
const HOLA = `cat > practicas/hola.sh <<'FIN'
#!/bin/bash
# Saluda y dice dónde estás
echo "Hola, soy un script"
pwd
FIN`;

export const U6: Unidad = {
  id: 'u6',
  seccion: 'B',
  titulo: 'Mi primer script',
  descripcion: 'Guardar comandos en un archivo y ejecutarlo.',
  lecciones: [
    leccion('u6-l1', '¿Qué es un script?', ['cmd:bash'], [
      concepto(
        'Un script es una lista de comandos',
        'Hasta ahora escribiste los comandos uno por uno. Un **script** es un archivo de texto con varios comandos, uno por línea. Cuando lo ejecutas, bash los corre **en orden, de arriba hacia abajo**, como si los escribieras tú.\n\nLos scripts de soporte que usas en el trabajo son exactamente eso: comandos que alguien guardó para no teclearlos cada vez.',
        { codigo: 'echo "Revisando..."\ndate\nwhoami' },
      ),
      concepto('Ya tienes uno', 'En tu carpeta `scripts` hay un script llamado `hola.sh`. Por costumbre, los scripts terminan en **.sh**, aunque a bash no le importa el nombre.'),
      tarea('Mira qué tiene adentro: `cat scripts/hola.sh`', [usa('cmd:cat'), salida({ contiene: 'Hola desde un script' })], 'cat scripts/hola.sh', 'Es texto normal: tres líneas. La de `echo` es la que hace algo visible.'),
      concepto('Ejecutar con bash', 'La forma más sencilla de ejecutar un script es darle el archivo a bash:\n\n`bash scripts/hola.sh`\n\nbash lee el archivo y corre cada línea.'),
      tarea('Ejecuta el script con `bash scripts/hola.sh`.', [usa('cmd:bash'), salida({ contiene: 'Hola desde un script' })], 'bash scripts/hola.sh', 'bash corrió las líneas del archivo. Las que empiezan con # no hacen nada (ya verás por qué).'),
      vf('Un script corre sus líneas en desorden, según le convenga a bash.', false, 'Siempre en orden, de arriba hacia abajo (más adelante aprenderás a hacer decisiones y repeticiones).'),
      om('¿Qué es un script?', ['Un programa que hay que compilar', 'Un archivo de texto con comandos', 'Un tipo especial de carpeta', 'Un comando de Windows'], 1, 'Texto con comandos; bash lo lee y los ejecuta.'),
      qi('bash scripts/hola.sh', 'Solo `echo` imprime algo. Las otras dos líneas son especiales y bash no las muestra.'),
      emp('Une.', [['scripts/hola.sh', 'El archivo del script'], ['bash', 'Quien lo ejecuta'], ['.sh', 'Terminación por costumbre'], ['cat', 'Para ver lo que tiene']], 'Las piezas de un script.'),
      trad('Ejecuta con bash el script saludo.sh que está en la carpeta scripts.', 'bash scripts/saludo.sh', 'bash + la ruta del archivo.', { debeUsar: ['cmd:bash'] }),
      vf('Para que un script funcione, su nombre debe terminar en .sh.', false, 'Es una costumbre útil para reconocerlos, pero bash ejecuta el archivo aunque se llame de otra forma.'),
    ]),
    leccion('u6-l2', 'Crear un script con nano', [], [
      concepto('Tu propio script', 'Para crear un script solo necesitas un editor. Con `nano practicas/hola.sh` abres (o creas) el archivo, escribes los comandos, guardas con **Ctrl+O** y sales con **Ctrl+X**.'),
      tarea(
        'Crea con nano el archivo `practicas/hola.sh` con estas dos líneas y guárdalo:\n\n`echo "Hola, soy un script"`\n`pwd`',
        [archivo('practicas/hola.sh', { contiene: 'echo "Hola, soy un script"' }), archivo('practicas/hola.sh', { contiene: 'pwd' })],
        'nano practicas/hola.sh',
        '¡Listo! Ese archivo ya es un script.',
        { solucionEditor: { ruta: 'practicas/hola.sh', texto: 'echo "Hola, soy un script"\npwd\n' } },
      ),
      tarea('Ahora ejecútalo: `bash practicas/hola.sh`', [usa('cmd:bash'), salida({ contiene: 'Hola, soy un script' }), salida({ contiene: '/home/angie' })], 'bash practicas/hola.sh', 'Primero el saludo, luego la carpeta donde estás.', { setup: HOLA }),
      vf('Si cambias el archivo con nano y lo vuelves a ejecutar, corre la versión nueva.', true, 'bash lee el archivo cada vez que lo ejecutas.'),
      ord('Ordena los pasos para crear y probar un script.', ['nano practicas/reporte.sh', 'Escribir los comandos', 'Ctrl+O y Enter para guardar', 'Ctrl+X para salir', 'bash practicas/reporte.sh'], 'Editar, guardar, salir y ejecutar.'),
      qi('echo "Inicio"\necho "Sucursal 1003"\necho "Fin"', 'Las tres líneas se ejecutan en orden.', { enunciado: '¿Qué imprime este script?' }),
      om('En nano, ¿qué combinación guarda el archivo?', ['Ctrl+X', 'Ctrl+O', 'Ctrl+S', 'Ctrl+G'], 1, 'O de «Output»: escribir el archivo. Ctrl+X sale.'),
      script(
        'Escribe un script que muestre tu usuario (whoami) y después el nombre del servidor (hostname).',
        '#!/bin/bash\nwhoami\nhostname\n',
        'Dos comandos, uno por línea.',
        { archivoScript: 'quien.sh', debeUsar: ['cmd:whoami', 'cmd:hostname'] },
      ),
      leer('echo "uno"\necho "dos"\necho "tres"', '¿Qué línea imprime primero este script?', ['tres', 'uno', 'dos', 'Las tres a la vez'], 1, 'De arriba hacia abajo.'),
      script(
        'Escribe un script que cuente cuántas sucursales hay en sucursales.txt y luego muestre la primera.',
        '#!/bin/bash\nwc -l < sucursales.txt\nhead -n 1 sucursales.txt\n',
        'Cualquier comando que ya sabes funciona igual dentro de un script.',
        { archivoScript: 'sucursales.sh', debeUsar: ['cmd:head'] },
      ),
      vf('Dentro de un script puedes usar tuberías y redirecciones igual que en la terminal.', true, 'Un script es lo mismo que teclear: todo lo que aprendiste en la Sección A funciona.'),
    ]),
    leccion('u6-l3', 'Shebang y comentarios', [], [
      concepto(
        'El shebang: #!/bin/bash',
        'La primera línea de casi todos los scripts es:\n\n`#!/bin/bash`\n\nSe llama **shebang** (por *#* «sharp» y *!* «bang»). Le dice al sistema con qué programa ejecutar el archivo: con **/bin/bash**. Debe ir **en la primera línea**, sin espacios antes.',
        { codigo: '#!/bin/bash\necho "Hola"' },
      ),
      concepto(
        'Comentarios',
        'Todo lo que va después de `#` es un **comentario**: bash lo ignora. Sirven para explicar qué hace el script, para quien lo lea después (¡incluida tú en tres meses!).\n\nEl shebang empieza con #, pero es especial porque va en la primera línea y sigue un `!`.',
        { codigo: '#!/bin/bash\n# Revisa los tickets abiertos\ngrep Abierto tickets.csv   # solo los abiertos' },
      ),
      qi('#!/bin/bash\n# Esto no se imprime\necho "Esto sí"   # esto tampoco', 'Los comentarios no se ejecutan, ni siquiera al final de una línea.', { enunciado: '¿Qué imprime este script?' }),
      om('¿Dónde va el shebang?', ['En cualquier línea', 'En la primera línea', 'En la última línea', 'Después de los comentarios'], 1, 'Solo funciona si es lo primerísimo del archivo.'),
      vf('`#!/bin/bash` es un comentario que bash ignora.', false, 'Para bash sí es un comentario, pero el sistema lo lee para saber qué programa usar al ejecutar el archivo directamente (./script.sh).'),
      err('¿Qué línea está mal en este script?', '#!bin/bash\n# Mi script de reporte\necho "Reporte"\ndate', 1, 'Falta la diagonal: la ruta de bash es /bin/bash, así que el shebang es #!/bin/bash.', { correccion: ['#!/bin/bash'] }),
      emp('Une.', [['#!/bin/bash', 'Shebang'], ['# texto', 'Comentario'], ['echo "x"', 'Comando'], ['.sh', 'Terminación']], 'Las partes de un script.'),
      comp('Completa la primera línea del script.', '___\necho "Hola"', [['#!/bin/bash']], ['#!/bin/bash', '#bash', '!#/bin/bash', '/bin/bash'], 'Gato, signo de admiración y la ruta de bash.'),
      script(
        'Escribe un script con shebang, un comentario que explique qué hace, y que muestre los tickets abiertos de tickets.csv.',
        '#!/bin/bash\n# Muestra los tickets abiertos\ngrep Abierto tickets.csv\n',
        'Shebang, comentario y comando: la forma de casi todos los scripts.',
        { archivoScript: 'abiertos.sh', debeUsar: ['cmd:grep'] },
      ),
      leer('#!/bin/bash\n# echo "uno"\necho "dos"\n#echo "tres"', '¿Qué imprime?', ['uno dos tres', 'dos', 'uno tres', 'Nada'], 1, 'Solo la línea sin # se ejecuta.'),
      vf('Un buen comentario explica *para qué* sirve el código, no lo repite.', true, '«# Revisa tickets abiertos» ayuda más que «# usa grep».'),
    ]),
    leccion('u6-l4', 'Ejecutar con ./ y chmod +x', ['cmd:chmod', 'ruta'], [
      concepto(
        'Ejecutar el archivo directamente',
        'Otra forma de ejecutar un script es escribir su **ruta**: `./hola.sh` (el `./` significa «en esta carpeta»).\n\nAsí el sistema lee el shebang y usa bash. Pero primero el archivo necesita **permiso de ejecución**.',
      ),
      concepto(
        'Permission denied',
        'Si el archivo no tiene permiso de ejecución verás:\n\n`bash: ./hola.sh: Permission denied`\n\nNo es que no tengas acceso: es que el archivo todavía no está marcado como «ejecutable». Con `bash hola.sh` no hace falta el permiso, porque quien se ejecuta es bash.',
      ),
      tarea('Entra a `practicas` e intenta ejecutar `./hola.sh`. Fíjate en el error.', [salida({ contiene: 'Permission denied' })], 'cd practicas\n./hola.sh', 'El archivo existe, pero no tiene permiso de ejecución.', { setup: HOLA }),
      concepto('chmod +x', '`chmod +x archivo` le agrega el permiso de ejecución (x = *execute*). Solo se hace una vez. En `ls -l` lo verás como una **x** en los permisos: `-rwxr-xr-x`.'),
      tarea('En `practicas`, dale permiso con `chmod +x hola.sh` y ejecútalo con `./hola.sh`.', [usa('cmd:chmod'), usa('ruta'), salida({ contiene: 'Hola, soy un script' }), archivo('practicas/hola.sh', { ejecutable: true })], 'cd practicas\nchmod +x hola.sh\n./hola.sh', '¡Ahora sí! El sistema leyó el shebang y usó bash.', { setup: HOLA }),
      om('¿Qué hace `chmod +x reporte.sh`?', ['Borra el archivo', 'Le da permiso de ejecución', 'Lo abre en nano', 'Lo ejecuta'], 1, 'Solo cambia los permisos; ejecutarlo es otro paso.'),
      vf('`bash script.sh` funciona aunque el archivo no tenga permiso de ejecución.', true, 'bash solo necesita poder leerlo.'),
      emp('Une cada forma de ejecutar con lo que necesita.', [['bash script.sh', 'Solo permiso de lectura'], ['./script.sh', 'Permiso de ejecución (chmod +x)'], ['script.sh (sin ./)', 'Que esté en una carpeta del PATH']], 'Sin ./, bash busca el comando en las carpetas del sistema, no en la tuya.'),
      qi('ls -l scripts/saludo.sh | cut -c1-10', 'La x indica que saludo.sh ya es ejecutable.'),
      err('¿Qué línea va a dar «Permission denied»?', 'cd practicas\nnano nuevo.sh\n./nuevo.sh\nchmod +x nuevo.sh', 3, 'Se intenta ejecutar antes de darle permiso: el chmod tenía que ir antes.', { correccion: ['chmod +x nuevo.sh'] }),
      ord('Ordena: crear un script y ejecutarlo con ./', ['cd practicas', 'nano prueba.sh', 'chmod +x prueba.sh', './prueba.sh'], 'Crear, dar permiso y ejecutar.'),
      trad('Dale permiso de ejecución a scripts/hola.sh.', 'chmod +x scripts/hola.sh', 'chmod +x y la ruta.', { checks: [archivo('scripts/hola.sh', { ejecutable: true })] }),
      om('Escribes `hola.sh` (sin ./) y sale `command not found`. ¿Por qué?', ['Falta el shebang', 'Sin ./, bash no busca en la carpeta actual', 'Falta chmod', 'El archivo está vacío'], 1, 'Por seguridad, bash solo busca comandos en las carpetas del PATH; la carpeta actual no está ahí.'),
    ]),
    leccion(
      'u6-examen',
      'Examen de la unidad',
      [],
      [
        om('¿Qué hace `bash reporte.sh`?', ['Edita reporte.sh', 'Ejecuta los comandos de reporte.sh', 'Le da permisos', 'Lo borra'], 1, 'bash lee el archivo y corre sus comandos.'),
        qi('#!/bin/bash\n# Reporte\necho "Tickets:"\nwc -l < tickets.csv', 'El comentario se ignora; echo y wc imprimen.', { enunciado: '¿Qué imprime este script?' }),
        vf('El shebang puede ir en la segunda línea si la primera es un comentario.', false, 'Siempre en la primera línea.'),
        tarea('Haz ejecutable `practicas/hola.sh` y ejecútalo con su ruta.', [usa('ruta'), salida({ contiene: 'Hola, soy un script' })], 'chmod +x practicas/hola.sh\n./practicas/hola.sh', 'chmod +x y luego la ruta (también puedes entrar a practicas y usar ./hola.sh).', { setup: HOLA }),
        err('¿Qué línea tiene el error?', '!#/bin/bash\n# Cuenta sucursales\nwc -l < sucursales.txt', 1, 'Va primero el # y luego el !: #!/bin/bash', { correccion: ['#!/bin/bash'] }),
        script('Escribe un script con shebang que muestre la fecha (date) y luego las 3 primeras sucursales.', '#!/bin/bash\ndate\nhead -n 3 sucursales.txt\n', 'Shebang y dos comandos.', { archivoScript: 'inicio.sh', debeUsar: ['cmd:date', 'cmd:head'], casos: [{}] }),
        emp('Une.', [['Permission denied', 'Falta chmod +x'], ['#', 'Comentario'], ['#!/bin/bash', 'Qué programa ejecuta el archivo'], ['./', 'En esta carpeta']], 'Repaso.'),
        mem('Ejecuta con bash el script practicas/hola.sh.', 'bash practicas/hola.sh', 'bash + ruta.', { setup: HOLA, debeUsar: ['cmd:bash'] }),
        leer('#!/bin/bash\necho "A"\n# echo "B"\necho "C"   # echo "D"', '¿Qué imprime?', ['A B C D', 'A C', 'A C D', 'A'], 1, 'Todo lo que va después de # se ignora.'),
        comp('Completa para dar permiso de ejecución.', 'chmod ___ reporte.sh', ['+x'], ['+x', '-x', 'x+', '+r'], '+x agrega el permiso.'),
        ord('Ordena el script.', ['#!/bin/bash', '# Muestra tickets de la 1003', 'grep 1003 tickets.csv'], 'Shebang, comentario y comando.'),
      ],
      true,
    ),
  ],
};
