'use strict';
// C25: a small live DOM for pins that need real nodes, focus and re-renders (no DOM library is
// available and none may be installed). It parses the markup the app renders, keeps a tree with
// parent and sibling links, answers simple selectors (tag, #id, .class, [attr], [attr="v"],
// [attr^="v"], descendant and child combinators, comma groups), and tracks document.activeElement.
// It does not lay out, run inline handlers or apply CSS.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const NAMED = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&', nbsp: '\u00a0', middot: '\u00b7', hellip: '\u2026', rarr: '\u2192', larr: '\u2190', mdash: '\u2014', ndash: '\u2013', times: '\u00d7', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', copy: '\u00a9', sect: '\u00a7', deg: '\u00b0', minus: '\u2212', le: '\u2264', ge: '\u2265' };
function decode(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}
function escText(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function escAttr(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }

class Node {
  constructor(doc, type, name) { this.ownerDocument = doc; this.nodeType = type; this.nodeName = name; this.parentNode = null; this.childNodes = []; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get nextSibling() { const p = this.parentNode; if (!p) return null; return p.childNodes[p.childNodes.indexOf(this) + 1] || null; }
  get previousSibling() { const p = this.parentNode; if (!p) return null; return p.childNodes[p.childNodes.indexOf(this) - 1] || null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument; }
  insertBefore(node, ref) {
    if (node.nodeType === 11) { node.childNodes.slice().forEach((c) => this.insertBefore(c, ref)); return node; }
    if (node.parentNode) node.parentNode.removeChild(node);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (ref && i < 0) throw new Error('insertBefore: reference is not a child');
    node.parentNode = this;
    if (i < 0) this.childNodes.push(node); else this.childNodes.splice(i, 0, node);
    return node;
  }
  appendChild(node) { return this.insertBefore(node, null); }
  removeChild(node) {
    const i = this.childNodes.indexOf(node);
    if (i < 0) throw new Error('removeChild: not a child');
    this.childNodes.splice(i, 1); node.parentNode = null;
    const doc = this.ownerDocument;
    if (doc && doc._active && (doc._active === node || node.contains(doc._active))) doc._active = null;
    return node;
  }
  replaceChild(node, old) { this.insertBefore(node, old); return this.removeChild(old); }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.childNodes.slice().forEach((c) => this.removeChild(c)); if (v !== '' && v != null) this.appendChild(this.ownerDocument.createTextNode(String(v))); }
  querySelectorAll(sel) { const out = []; walk(this, (n) => { if (n !== this && n.nodeType === 1 && matches(n, sel, this)) out.push(n); }); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  addEventListener(t, f) { (this._l = this._l || {})[t] = (this._l[t] || []).concat([f]); }
  removeEventListener(t, f) { if (this._l && this._l[t]) this._l[t] = this._l[t].filter((g) => g !== f); }
  dispatchEvent() { return true; }
}
class Text extends Node {
  constructor(doc, v) { super(doc, 3, '#text'); this.nodeValue = String(v); }
  get data() { return this.nodeValue; }
}
class Comment extends Node { constructor(doc, v) { super(doc, 8, '#comment'); this.nodeValue = String(v); } get textContent() { return ''; } }
class Fragment extends Node { constructor(doc) { super(doc, 11, '#document-fragment'); } }
class Element extends Node {
  constructor(doc, tag) {
    super(doc, 1, tag.toUpperCase()); this.tagName = this.nodeName; this._attrs = new Map(); this.style = { setProperty() {}, removeProperty() {} };
    if (this.tagName === 'TEMPLATE') this.content = new Fragment(doc);
  }
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value })); }
  getAttribute(n) { n = n.toLowerCase(); return this._attrs.has(n) ? this._attrs.get(n) : null; }
  setAttribute(n, v) { this._attrs.set(n.toLowerCase(), String(v)); }
  removeAttribute(n) { this._attrs.delete(n.toLowerCase()); }
  hasAttribute(n) { return this._attrs.has(n.toLowerCase()); }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get classList() {
    const el = this, list = () => el.className.split(/\s+/).filter(Boolean);
    return {
      contains: (c) => list().includes(c),
      add: (...cs) => el.setAttribute('class', [...new Set(list().concat(cs))].join(' ')),
      remove: (...cs) => el.setAttribute('class', list().filter((x) => !cs.includes(x)).join(' ')),
      toggle: (c, force) => { const on = force === undefined ? !list().includes(c) : !!force; if (on) el.classList.add(c); else el.classList.remove(c); return on; },
    };
  }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }
  get hidden() { return this.hasAttribute('hidden'); }
  get checked() { return this._checked !== undefined ? this._checked : this.hasAttribute('checked'); }
  set checked(v) { this._checked = !!v; }
  get value() {
    if (this._value !== undefined) return this._value;
    if (this.tagName === 'TEXTAREA') return this.textContent;
    if (this.tagName === 'SELECT') {
      const opts = this.querySelectorAll('option'), sel = opts.find((o) => o.hasAttribute('selected')) || opts[0];
      return sel ? sel.value : '';
    }
    if (this.tagName === 'OPTION') return this.hasAttribute('value') ? this.getAttribute('value') : this.textContent;
    return this.getAttribute('value') || '';
  }
  set value(v) { this._value = String(v); if (this.tagName !== 'SELECT') this.selectionStart = this.selectionEnd = this._value.length; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  focus() { if (this.isConnected) this.ownerDocument._active = this; }
  blur() { if (this.ownerDocument._active === this) this.ownerDocument._active = null; }
  click() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, left: 0, width: 800, height: 20, bottom: 20, right: 800 }; }
  get clientWidth() { return 800; }
  get clientHeight() { return 600; }
  matches(sel) { return matches(this, sel, null); }
  closest(sel) { let n = this; while (n && n.nodeType === 1) { if (matches(n, sel, null)) return n; n = n.parentNode; } return null; }
  get innerHTML() { return this.childNodes.map(serialize).join(''); }
  set innerHTML(html) {
    const target = this.tagName === 'TEMPLATE' ? this.content : this;
    target.childNodes.slice().forEach((c) => target.removeChild(c));
    parseInto(this.ownerDocument, target, String(html));
  }
  get outerHTML() { return serialize(this); }
}
function serialize(n) {
  if (n.nodeType === 3) return escText(n.nodeValue);
  if (n.nodeType !== 1) return '';
  const tag = n.tagName.toLowerCase();
  const open = '<' + tag + n.attributes.map((a) => ' ' + a.name + '="' + escAttr(a.value) + '"').join('') + '>';
  return VOID.has(tag) ? open : open + n.childNodes.map(serialize).join('') + '</' + tag + '>';
}
function walk(n, fn) { n.childNodes.forEach((c) => { fn(c); walk(c, fn); }); }

