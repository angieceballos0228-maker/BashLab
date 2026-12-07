// Comodines de bash (glob) y expresiones regulares POSIX (BRE/ERE) -> RegExp de JS.

const POSIX_CLASSES: Record<string, string> = {
  alpha: 'A-Za-z',
  digit: '0-9',
  alnum: 'A-Za-z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  space: ' \\t\\n\\r\\f\\v',
  blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~',
  print: ' -~',
  graph: '!-~',
  cntrl: '\\x00-\\x1f\\x7f',
  xdigit: '0-9A-Fa-f',
  word: 'A-Za-z0-9_',
};

function escRe(c: string): string {
  return /[\\^$.*+?()[\]{}|\/-]/.test(c) ? '\\' + c : c;
}

/**
 * Convierte una expresión entre corchetes que empieza en s[i] === '['.
 * Regresa [fuente JS, índice después del ']'] o null si no cierra.
 */
function bracket(s: string, i: number, globNeg: boolean): [string, number] | null {
  let j = i + 1;
  let neg = false;
  if (s[j] === '^' || (globNeg && s[j] === '!')) {
    neg = true;
    j++;
  }
  let out = '';
  let first = true;
  while (j < s.length) {
    const c = s[j];
    if (c === ']' && !first) {
      return [(neg ? '[^' : '[') + out + ']', j + 1];
    }
    first = false;
    if (c === '[' && s[j + 1] === ':') {
      const e = s.indexOf(':]', j + 2);
      if (e > 0) {
        const name = s.slice(j + 2, e);
        if (POSIX_CLASSES[name] !== undefined) {
          out += POSIX_CLASSES[name];
          j = e + 2;
          continue;
        }
      }
    }
    if (c === '\\' && globNeg && j + 1 < s.length) {
      out += escRe(s[j + 1]);
      j += 2;
      continue;
    }
    if (c === '-' && out && s[j + 1] !== ']' && s[j + 1] !== undefined) {
      out += '-';
      j++;
      continue;
    }
    out += escRe(c);
    j++;
  }
  return null;
}

/** Glob de bash -> fuente de RegExp (sin anclas). Las barras invertidas escapan. */
export function globSource(pat: string, opts: { pathname?: boolean } = {}): string {
  let out = '';
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '\\') {
      if (i + 1 < pat.length) out += escRe(pat[++i]);
      else out += '\\\\';
      continue;
    }
    if (c === '*') {
      out += opts.pathname ? '[^/]*' : '[\\s\\S]*';
      continue;
    }
    if (c === '?') {
      out += opts.pathname ? '[^/]' : '[\\s\\S]';
      continue;
    }
    if (c === '[') {
      const b = bracket(pat, i, true);
      if (b) {
        out += b[0];
        i = b[1] - 1;
        continue;
      }
      out += '\\[';
      continue;
    }
    out += escRe(c);
  }
  return out;
}

const reCache = new Map<string, RegExp>();
export function globRegex(pat: string, pathname = false): RegExp {
  const key = (pathname ? 'p' : 'n') + pat;
  let r = reCache.get(key);
  if (!r) {
    r = new RegExp('^' + globSource(pat, { pathname }) + '$');
    if (reCache.size > 3000) reCache.clear();
    reCache.set(key, r);
  }
  return r;
}

export function matchGlob(str: string, pat: string): boolean {
  return globRegex(pat).test(str);
}

export function hasGlob(pat: string): boolean {
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '*' || c === '?') return true;
    if (c === '[' && bracket(pat, i, true)) return true;
  }
  return false;
}

export function unescapeGlob(pat: string): string {
  return pat.replace(/\\([\s\S])/g, '$1');
}

/** Escapa un texto para que sea literal dentro de un glob. */
export function quoteGlob(s: string): string {
  return s.replace(/[\\*?\[\]]/g, '\\$&');
}

// ---------------------------------------------------------------- regex POSIX

/** ERE (grep -E, awk, [[ =~ ]], sed -E) -> fuente JS */
export function ereToJs(re: string): string {
  let out = '';
  for (let i = 0; i < re.length; i++) {
    const c = re[i];
    if (c === '\\') {
      const n = re[i + 1];
      if (n === undefined) {
        out += '\\\\';
        continue;
      }
      i++;
      if (n === '<') out += '\\b(?=\\w)';
      else if (n === '>') out += '\\b(?<=\\w)';
      else if (/[wWsSbB]/.test(n)) out += '\\' + n;
      else if (/[1-9]/.test(n)) out += '\\' + n;
      else if (n === 'n') out += '\\n';
      else if (n === 't') out += '\\t';
      else out += escRe(n);
      continue;
    }
    if (c === '[') {
      const b = bracket(re, i, false);
      if (b) {
        out += b[0];
        i = b[1] - 1;
        continue;
      }
      out += '\\[';
      continue;
    }
    if (c === '{') {
      const m = /^\{(\d*)(,(\d*))?\}/.exec(re.slice(i));
      if (m && (m[1] !== '' || m[3])) {
        out += m[0];
        i += m[0].length - 1;
        continue;
      }
      out += '\\{';
      continue;
    }
    if (c === '}') {
      out += '\\}';
      continue;
    }
    if (c === '/') {
      out += '\\/';
      continue;
    }
    out += c;
  }
  return out;
}

/** BRE (grep, sed) -> fuente JS */
export function breToJs(re: string): string {
  let out = '';
  for (let i = 0; i < re.length; i++) {
    const c = re[i];
    if (c === '\\') {
      const n = re[i + 1];
      if (n === undefined) {
        out += '\\\\';
        continue;
      }
      i++;
      if (n === '(' || n === ')' || n === '|' || n === '+' || n === '?') out += n;
      else if (n === '{') {
        const e = re.indexOf('\\}', i);
        if (e > 0) {
          out += '{' + re.slice(i + 1, e) + '}';
          i = e + 1;
        } else out += '\\{';
      } else if (n === '<') out += '\\b(?=\\w)';
      else if (n === '>') out += '\\b(?<=\\w)';
      else if (/[wWsSbB1-9]/.test(n)) out += '\\' + n;
      else if (n === 'n') out += '\\n';
      else if (n === 't') out += '\\t';
      else out += escRe(n);
      continue;
    }
    if (c === '[') {
      const b = bracket(re, i, false);
      if (b) {
        out += b[0];
        i = b[1] - 1;
        continue;
      }
      out += '\\[';
      continue;
    }
    if (c === '*' && (i === 0 || out.endsWith('^') && i === 1)) {
      out += '\\*';
      continue;
    }
    if (c === '^' && i !== 0) {
      out += '\\^';
      continue;
    }
    if (c === '$' && i !== re.length - 1) {
      out += '\\$';
      continue;
    }
    if ('+?(){}|/'.includes(c)) {
      out += '\\' + c;
      continue;
    }
    out += c;
  }
  return out;
}

export function posixRegex(re: string, opts: { extended?: boolean; icase?: boolean; global?: boolean; fixed?: boolean } = {}): RegExp {
  const src = opts.fixed ? re.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&') : opts.extended ? ereToJs(re) : breToJs(re);
  return new RegExp(src, (opts.icase ? 'i' : '') + (opts.global ? 'g' : ''));
}
