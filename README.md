# Conchita Shell 🐢

App para aprender **Bash desde cero**, por lecciones cortas, con una terminal simulada en el navegador.
Todo pasa en un servidor ficticio, **deltasim**, de la empresa ficticia *Farmacias Ficticias*.
Funciona sin internet y no necesita servidor: es un solo archivo HTML.

> Todo dato es ficticio: la empresa, los servidores, las IPs, las contraseñas, las personas y las sucursales.

## Cómo usarla

Necesitas Node.js 20 o más nuevo.

```bash
npm install
```

```bash
npm run dev
```

Abre la dirección que aparece (normalmente http://localhost:5173).

Para generar la versión final:

```bash
npm run build
```

Esto crea **`dist/index.html`**, un solo archivo con todo adentro (código, estilos y tipografía).
Puedes abrirlo con doble clic, sin internet y sin servidor.

### Pruebas

```bash
npm test
```

Corre las pruebas del intérprete, del motor de lecciones y del contenido.
Cada ejercicio se resuelve con su solución de referencia y se revisa que no use conceptos que todavía no se han enseñado.

Las **pruebas doradas** comparan nuestro intérprete contra Bash real.
`tests/golden/expected.json` ya viene generado.
Solo si cambias `tests/golden/cases.mjs`, vuelve a generarlo en una máquina con bash 5:

```bash
npm run golden
```

## Qué incluye (Fase 1)

- **Intérprete de Bash propio** (TypeScript) sobre un sistema de archivos virtual.
  - Tuberías, redirecciones, comillas, expansiones, globs, `if`/`case`/`for`/`while`, funciones, arreglos, aritmética, `[[ ]]`, here-docs, señales simuladas, alias y más.
  - Comandos: `ls cd pwd cat less head tail grep wc sort uniq cut tr nl paste seq mkdir touch cp mv rm find chmod echo printf man help sleep date xargs` y otros.
  - 440 casos comparados contra bash 5.2 real: 437 iguales y 3 diferencias conocidas (ver `DIFERENCIAS_CON_BASH.md`).
- **Terminal** (xterm.js) con edición de línea, historial, Tab para completar, prompt de continuación (`>`), Ctrl+C y barra de teclas en celular.
- **nano simulado**, con resaltado de sintaxis y sus atajos (^O guardar, ^X salir, ^W buscar…).
- **Motor de lecciones** con los 13 tipos de ejercicio:
  - Concepto, opción múltiple, verdadero/falso, ¿qué imprime?, completar, ordenar líneas.
  - Encuentra el error (señalar la línea y corregirla), traducir, de memoria, emparejar.
  - Tarea en terminal, escribir script, leer código.
- **Validadores**: corren tu respuesta en un mundo limpio y revisan archivos, salida, carpeta actual, comandos usados y código de salida.
- **Conchita** te explica cada error en español sencillo (comandos mal escritos, espacios que faltan, comillas sin cerrar…).
- **XP, vidas, racha, meta diaria, cofres, estrellas y logros.** Los ejercicios fallados quedan en **Repasar errores**.
- **Guardado local** y exportar/importar progreso (Perfil).
- **Mapa del camino** y **Laboratorio** (terminal libre, se guarda solo y se puede reiniciar).
- **Contenido: Sección A completa.** Son 6 unidades (U0–U5), 35 lecciones y 416 ejercicios, con exámenes para saltar unidades y tarjetas de «Ya entiendes esto».

Lo que falta para las siguientes fases está en `PENDIENTES.md`.

## Estructura

```
src/shell/     lexer, parser, intérprete, expansiones, builtins, printf
src/commands/  comandos (archivos, texto, sistema)
src/vfs/       sistema de archivos virtual
src/world/     el servidor ficticio deltasim
src/term/      terminal (edición de línea, historial, Tab)
src/engine/    validadores, progreso, explicaciones de errores, camino
src/content/   lecciones (Sección A en src/content/a/)
src/ui/        pantallas (Preact)
tests/         pruebas (vitest) y pruebas doradas
```
