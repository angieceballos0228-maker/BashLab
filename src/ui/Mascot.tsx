// Conchita: una tortuga cuyo caparazón es una pequeña terminal. Dibujo propio.
export type Humor = 'feliz' | 'pensando' | 'oops' | 'fiesta' | 'dormida';

export function Conchita({ humor = 'feliz', size = 96, title = 'Conchita' }: { humor?: Humor; size?: number; title?: string }) {
  const ojos =
    humor === 'dormida' ? (
      <g stroke="#1d2630" stroke-width="2.2" stroke-linecap="round" fill="none">
        <path d="M95 52 q4 3 8 0" />
        <path d="M108 52 q4 3 8 0" />
      </g>
    ) : humor === 'oops' ? (
      <g fill="#1d2630">
        <circle cx="99" cy="51" r="3.4" />
        <circle cx="112" cy="51" r="3.4" />
        <path d="M96 44 l7 3 M115 44 l-7 3" stroke="#1d2630" stroke-width="2" stroke-linecap="round" />
      </g>
    ) : (
      <g fill="#1d2630">
        <circle cx="99" cy="51" r="3.8" />
        <circle cx="112" cy="51" r="3.8" />
        <circle cx="100.3" cy="49.6" r="1.2" fill="#fff" />
        <circle cx="113.3" cy="49.6" r="1.2" fill="#fff" />
      </g>
    );
  const boca =
    humor === 'oops' ? <path d="M100 63 q6 -4 12 0" stroke="#1d2630" stroke-width="2.2" fill="none" stroke-linecap="round" /> : humor === 'pensando' ? <path d="M101 62 h10" stroke="#1d2630" stroke-width="2.2" stroke-linecap="round" /> : <path d="M99 60 q7 7 14 0" stroke="#1d2630" stroke-width="2.2" fill="none" stroke-linecap="round" />;
  const pantalla = humor === 'oops' ? '#3a1d22' : '#0f1720';
  const texto = humor === 'oops' ? '#ff6b6b' : humor === 'fiesta' ? '#7bd88f' : '#ffb347';
  return (
    <svg viewBox="0 0 140 110" width={size} height={(size * 110) / 140} role="img" aria-label={title} class={`conchita conchita-${humor}`}>
      <title>{title}</title>
      {/* patas */}
      <g fill="#4fb3a9" stroke="#2c7d76" stroke-width="2">
        <ellipse cx="30" cy="92" rx="11" ry="8" />
        <ellipse cx="78" cy="94" rx="11" ry="8" />
        <ellipse cx="18" cy="76" rx="9" ry="6" />
      </g>
      {/* cola */}
      <path d="M8 70 q-6 2 -4 8 q5 -1 10 -4z" fill="#4fb3a9" stroke="#2c7d76" stroke-width="2" />
      {/* cabeza y cuello */}
      <path d="M84 66 q6 -10 14 -14 l8 14 q-10 10 -20 8z" fill="#4fb3a9" stroke="#2c7d76" stroke-width="2" />
      <ellipse cx="106" cy="54" rx="20" ry="17" fill="#5cc2b8" stroke="#2c7d76" stroke-width="2.2" />
      <ellipse cx="94" cy="60" rx="3.5" ry="2.4" fill="#ff9aa2" opacity=".7" />
      <ellipse cx="119" cy="60" rx="3.5" ry="2.4" fill="#ff9aa2" opacity=".7" />
      {ojos}
      {boca}
      {/* caparazón = terminal */}
      <path d="M10 78 q2 -46 44 -50 q40 -2 42 48 z" fill="#2b3a4a" stroke="#18222c" stroke-width="2.4" />
      <rect x="22" y="40" width="62" height="32" rx="6" fill={pantalla} stroke="#4a5d70" stroke-width="2" />
      <circle cx="28" cy="45" r="1.6" fill="#ff6b6b" />
      <circle cx="33" cy="45" r="1.6" fill="#ffd166" />
      <circle cx="38" cy="45" r="1.6" fill="#7bd88f" />
      <text x="28" y="64" font-family="JetBrains Mono, monospace" font-size="13" font-weight="700" fill={texto}>
        {humor === 'oops' ? '!?' : humor === 'pensando' ? '...' : humor === 'dormida' ? 'zz' : '>_'}
      </text>
      <path d="M8 78 h90" stroke="#18222c" stroke-width="3" stroke-linecap="round" />
      {humor === 'fiesta' && (
        <g>
          <path d="M120 22 l4 -10 l4 10 z" fill="#ffb347" />
          <circle cx="58" cy="16" r="3" fill="#ff6b6b" />
          <circle cx="132" cy="38" r="2.5" fill="#6cb6ff" />
          <rect x="72" y="10" width="5" height="5" fill="#7bd88f" transform="rotate(20 74 12)" />
        </g>
      )}
    </svg>
  );
}
