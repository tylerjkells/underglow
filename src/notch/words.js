// Claude's light Markdown as page elements: paragraphs, headings, lists, code, bold, italics and links. Made node by node,
// never as HTML, so nothing in an answer can become part of the page.
const make = (tag, text, ...inside) => { const e = document.createElement(tag); if (text) e.textContent = text; e.append(...inside); return e; };
const PART = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)|(https:\/\/[^\s<>()]*[^\s<>().,;:!?])/g;

function inline(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(PART)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) out.push(make('code', m[1].slice(1, -1)));
    else if (m[2]) out.push(make('b', m[2].slice(2, -2)));
    else if (m[3]) out.push(make('i', m[3].slice(1, -1)));
    else {
      const to = m[5] || m[6], a = make('a', m[4] || new URL(to).hostname.replace(/^www\./, ''));
      a.dataset.to = to;
      a.title = to;
      out.push(a);
    }
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export function wordsOf(text) {
  const out = [];
  const lines = String(text || '').split('\n');
  let words = [], list = null;
  const close = () => { if (words.length) out.push(make('p', '', ...inline(words.join(' ')))); words = []; list = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      close();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(make('pre', '', make('code', code.join('\n'))));
      continue;
    }
    const item = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line), head = /^#{1,6}\s+(.*)$/.exec(line);
    if (item) {
      const tag = item[1] ? 'UL' : 'OL';
      if (list?.tagName !== tag) { close(); list = make(tag); if (item[2]) list.start = Number(item[2]); out.push(list); }
      list.append(make('li', '', ...inline(item[3])));
    } else if (head) { close(); out.push(make('h4', '', ...inline(head[1]))); }
    else if (!line.trim()) { if (words.length) close(); }
    else if (list && /^\s{2,}/.test(line)) list.lastChild.append(' ', ...inline(line.trim()));
    else { if (list) close(); words.push(line.trim()); }
  }
  close();
  return out;
}
