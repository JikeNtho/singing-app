// A small XML reader, enough for MusicXML.
//
// Written rather than using the browser's DOMParser so that the code that
// ships is the code the tests run: this repo has no build step and no
// dependencies, and the tests are plain node, which has no DOMParser. One
// path everywhere beats a tested path that is not the shipped one.
//
// MusicXML is machine-generated and regular, so this handles what such a
// file actually contains - declaration, DOCTYPE, comments, CDATA,
// self-closing tags, attributes in either quote, and the standard plus
// numeric entities - and throws on anything it does not understand instead
// of guessing at it.

const XmlLite = (() => {
  const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  };

  function unescape(text) {
    if (text.indexOf('&') < 0) return text;
    return text.replace(/&(#x?[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);/g, (whole, body) => {
      if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return body in NAMED ? NAMED[body] : whole;
    });
  }

  // The end of a tag, skipping any '>' that sits inside an attribute value.
  function tagEnd(text, from) {
    let quote = '';
    for (let i = from; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        return i;
      }
    }
    return -1;
  }

  const ATTR = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)')/g;

  function readAttrs(source) {
    const attrs = {};
    let m;
    ATTR.lastIndex = 0;
    while ((m = ATTR.exec(source))) {
      attrs[m[1]] = unescape(m[3] !== undefined ? m[3] : m[4]);
    }
    return attrs;
  }

  // A DOCTYPE may carry an internal subset in [ ... ], which can itself
  // contain '>' - so it is skipped by matching the brackets, not by finding
  // the next '>'.
  function doctypeEnd(text, from) {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
      const ch = text[i];
      if (ch === '[') depth++;
      else if (ch === ']') depth--;
      else if (ch === '>' && depth <= 0) return i;
    }
    return -1;
  }

  function parse(source) {
    const text = String(source || '').replace(/^﻿/, '');
    const root = { name: '#document', attrs: {}, children: [], text: '' };
    const stack = [root];
    let i = 0;

    const addText = (raw) => {
      if (!raw) return;
      const node = stack[stack.length - 1];
      node.text += unescape(raw);
    };

    while (i < text.length) {
      const lt = text.indexOf('<', i);
      if (lt < 0) { addText(text.slice(i)); break; }
      if (lt > i) addText(text.slice(i, lt));

      if (text.startsWith('<!--', lt)) {
        const end = text.indexOf('-->', lt + 4);
        if (end < 0) throw new Error('xml-unterminated-comment');
        i = end + 3;
        continue;
      }
      if (text.startsWith('<![CDATA[', lt)) {
        const end = text.indexOf(']]>', lt + 9);
        if (end < 0) throw new Error('xml-unterminated-cdata');
        stack[stack.length - 1].text += text.slice(lt + 9, end);
        i = end + 3;
        continue;
      }
      if (text.startsWith('<?', lt)) {
        const end = text.indexOf('?>', lt + 2);
        if (end < 0) throw new Error('xml-unterminated-pi');
        i = end + 2;
        continue;
      }
      if (text.startsWith('<!', lt)) {
        const end = doctypeEnd(text, lt + 2);
        if (end < 0) throw new Error('xml-unterminated-doctype');
        i = end + 1;
        continue;
      }
      if (text.startsWith('</', lt)) {
        const end = text.indexOf('>', lt + 2);
        if (end < 0) throw new Error('xml-unterminated-tag');
        const name = text.slice(lt + 2, end).trim();
        if (stack.length < 2) throw new Error('xml-stray-close');
        const open = stack[stack.length - 1];
        if (open.name !== name) throw new Error(`xml-mismatched-close:${open.name}/${name}`);
        stack.pop();
        i = end + 1;
        continue;
      }

      const end = tagEnd(text, lt + 1);
      if (end < 0) throw new Error('xml-unterminated-tag');
      let inner = text.slice(lt + 1, end);
      const selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1);

      const space = inner.search(/\s/);
      const name = (space < 0 ? inner : inner.slice(0, space)).trim();
      if (!name) throw new Error('xml-empty-tag-name');
      const node = {
        name,
        attrs: space < 0 ? {} : readAttrs(inner.slice(space)),
        children: [],
        text: '',
      };
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) stack.push(node);
      i = end + 1;
    }

    if (stack.length !== 1) throw new Error(`xml-unclosed:${stack[stack.length - 1].name}`);
    return root;
  }

  // --- getting at the contents --------------------------------------------

  function child(node, name) {
    if (!node) return null;
    return node.children.find((c) => c.name === name) || null;
  }

  function childrenNamed(node, name) {
    if (!node) return [];
    return node.children.filter((c) => c.name === name);
  }

  // Descendants in document order, which is what a measure's notes need.
  function descendants(node, name) {
    const out = [];
    const walk = (n) => {
      n.children.forEach((c) => {
        if (c.name === name) out.push(c);
        walk(c);
      });
    };
    if (node) walk(node);
    return out;
  }

  function textOf(node, name) {
    const target = name ? child(node, name) : node;
    return target ? target.text.trim() : '';
  }

  function numberOf(node, name, fallback) {
    const raw = textOf(node, name);
    const value = parseFloat(raw);
    return Number.isFinite(value) ? value : fallback;
  }

  return { parse, child, children: childrenNamed, descendants, textOf, numberOf, unescape };
})();

if (typeof module !== 'undefined') module.exports = XmlLite;
