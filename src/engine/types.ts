// Tipos del contenido pedagógico.

export type TipoEjercicio =
  | 'concepto'
  | 'opcion_multiple'
  | 'verdadero_falso'
  | 'que_imprime'
  | 'completar'
  | 'ordenar_lineas'
  | 'encontrar_error'
  | 'traducir'
  | 'emparejar'
  | 'tarea_terminal'
  | 'escribir_script'
  | 'de_memoria'
  | 'leer_script';

/** Comprobación del estado de la terminal o del mundo al terminar una tarea. */
export type Check =
  | { t: 'archivo'; ruta: string; existe?: boolean; contenido?: string; contiene?: string; dir?: boolean; modo?: string; ejecutable?: boolean }
  | { t: 'salida'; contiene?: string; igual?: string; regex?: string }
  | { t: 'cwd'; ruta: string }
  | { t: 'usa'; feature: string }
  | { t: 'no_usa'; feature: string }
  | { t: 'status'; codigo: number }
  | { t: 'salida_de'; comando: string }; // la salida de la persona = la de este comando

export interface CasoPrueba {
  args?: string[];
  stdin?: string;
  setup?: string; // bash que prepara el mundo
  /** Si falta, se compara contra la salida de la solución de referencia. */
  salida?: string;
}

export interface Ejercicio {
  id: string;
  tipo: TipoEjercicio;
  enunciado: string;
  /** Explicación que se muestra al responder (o en el tipo concepto). */
  explicacion?: string;
  pistas?: string[]; // hasta 3 niveles
  // opción múltiple / V-F / leer_script
  opciones?: string[];
  correcta?: number;
  // código que se muestra (que_imprime, leer_script, encontrar_error)
  codigo?: string;
  /** que_imprime: respuesta esperada (si falta, se calcula ejecutando "codigo"). */
  respuesta?: string;
  // completar: plantilla con ___ y respuestas por hueco
  plantilla?: string;
  huecos?: string[][]; // por hueco, respuestas aceptadas
  banco?: string[]; // banco de palabras (incluye distractores)
  // ordenar_lineas
  lineas?: string[]; // en el orden correcto
  // encontrar_error: número de línea (1..n) con el error
  lineaError?: number;
  /** encontrar_error: formas aceptadas de la línea ya corregida. */
  correccion?: string[];
  // emparejar
  pares?: [string, string][];
  // traducir / de_memoria / tarea_terminal / escribir_script
  solucionReferencia?: string;
  checks?: Check[];
  setup?: string; // bash que prepara el mundo antes de la tarea
  cwdInicial?: string; // carpeta donde empieza la terminal
  casos?: CasoPrueba[];
  debeUsar?: string[];
  noDebeUsar?: string[];
  /** Comandos "simulados" de este ejercicio que no corren en el mundo (p. ej. nano). */
  archivoScript?: string; // escribir_script: nombre del archivo
  /** Para escribir_script: contenido inicial del editor. */
  inicial?: string;
  xp?: number;
  solucionEditor?: SolucionEditor;
  /** Etiqueta corta del tipo para la interfaz (opcional). */
  titulo?: string;
  /** Habilidades que practica (para la fuerza y «Practicar»). Si falta, se toma de la lección. */
  habilidades?: string[];
  /** 1 (fácil) a 5 (difícil). Si falta, se calcula por tipo. */
  dificultad?: 1 | 2 | 3 | 4 | 5;
}

export interface Leccion {
  id: string;
  titulo: string;
  /** Conceptos (features) que esta lección introduce. */
  introduce: string[];
  ejercicios: Ejercicio[];
  examen?: boolean;
  /** Habilidad que trabaja la lección (por defecto, su id). */
  habilidad?: string;
}

export interface Unidad {
  id: string;
  seccion: string;
  titulo: string;
  descripcion: string;
  lecciones: Leccion[];
  /** Tarjeta "Ya entiendes esto" al terminar la unidad. */
  yaEntiendes?: { titulo: string; codigo: string; explicacion: string };
}

export interface Seccion {
  id: string;
  titulo: string;
  descripcion: string;
  unidades: Unidad[];
}

/** Para tareas que se resuelven en nano: lo que debe quedar en el archivo (las pruebas lo simulan). */
export interface SolucionEditor {
  ruta: string;
  texto: string;
}
