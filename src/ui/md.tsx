// Mini renderizador de texto con **negritas**, `código`, bloques ``` y viñetas.
import type { ComponentChildren } from 'preact';

function inline(s: string): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export function Md({ text }: { text: string }) {
  const blocks: ComponentChildren[] = [];
  const parts = text.split(/```\n?/);
  parts.forEach((p, i) => {
    if (i % 2 === 1) {
      blocks.push(
        <pre class="code" key={`c${i}`}>
          {p.replace(/\n$/, '')}
        </pre>,
      );
      return;
    }
    const paras = p.split(/\n\n+/);
    paras.forEach((para, j) => {
      if (!para.trim()) return;
      const lines = para.split('\n');
      if (lines.every((l) => /^\s*[•\-] /.test(l))) {
        blocks.push(
          <ul key={`u${i}-${j}`}>
            {lines.map((l, n) => (
              <li key={n}>{inline(l.replace(/^\s*[•\-] /, ''))}</li>
            ))}
          </ul>,
        );
      } else {
        blocks.push(
          <p key={`p${i}-${j}`}>
            {lines.map((l, n) => (
              <span key={n}>
                {n > 0 && <br />}
                {inline(l)}
              </span>
            ))}
          </p>,
        );
      }
    });
  });
  return <div class="md">{blocks}</div>;
}