// ── Selectors ──
function compound(src) {
  const parts = [], re = /([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w:-]+)\s*(?:([\^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]|(\*)/g;
  let found, at = 0;
  while ((found = re.exec(src))) {
    const m = found;
    if (m.index !== at) throw new Error('fakedom: unsupported selector ' + src);
    at = re.lastIndex;
    if (m[1]) parts.push((n) => n.tagName === m[1].toUpperCase());
    else if (m[2]) parts.push((n) => n.id === m[2]);
    else if (m[3]) parts.push((n) => n.classList.contains(m[3]));
    else if (m[4]) {
      const name = m[4], op = m[5], val = m[6] !== undefined ? m[6] : m[7] !== undefined ? m[7] : m[8];
      parts.push((n) => {
        const v = n.getAttribute(name);
        if (v === null) return false;
        if (!op) return true;
        return op === '=' ? v === val : op === '^=' ? v.startsWith(val) : op === '$=' ? v.endsWith(val) : v.includes(val);
      });
    }
  }
  if (at !== src.length) throw new Error('fakedom: unsupported selector ' + src);
  return (n) => n.nodeType === 1 && parts.every((p) => p(n));
}
function matches(node, sel, scope) {
  return sel.split(',').some((group) => {
    const toks = [];
    let cur = '', depth = 0, quote = '';
    for (const ch of group.trim()) {
      if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
      if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
      if (ch === '[') depth++; else if (ch === ']') depth--;
      if (!depth && (/\s/.test(ch) || ch === '>')) { if (cur) toks.push(cur); cur = ''; if (ch === '>') toks.push('>'); continue; }
      cur += ch;
    }
    if (cur) toks.push(cur);
    const steps = [];
    for (let i = 0; i < toks.length; i++) {
      if (toks[i] === '>') { steps[steps.length - 1].child = true; continue; }
      steps.push({ test: compound(toks[i]), child: false });
    }
    // Match right to left: the last step is the node itself.
    function from(n, k) {
      if (!steps[k].test(n)) return false;
      if (k === 0) return true;
      let p = n.parentNode;
      if (steps[k - 1].child) return !!p && p !== scope && p.nodeType === 1 && from(p, k - 1);
      while (p && p !== scope && p.nodeType === 1) { if (from(p, k - 1)) return true; p = p.parentNode; }
      return false;
    }
    return from(node, steps.length - 1);
  });
}

// ── Parser ──
function parseInto(doc, root, html) {
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith('<!--', i)) { const e = html.indexOf('-->', i + 4); i = e < 0 ? html.length : e + 3; continue; }
    if (html[i] === '<' && html[i + 1] === '/') {
      const e = html.indexOf('>', i), tag = html.slice(i + 2, e).trim().toUpperCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].tagName === tag) { stack.length = k; break; }
      i = e + 1; continue;
    }
    const m = html[i] === '<' && /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 64));
    if (!m) {
      let e = html.indexOf('<', i + 1); if (e < 0) e = html.length;
      top().appendChild(doc.createTextNode(decode(html.slice(i, e))));
      i = e; continue;
    }
    const tag = m[1].toLowerCase(), el = doc.createElement(tag);
    let k = i + m[0].length;
    for (;;) {
      while (k < html.length && /\s/.test(html[k])) k++;
      if (k >= html.length) break;
      if (html[k] === '>') { k++; break; }
      if (html[k] === '/') { k++; continue; }
      const n = /^[^\s"'>/=]+/.exec(html.slice(k));
      if (!n) { k++; continue; }
      k += n[0].length;
      let j = k; while (j < html.length && /\s/.test(html[j])) j++;
      let value = '';
      if (html[j] === '=') {
        k = j + 1; while (k < html.length && /\s/.test(html[k])) k++;
        const q = html[k];
        if (q === '"' || q === "'") { const e = html.indexOf(q, k + 1); value = html.slice(k + 1, e); k = e + 1; }
        else { const u = /^[^\s>]*/.exec(html.slice(k))[0]; value = u; k += u.length; }
      }
      if (!el.hasAttribute(n[0])) el.setAttribute(n[0], decode(value));
    }
    if (tag === 'option' && top().tagName === 'OPTION') stack.pop();
    if (tag === 'p' && top().tagName === 'P') stack.pop();
    top().appendChild(el);
    i = k;
    if (VOID.has(tag)) continue;
    if (RAW.has(tag)) {
      const e = html.toLowerCase().indexOf('</' + tag, i), body = html.slice(i, e < 0 ? html.length : e);
      if (body) el.appendChild(doc.createTextNode(tag === 'textarea' || tag === 'title' ? decode(body.replace(/^\n/, '')) : body));
      i = e < 0 ? html.length : html.indexOf('>', e) + 1;
      continue;
    }
    stack.push(el);
  }
}

