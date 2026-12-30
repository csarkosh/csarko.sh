/**
 * html.mjs: a small reader of this repository's own HTML, which is well formed. Every node keeps its
 * place in the source, so that what is not translated can be copied byte for byte.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// Their content is text up to their own end tag, whatever it looks like.
const RAW = new Set(['script', 'style', 'title', 'textarea']);

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…',
  mdash: '\u2014', ndash: '–', middot: '·', bull: '•', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', times: '×',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', deg: '°', shy: '\u00ad', eacute: 'é',
};

export function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (all, name) => {
    if (name[0] === '#') return String.fromCodePoint(Number(name[1].toLowerCase() === 'x' ? `0${name.slice(1)}` : name.slice(1)));
    // An unknown one would end up in a key as it stands, and be escaped twice.
    if (!Object.hasOwn(NAMED, name)) throw new Error(`html: unknown entity ${all}`);
    return NAMED[name];
  });
}

const ATTRIBUTE = /\s*([^\s"'=<>/]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/y;
const TAG_END = /\s*(\/?)>/y;

function startTag(html, at) {
  const name = /[^\s/>]+/y;
  name.lastIndex = at + 1;
  const node = { type: 'element', name: name.exec(html)[0].toLowerCase(), attrs: new Map(), start: at, children: [] };
  let next = name.lastIndex;
  for (;;) {
    TAG_END.lastIndex = next;
    const end = TAG_END.exec(html);
    if (end) {
      node.openEnd = TAG_END.lastIndex;
      return { node, selfClosed: end[1] === '/' };
    }
    ATTRIBUTE.lastIndex = next;
    const found = ATTRIBUTE.exec(html);
    if (!found) throw new Error(`html: cannot read the tag at ${html.slice(at, at + 60)}`);
    next = ATTRIBUTE.lastIndex;
    const [, key, , written = ''] = found;
    const quote = /^["']/.test(written) ? written[0] : '';
    const raw = quote ? written.slice(1, -1) : written;
    // start and end are those of the value, inside its quotes.
    const from = next - written.length + quote.length;
    node.attrs.set(key.toLowerCase(), { value: decode(raw), quote, start: from, end: from + raw.length });
  }
}

/** The document as a tree under a root that has only `children`. */
export function parse(html) {
  const root = { type: 'element', name: '#root', attrs: new Map(), children: [] };
  const open = [root];
  let at = 0;
  let textFrom = 0;
  const flush = (to) => {
    if (to > textFrom) open.at(-1).children.push({ type: 'text', start: textFrom, end: to });
  };
  while ((at = html.indexOf('<', at)) !== -1) {
    const next = html[at + 1] ?? '';
    if (next === '!') {
      flush(at);
      const comment = html.startsWith('<!--', at);
      const close = html.indexOf(comment ? '-->' : '>', at);
      if (close === -1) throw new Error('html: a comment or declaration is not closed');
      const end = close + (comment ? 3 : 1);
      open.at(-1).children.push({ type: 'other', start: at, end });
      at = textFrom = end;
    } else if (next === '/') {
      flush(at);
      const end = html.indexOf('>', at) + 1;
      const name = html.slice(at + 2, end - 1).trim().toLowerCase();
      const node = open.pop();
      if (!end || node === root || node.name !== name) throw new Error(`html: </${name}> closes <${node?.name}>`);
      node.closeStart = at;
      node.end = end;
      at = textFrom = end;
    } else if (/[a-z]/i.test(next)) {
      flush(at);
      const { node, selfClosed } = startTag(html, at);
      open.at(-1).children.push(node);
      at = textFrom = node.openEnd;
      // In HTML a "/>" closes nothing by itself; inside a drawing it does.
      const inSvg = node.name === 'svg' || open.some((outer) => outer.name === 'svg');
      if (VOID.has(node.name) || (selfClosed && inSvg)) {
        node.closeStart = node.end = node.openEnd;
      } else {
        open.push(node);
        if (RAW.has(node.name)) {
          const close = new RegExp(`</${node.name}(?=[\\s/>])`, 'gi');
          close.lastIndex = at;
          const found = close.exec(html);
          if (!found) throw new Error(`html: <${node.name}> is not closed`);
          at = found.index;
        }
      }
    } else {
      at += 1;
    }
  }
  flush(html.length);
  if (open.length !== 1) throw new Error(`html: <${open.at(-1).name}> is not closed`);
  return root;
}
