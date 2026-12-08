# Pendientes

Lo que la especificación pide y todavía **no** está.
No se recortó nada en silencio: aquí está todo, con la fase en la que toca.

## Contenido

- [x] **Sección B** (U6–U10) y **Sección C** (U11–U16). Fase 2.
- [ ] **Sección D** (U17–U22) y **Sección E** (U23–U28). Fase 3.
- [ ] **Sección F** (U29–U32) y **Sección G** (U33–U36). Fase 4.
- [ ] **Sección H** (U37–U43). Incluye el lector anotado, los 5 scripts adaptados, retos de modificación, el proyecto final `mi_monitor.sh`, el examen final y el certificado. Fase 5.
- [x] Llegar a **500+ ejercicios** en total. Hoy hay 1048.
- [x] Campos `habilidades` y `dificultad` en cada ejercicio. Se calculan solos: la habilidad es la lección (en los exámenes, la lección con más comandos en común) y la dificultad sale del tipo de ejercicio. Se pueden fijar a mano por ejercicio.

## Motor y pantallas

- [ ] **Niveles/coronas por unidad** (repasar una unidad terminada para subirla de nivel). Hoy hay estrellas por lección.
- [x] **Fuerza por habilidad** que baja con el tiempo, y el botón **Practicar**.
- [x] **Mi libreta** y **estadísticas** (precisión por habilidad, gráfica de XP).
- [x] Guardado en la cuenta de claude.ai (sincroniza entre aparatos).
- [ ] **Sonidos** (con opción para apagarlos).
- [ ] **Tema claro/oscuro**. Hoy hay tema claro, alto contraste y movimiento reducido.
- [ ] **Certificado** descargable. Fase 5.

## Intérprete y mundo simulado

- [ ] Mini-intérpretes de **awk** y **sed**. Fase 3. (En U16 los CRLF se quitan con `tr -d '\r'`; `sed -i 's/\r$//'` se enseñará cuando exista sed.)
- [ ] `ping` (en U12 «un comando como condición» se practica con `grep -q`; ping solo se menciona), `ssh`, `sshpass`, `rsh` con hosts remotos simulados, motor SQL con `dbaccess`/`unload`, `lp`. Fase 4.
- [ ] Librería ficticia **`ceda_script.sh`** y el mundo completo (master, sucursales, red intermitente). Fase 4.
- [ ] `read -u FD` y `[[ -t FD ]]` completos. Fase 4.
- [ ] Expansión de historial con `!` (`!!`, `!$`). Hoy `!` es texto normal en la terminal.
- [ ] `less` como paginador real. Hoy muestra el archivo completo, igual que `cat`.
- [ ] `tail -f` (seguir un archivo que crece).
- [ ] `$_` es una aproximación: toma el último argumento del último comando simple.

## Notas de la Fase 2

- La U9 calcula la IP de E-learning con `cut`, porque los arreglos llegan en la Sección D. Ahí se mostrará la forma del script real (`IFS='.' read -r -a o`).
- Las sucursales 1011 y 1012 (E-learning con IP fija) solo aparecen en ejercicios de `case`; sus IPs fijas llegan con el mundo completo (Fase 4).
