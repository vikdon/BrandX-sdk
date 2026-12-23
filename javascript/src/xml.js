// Reader for two-level BRANDX OPC and static SVG documents only. No DOM,
// external declarations, DTDs, custom entities, comments or nested elements.
const decoder = new TextDecoder('utf-8', { fatal: true });
const DECL = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])1\.0\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(["'])[Uu][Tt][Ff]-8\2)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(["'])(?:yes|no)\3)?[ \t\r\n]*\?>/;
// NCName (XML 1.0, fifth edition). Only namespace prefixes vary. Element
// local names and ordinary attributes are checked by the calling profile.
const NCNAME = /^[A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}][-.0-9A-Z_a-z\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]*$/u;
const INVALID = /[\x00-\x08\x0B\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]/u;
const predefined = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' };

function check(condition) {
  if (!condition) throw new Error('Invalid XML or unsupported BRANDX markup.');
}

function decode(text) {
  return text.replace(/&(?:([a-z]+|#(?:x[\da-fA-F]+|[0-9]+));)?/g, (_, key) => {
    check(key);
    if (Object.hasOwn(predefined, key)) return predefined[key];
    check(key[0] === '#');
    const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    check(n <= 0x10ffff);
    const char = String.fromCodePoint(n);
    check(!INVALID.test(char));
    return char;
  });
}

/** Return unqualified attributes for a single root and its immediate leaves. */
export function readRows(bytes, namespace, rootName, svg = false) {
  check(bytes.length <= 1024 ** 2);
  const text = decoder.decode(bytes).replace(/\r\n?/g, '\n');
  check(!INVALID.test(text) && !text.includes('<!'));
  let p = DECL.exec(text)?.[0].length ?? 0;
  const word = /[^ \t\n\/<>=:?!'"]+/uy;
  const ws = /[ \t\n]*/y;
  const blank = svg ? /^\p{White_Space}*$/u : /^[ \t\r\n]*$/;

  function take(pattern) {
    pattern.lastIndex = p;
    const m = pattern.exec(text);
    check(m);
    p = pattern.lastIndex;
    return m[0];
  }

  function name() {
    const first = take(word);
    check(NCNAME.test(first));
    if (text[p] !== ':') return ['', first];
    p++;
    const second = take(word);
    check(NCNAME.test(second));
    return [first, second];
  }

  function element(parent) {
    check(text[p++] === '<');
    const [prefix, local] = name();
    const attrs = new Map(), declarations = new Map();
    for (;;) {
      const gap = take(ws);
      if (text[p] === '/' || text[p] === '>') break;
      check(gap.length);
      const [scope, key] = name();
      take(ws);
      check(text[p++] === '=');
      take(ws);
      const quote = text[p++];
      check(quote === '"' || quote === "'");
      const end = text.indexOf(quote, p);
      check(end >= p);
      const raw = text.slice(p, end);
      check(!raw.includes('<'));
      const value = decode(raw.replace(/[\n\t]/g, ' '));
      p = end + 1;
      if (scope === 'xmlns' || (!scope && key === 'xmlns')) {
        const binding = scope ? key : '';
        check(binding !== 'xmlns' && !declarations.has(binding));
        // Extra unused SVG namespace declarations do not grant any
        // capability to namespaced attributes or foreign elements.
        check(value === namespace || svg);
        check((binding === 'xml') === (value === 'http://www.w3.org/XML/1998/namespace'));
        check(value !== 'http://www.w3.org/2000/xmlns/' && (!binding || value));
        declarations.set(binding, value);
      } else {
        check(!scope && !attrs.has(key));
        attrs.set(key, value);
      }
    }
    check((declarations.get(prefix) ?? parent?.get(prefix)) === namespace);
    const empty = text[p] === '/';
    if (empty) p++;
    check(text[p++] === '>');
    return { local, attrs, declarations, empty, qname: prefix ? prefix + ':' + local : local };
  }

  function close(tag) {
    const end = '</' + tag.qname;
    check(text.startsWith(end, p));
    p += end.length;
    take(ws);
    check(text[p++] === '>');
  }

  function whitespace() {
    const end = text.indexOf('<', p);
    check(end >= 0 && blank.test(decode(text.slice(p, end))));
    p = end;
  }

  take(ws);
  const root = element();
  check(root.local === rootName && !root.empty);
  const rows = [];
  for (;;) {
    whitespace();
    if (text.startsWith('</', p)) break;
    check(svg || rows.length < 1024);
    const leaf = element(root.declarations);
    if (!leaf.empty) {
      if (svg) whitespace();
      close(leaf);
    }
    rows.push([leaf.local, leaf.attrs]);
  }
  close(root);
  take(ws);
  check(p === text.length);
  return { attrs: root.attrs, rows };
}
