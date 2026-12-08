# BashLab 🐢

App para aprender **Bash desde cero** con lecciones cortas y una terminal simulada en el navegador. Te acompaña Conchita, una tortuga cuya concha es una terminal (en inglés, *shell* = concha).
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

## Qué incluye (Fases 1 y 2)

- **Intérprete de Bash propio** (TypeScript) sobre un sistema de archivos virtual.
  - Tuberías, redirecciones, comillas, expansiones, globs, `if`/`case`/`for`/`while`/`until`, `[[ ]]`, `=~`, aritmética, `read`, here-strings, funciones, arreglos, señales simuladas, alias y más.
  - Comandos: `ls cd pwd cat less head tail grep wc sort uniq cut tr nl paste seq mkdir touch cp mv rm find chmod echo printf man help sleep date xargs` y otros.
  - 440 casos comparados contra bash 5.2 real: 437 iguales y 3 diferencias conocidas (ver `DIFERENCIAS_CON_BASH.md`).
- **Terminal** (xterm.js) con edición de línea, historial, Tab para completar, prompt de continuación (`>`), Ctrl+C y barra de teclas en celular.
- **nano simulado**, con resaltado de sintaxis y sus atajos (^O guardar, ^X salir, ^W buscar…).
- **Motor de lecciones** con los 13 tipos de ejercicio (incluye escribir scripts que se prueban con varios argumentos y entradas).
- **Conchita** te explica cada error en español sencillo.
- **XP, vidas, racha, meta diaria, cofres, estrellas y logros.** Los ejercicios fallados quedan en **Repasar errores**.
- **Fuerza por habilidad**: cada lección es una habilidad cuya fuerza baja con el tiempo y con los errores. El mapa avisa cuáles se están debilitando y **Practicar** arma una sesión con las más débiles (y devuelve una vida).
- **Mi libreta**: cada concepto aprendido queda ahí, con ejemplo y buscador.
- **Estadísticas** en el Perfil: XP de 14 días, ejercicios hechos, precisión, tiempo y fuerza por habilidad.
- **Varias personas**: la primera vez, BashLab pregunta tu nombre y tu meta diaria. Cada quien que abra el link con su cuenta tiene su propio progreso, privado.
- **Guardado**: en el navegador siempre; además, abierta desde claude.ai, se guarda en tu cuenta y te sigue en cualquier aparato (las dos copias se juntan sin perder avances). También se puede exportar/importar.
- **Contenido**: 1048 ejercicios en 92 lecciones.
  - Sección A · Primeros pasos en la terminal (U0–U5, 416 ejercicios).
  - Sección B · Tus primeros scripts (U6–U10, 292 ejercicios).
  - Sección C · Decisiones y repeticiones (U11–U16, 340 ejercicios).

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
