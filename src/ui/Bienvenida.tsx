// Primera visita: cómo te llamamos y cuál es tu meta diaria.
import { useEffect, useState } from 'preact/hooks';
import { Conchita } from './Mascot';
import { nombreDeCuenta } from '../engine/nube';

const METAS: [number, string][] = [
  [10, 'Tranqui · 5 min al día'],
  [20, 'Normal · 10 min al día'],
  [30, 'En serio · 15 min al día'],
  [50, 'Intensa · 25 min al día'],
];

export function Bienvenida({ enCuenta, onListo }: { enCuenta: boolean; onListo: (nombre: string, meta: number) => void }) {
  const [nombre, setNombre] = useState('');
  const [meta, setMeta] = useState(20);
  const [tocado, setTocado] = useState(false);
  useEffect(() => {
    let vivo = true;
    void nombreDeCuenta().then((n) => vivo && n && setNombre((x) => (x ? x : n)));
    return () => {
      vivo = false;
    };
  }, []);
  const limpio = nombre.trim().slice(0, 30);
  return (
    <div class="bienvenida">
      <form
        class="tarjeta"
        onSubmit={(e) => {
          e.preventDefault();
          setTocado(true);
          if (limpio) onListo(limpio, meta);
        }}
      >
        <Conchita humor="feliz" size={120} />
        <h1>¡Hola! Soy Conchita</h1>
        <p>Te voy a enseñar Bash desde cero, en lecciones cortas, con una terminal de práctica. No necesitas saber nada antes.</p>
        <label class="campo">
          ¿Cómo te llamo?
          <input type="text" value={nombre} maxLength={30} autoFocus autocomplete="given-name" placeholder="Tu nombre" onInput={(e) => setNombre((e.target as HTMLInputElement).value)} />
        </label>
        {tocado && !limpio && <p class="error-campo">Escribe un nombre (puede ser un apodo).</p>}
        <fieldset>
          <legend>Tu meta diaria</legend>
          <div class="metas">
            {METAS.map(([m, t]) => (
              <button type="button" key={m} class={`chip ${meta === m ? 'sel' : ''}`} aria-pressed={meta === m} onClick={() => setMeta(m)}>
                <b>{m} XP</b> {t}
              </button>
            ))}
          </div>
        </fieldset>
        <button class="btn grande" type="submit">
          Empezar ▶
        </button>
        <p class="muted">
          {enCuenta
            ? '☁️ Tu progreso se guarda en tu cuenta de Claude: solo tú lo ves, y te sigue en cualquier aparato.'
            : '💾 Tu progreso se guarda en este navegador.'}{' '}
          En las prácticas trabajarás en un servidor ficticio con la cuenta de prueba <code>angie</code>.
        </p>
      </form>
    </div>
  );
}
