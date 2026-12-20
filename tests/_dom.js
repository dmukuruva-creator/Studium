'use strict';
// C24: a small reader for rendered markup, for pins that inspect what a view would put in the
// DOM (no DOM library is available). tags(html) lists every start tag with its attributes
// entity-decoded, as a browser would read them; dispatch(...) feeds an element's data action
// through the app's own delegated dispatcher (_uiDispatch).
function decode(s) {
  return String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function tags(html) {
  const out = [];
  let i = 0;
  while ((i = html.indexOf('<', i)) >= 0) {
    const m = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 80));
    if (!m) { i++; continue; }
    let k = i + m[0].length;
    const attrs = {}, order = [];
    for (;;) {
      while (k < html.length && /\s/.test(html[k])) k++;
      if (k >= html.length) break;
      if (html[k] === '>') { k++; break; }
      if (html[k] === '/') { k++; continue; }
      const n = /^[^\s"'>/=]+/.exec(html.slice(k));
      if (!n) { k++; continue; }
      const name = n[0].toLowerCase();
      k += n[0].length;
      let j = k;
      while (j < html.length && /\s/.test(html[j])) j++;
      let value = '';
      if (html[j] === '=') {
        k = j + 1;
        while (k < html.length && /\s/.test(html[k])) k++;
        const q = html[k];
        if (q === '"' || q === "'") {
          const e = html.indexOf(q, k + 1);
          value = html.slice(k + 1, e < 0 ? html.length : e);
          k = e < 0 ? html.length : e + 1;
        } else {
          const u = /^[^\s>]*/.exec(html.slice(k))[0];
          value = u; k += u.length;
        }
      }
      if (!Object.prototype.hasOwnProperty.call(attrs, name)) { attrs[name] = decode(value); order.push(name); }
    }
    out.push({ tag: m[1].toLowerCase(), attrs, order });
    i = k;
  }
  return out;
}
const ACT_EVENTS = { 'data-act': 'click', 'data-act-change': 'change', 'data-act-input': 'input', 'data-act-enter': 'keydown' };
// Every data action in html, in document order: { tag, attr, name, args, el }.
function actions(html) {
  const out = [];
  tags(html).forEach((t) => {
    Object.keys(ACT_EVENTS).forEach((attr) => {
      if (t.attrs[attr] === undefined) return;
      let args;
      try { args = JSON.parse(t.attrs['data-args'] || '[]'); } catch (e) { args = e; }
      out.push({ tag: t, attr, name: t.attrs[attr], args });
    });
  });
  return out;
}
// Fires one action through ctx._uiDispatch with a fake element and event, as the browser would.
function dispatch(ctx, action, fields = {}) {
  const attrs = action.tag.attrs;
  const el = Object.assign({ disabled: false, value: '', checked: false }, fields, {
    getAttribute: (n) => (Object.prototype.hasOwnProperty.call(attrs, n) ? attrs[n] : null),
    closest: (sel) => (Object.prototype.hasOwnProperty.call(attrs, sel.replace(/^\[|\]$/g, '')) ? el : null),
  });
  const ev = { type: ACT_EVENTS[action.attr], key: 'Enter', target: el, stopped: false, prevented: false,
    stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
  ctx.__ev = ev;
  const ran = require('vm').runInContext('_uiDispatch(__ev)', ctx);
  return { ran, ev, el };
}
module.exports = { decode, tags, actions, dispatch };