class Document extends Node {
  constructor() {
    super(null, 9, '#document'); this.ownerDocument = this; this._active = null;
    this.documentElement = this.createElement('html'); this.appendChild(this.documentElement);
    this.head = this.createElement('head'); this.body = this.createElement('body');
    this.documentElement.appendChild(this.head); this.documentElement.appendChild(this.body);
    this.hidden = false; this.readyState = 'complete';
  }
  createElement(tag) { return new Element(this, tag); }
  createTextNode(v) { return new Text(this, v); }
  createComment(v) { return new Comment(this, v); }
  createDocumentFragment() { return new Fragment(this); }
  getElementById(id) { let hit = null; walk(this, (n) => { if (!hit && n.nodeType === 1 && n.id === id) hit = n; }); return hit; }
  get activeElement() { return this._active && this._active.isConnected ? this._active : this.body; }
  hasFocus() { return true; }
}
function fakeDocument(bodyHtml) {
  const doc = new Document();
  if (bodyHtml) doc.body.innerHTML = bodyHtml;
  return doc;
}
// A descriptor of the focused element for assertions: '#id', 'k:data-key' or the tag.
function focusName(doc) {
  const a = doc.activeElement;
  if (!a || a === doc.body) return 'body';
  return a.getAttribute('data-key') ? 'k:' + a.getAttribute('data-key') : a.id ? '#' + a.id : a.tagName.toLowerCase();
}
module.exports = { fakeDocument, focusName, decode };
