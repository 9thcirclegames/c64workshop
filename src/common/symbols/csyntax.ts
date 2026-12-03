export function scanCSource(text: string, preserveStrings = false): { code: string; inComment: boolean; inString: boolean } {
  let state: 'code' | 'line' | 'block' | 'string' | 'char' = 'code';
  const out: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (state === 'code') {
      if (ch === '/' && (next === '/' || next === '*')) {
        state = next === '/' ? 'line' : 'block';
        out.push(' ', ' ');
        i++;
      } else if (ch === '"' || ch === "'") {
        state = ch === '"' ? 'string' : 'char';
        out.push(preserveStrings ? ch : ' ');
      } else out.push(ch);
    } else if (state === 'line') {
      if (ch === '\n') { state = 'code'; out.push(ch); }
      else out.push(' ');
    } else if (state === 'block') {
      if (ch === '*' && next === '/') { state = 'code'; out.push(' ', ' '); i++; }
      else out.push(ch === '\n' ? '\n' : ' ');
    } else if (ch === '\\' && next != null) {
      out.push(preserveStrings ? ch : ' ', preserveStrings ? next : next === '\n' ? '\n' : ' ');
      i++;
    } else {
      if ((state === 'string' && ch === '"') || (state === 'char' && ch === "'")) state = 'code';
      out.push(preserveStrings ? ch : ch === '\n' ? '\n' : ' ');
    }
  }
  return { code: out.join(''), inComment: state === 'line' || state === 'block', inString: state === 'string' || state === 'char' };
}
