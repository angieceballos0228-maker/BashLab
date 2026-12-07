# Diferencias con Bash real

El intérprete de Conchita Shell busca portarse igual que **bash 5.2**.
Las pruebas doradas (`tests/golden/`) corren 440 casos en bash real y comparan la salida: 437 son iguales.
Estas son las diferencias conocidas.

## Las 3 pruebas doradas que se saltan

- **`printf dinero`**: no soporta la bandera `'` de `printf` (separador de miles, como `%'d`). Bash la acepta según el idioma del sistema.
- **`dev stderr`**: `echo x > /dev/stderr` no da el mismo resultado guardado. Al generar las pruebas, bash corrió sin terminal (sin tty) y `/dev/stderr` apuntaba a otro lado, así que lo esperado no es lo que pasaría en una terminal real.
- **`codigos senal`**: cuando se mata un proceso, el mensaje muestra **PIDs simulados**. Los números no coinciden con los de Linux, pero el código de salida (128+n) sí.

## Otras diferencias

- **Idioma y orden**: todo se comporta como `LC_ALL=C`. `sort`, los globs y los rangos `[a-z]` ordenan por código ASCII (mayúsculas antes que minúsculas), y los mensajes de error salen en inglés, igual que en un servidor típico.
- **Alias**: se expanden sobre la primera palabra ya leída, no reprocesando el texto como hace bash. En la práctica funciona igual para alias normales (`alias ll='ls -l'`). Los alias con `;` o `|` adentro no se comportan igual.
- **`man` y `less`**: imprimen todo de una vez, sin paginador.
- **Procesos y señales**: no hay procesos reales. `&`, `wait`, `kill`, `sleep` y `trap` se simulan dentro del mismo navegador; los PIDs son inventados.
- **Red**: no hay red real. Los comandos de red (`ping`, `ssh`…) todavía no existen; llegan en la Fase 4 y responderán según el mundo ficticio.
- **Historial**: no hay expansión con `!` (ver `PENDIENTES.md`).
- **Sistema de archivos**: vive en memoria (el Laboratorio lo guarda en el navegador). No hay dueños ni grupos reales; los permisos se simulan para lo que se enseña (`chmod +x`, `Permission denied`).
