#!/usr/bin/env node
// Static integrity lint for studium.html — run with: node tests/lint.js
// Catches the bug classes seen in development: JS syntax errors, broken inline
// event handlers (e.g. an undefined `e` vs `event`), getElementById targets that
// are never created, typo'd S.<field> access, and duplicate function definitions.
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// An optional path lints another copy (the C24 pins plant sinks in a scratch copy).
const SRC = fs.readFileSync(process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'studium.html'), 'utf8');
let failures = 0;
function ok(label) { console.log('  ok   ' + label); }
function bad(label, lines) { failures++; console.error('  FAIL ' + label); (lines || []).forEach(function (l) { console.error('         ' + l); }); }

// 1) JS syntax — compile every inline (non-module, non-src) <script> block.
(function () {
  const blocks = [...SRC.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="module")[^>]*>([\s\S]*?)<\/script>/g)].map(function (m) { return m[1]; });
  const js = blocks.join('\n;\n');
  try { new vm.Script(js); ok('JS syntax (' + blocks.length + ' inline block(s), ' + js.length + ' chars)'); }
  catch (e) { bad('JS syntax', [e.message]); }
})();

// 2) No duplicate top-level function declarations.
(function () {
  const names = [...SRC.matchAll(/^function ([a-zA-Z_$][\w$]*)/gm)].map(function (m) { return m[1]; });
  const seen = {}, dups = [];
  names.forEach(function (n) { seen[n] = (seen[n] || 0) + 1; if (seen[n] === 2) dups.push(n); });
  dups.length ? bad('duplicate function definitions', dups) : ok('no duplicate function definitions (' + names.length + ' top-level)');
})();

// 3) Inline-handler integrity — every fn called from on*="..." must be declared.
(function () {
  const declared = new Set([...SRC.matchAll(/\bfunction\s+([a-zA-Z_$][\w$]*)/g)].map(function (m) { return m[1]; }));
  [...SRC.matchAll(/\b(?:var|const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*(?:function|\()/g)].forEach(function (m) { declared.add(m[1]); });
  const skip = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'do', 'else', 'await', 'new', 'delete', 'void', 'in', 'of', 'instanceof', 'render', 'toast', 'confirm', 'alert', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'parseInt', 'parseFloat', 'event']);
  const handlers = [...SRC.matchAll(/\bon(?:click|input|change|keydown|keyup|mousedown|mouseup|mouseleave|dragover|dragleave|drop|submit)\s*=\s*"([^"]*)"/g)].map(function (m) { return m[1]; });
  const missing = {};
  handlers.forEach(function (h) {
    [...h.matchAll(/([a-zA-Z_$][\w$]*)\s*\(/g)].forEach(function (m) {
      const fn = m[1], before = h.slice(Math.max(0, m.index - 1), m.index);
      if (skip.has(fn) || before === '.') return;
      if (!declared.has(fn)) missing[fn] = (missing[fn] || 0) + 1;
    });
  });
  const keys = Object.keys(missing);
  keys.length ? bad('inline-handler targets not defined', keys.map(function (k) { return k + ' (x' + missing[k] + ')'; }))
              : ok('inline-handler integrity (' + handlers.length + ' handlers, ' + declared.size + ' fns)');
})();

// 4) getElementById targets — every literal id looked up must be created somewhere.
(function () {
  const refs = new Set([...SRC.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(function (m) { return m[1]; }));
  function created(id) { return SRC.includes('id="' + id + '"') || SRC.includes("id='" + id + "'") || SRC.includes('id="' + id); }
  const missing = [...refs].filter(function (id) { return !created(id); });
  missing.length ? bad('getElementById targets never created', missing.map(function (i) { return '#' + i; }))
                 : ok('getElementById integrity (' + refs.size + ' ids)');
})();

// 5) State-field integrity — every S.<field> (and S['field']) must be a top-level key of the
//    `const S = {` literal (catches typos like S.quantBnaks). C24-T5: an assignment elsewhere no
//    longer declares a field. C24 audit A5: only top-level keys count (a nested key such as
//    mapSize.w or cfg.activeModel no longer declares S.w or S.activeModel); B4: bracket access with
//    a literal name is checked the same way.
function topLevelKeys(body) {
  const keys = new Set();
  let depth = 0, i = 0, expectKey = true;
  while (i < body.length) {
    const ch = body[i], two = body.slice(i, i + 2);
    if (two === '//') { const e = body.indexOf('\n', i); i = e < 0 ? body.length : e; continue; }
    if (two === '/*') { const e = body.indexOf('*/', i + 2); i = e < 0 ? body.length : e + 2; continue; }
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < body.length && body[j] !== ch) j += body[j] === '\\' ? 2 : 1;
      i = j + 1; expectKey = false; continue;
    }
    if ('{[('.includes(ch)) { depth++; i++; continue; }
    if ('}])'.includes(ch)) { depth--; i++; continue; }
    if (depth === 0 && ch === ',') { expectKey = true; i++; continue; }
    if (depth === 0 && expectKey) {
      const m = /^([a-zA-Z_$][\w$]*)\s*:/.exec(body.slice(i));
      if (m) { keys.add(m[1]); expectKey = false; i += m[0].length; continue; }
      if (!/\s/.test(ch)) expectKey = false;
    }
    i++;
  }
  return keys;
}
(function () {
  const lit = SRC.match(/const S = \{([\s\S]*?)\n\};/);
  const keys = lit ? topLevelKeys(lit[1]) : new Set();
  const reads = new Set([...SRC.matchAll(/\bS\.([a-zA-Z_$][\w$]*)/g)].map(function (m) { return m[1]; }));
  [...SRC.matchAll(/\bS\[\s*(['"`])([^'"`]+)\1\s*\]/g)].forEach(function (m) { reads.add(m[2]); });
  const undef = [...reads].filter(function (k) { return !keys.has(k); });
  undef.length ? bad('S.<field> used but not declared in the const S literal (top level)', undef.map(function (k) { return 'S.' + k; }))
              : ok('state-field integrity (' + keys.size + ' keys, ' + reads.size + ' accessed)');
})();

// 6) C24-T1 (F1): no data in inline handlers. An on*="…" attribute built in a JS string may
//    concatenate only string or number literals; ids and every other value travel in data-args
//    through _act() (UI_ACTIONS). The attribute value runs from `="` to the next `"`: the app's JS
//    strings are single-quoted, so that `"` closes the HTML attribute. Each stretch between an
//    unescaped `'` that closes the string and the `'` that reopens it is a concatenated expression.
//    C24 audit A5/B4: names match in any case (onClick); a `${` inside the value is template
//    interpolation; a value delimited by \" (inside a double-quoted JS string) may not contain an
//    unescaped " (the string closing for a concatenation); single-quoted and unquoted on*= values
//    are refused outright (write on*="…"); and an event-attribute name assembled by concatenation
//    ('on' + 'click="…') is refused.
(function () {
  const sinks = [];
  const where = function (idx, text) { return 'line ' + (SRC.slice(0, idx).split('\n').length) + ': ' + text.slice(0, 100); };
  const ATTR = /(?<![.\w$-])on[a-zA-Z]+=(\\?["'])?/g;
  let count = 0;
  for (const m of SRC.matchAll(ATTR)) {
    count++;
    const q = m[1] || '', start = m.index + m[0].length;
    if (q === '') {
      const next = SRC[start];
      if (next === undefined || /[\s=>]/.test(next)) { count--; continue; }
      sinks.push(where(m.index, 'unquoted ' + SRC.slice(m.index, m.index + 80)));
      continue;
    }
    if (q === "'" || q === "\\'") { sinks.push(where(m.index, 'single-quoted ' + SRC.slice(m.index, m.index + 80))); continue; }
    if (q === '\\"') {
      const end = SRC.indexOf('\\"', start);
      const span = SRC.slice(start, end < 0 ? SRC.length : end);
      if (/(?<!\\)"/.test(span) || span.includes('${')) sinks.push(where(m.index, m[0] + span));
      continue;
    }
    const end = SRC.indexOf('"', start);
    const span = SRC.slice(start, end < 0 ? SRC.length : end);
    if (span.includes('${')) { sinks.push(where(m.index, m[0] + span)); continue; }
    const parts = span.split(/(?<!\\)'/);
    // parts[0] is inside the string literal that holds on*=; odd parts are outside it.
    for (let i = 1; i < parts.length; i += 2) {
      const expr = parts[i].trim().replace(/^\+/, '').replace(/\+$/, '').trim();
      if (expr === '' || /^-?\d+(\.\d+)?$/.test(expr)) continue;
      sinks.push(where(m.index, m[0] + span));
      break;
    }
  }
  for (const m of SRC.matchAll(/(?<![\w$])on(['"`])\s*\+/g)) sinks.push(where(m.index, 'assembled event attribute ' + SRC.slice(m.index, m.index + 60)));
  sinks.length ? bad('inline handler concatenates a non-constant or is not on*="…" (use _act and data-args)', sinks)
               : ok('no data in inline handlers (' + count + ' on*= attributes)');
})();

// 7) C24-T1: every literal data action names an entry of UI_ACTIONS, and (C24 audit A5) every
//    entry is used: by a literal _act('name', …) or, for the few routed by a variable, by its name
//    in DYNAMIC_ACTIONS, which must itself appear as a string literal outside the table.
//    _overrideHTML(score, fn) passes 'overrideScore' and 'todayOverrideScore' to _act(fn, …).
const DYNAMIC_ACTIONS = ['overrideScore', 'todayOverrideScore'];
(function () {
  const lit = SRC.match(/\nvar UI_ACTIONS = \{([\s\S]*?)\n\};/);
  if (!lit) { bad('UI_ACTIONS table not found'); return; }
  const keys = new Set([...lit[1].matchAll(/\n\s*([A-Za-z_$][\w$]*)\s*:\s*function/g)].map(function (m) { return m[1]; }));
  const used = new Set([...SRC.matchAll(/\b_act\(\s*'([^']+)'/g)].map(function (m) { return m[1]; }));
  const missing = [...used].filter(function (n) { return !keys.has(n); });
  const outside = SRC.replace(lit[0], '');
  const dynamic = DYNAMIC_ACTIONS.filter(function (n) { return outside.includes("'" + n + "'"); });
  const unused = [...keys].filter(function (n) { return !used.has(n) && dynamic.indexOf(n) < 0; });
  if (missing.length) bad('_act() names an action missing from UI_ACTIONS', missing);
  if (unused.length) bad('UI_ACTIONS entry never referenced by _act() or a known dynamic route', unused);
  if (!missing.length && !unused.length) ok('data actions (' + used.size + ' used literally, ' + dynamic.length + ' dynamically, ' + keys.size + ' declared)');
})();

// 8) C25-T3 (DESIGN_LANGUAGE §0.3 item 1): labels are sentence case. Uppercase tracked labels
//    (.eyebrow, .qz-label, .sh, .attn-panel-hd and inline styles) made the app shout (ST-11); any
//    text-transform:uppercase or all-small-caps in source fails: in a <style> block, in a style
//    attribute written in the page or its scripts, or anywhere else in the file. C25 audit D18: a
//    comment inside the declaration (text-transform:/**/uppercase) and CSS escapes (upp\65rcase,
//    \74ext-transform) are normalised before the check. Styles built at run time from pieces are
//    not checked.
(function () {
  const lineOf = (i) => SRC.slice(0, i).split('\n').length;
  const hits = [];
  // CSS text: <style> blocks and every style="…" / style='…' value, with comments removed and
  // escapes decoded (\hex followed by one optional space, or \ and one character).
  const regions = [];
  for (const m of SRC.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) regions.push([m.index, m[1]]);
  for (const m of SRC.matchAll(/style\s*=\s*\\?(["'])([\s\S]*?)\\?\1/gi)) regions.push([m.index, m[2]]);
  const norm = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})[ \t]?/g, (x, h) => { const n = parseInt(h, 16); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; })
    .replace(/\\(.)/g, '$1').toLowerCase();
  const BAD = [/text-transform\s*:\s*uppercase/, /font-variant(?:-caps)?\s*:[^;}]*\b(?:all-small-caps|all-petite-caps)\b/];
  regions.forEach(([at, css]) => { const n = norm(css); if (BAD.some((re) => re.test(n))) hits.push('line ' + lineOf(at)); });
  // Anywhere else in the file (a setProperty or cssText string, say), the raw spellings.
  for (const m of SRC.matchAll(/text-transform\s*:(?:\s|\/\*[\s\S]*?\*\/)*uppercase|all-small-caps|all-petite-caps/gi)) hits.push('line ' + lineOf(m.index));
  const uniq = [...new Set(hits)];
  uniq.length ? bad('uppercase or all-small-caps label styling reintroduced (use sentence case)', uniq.slice(0, 8))
              : ok('no uppercase label styling');
})();

console.log('\nlint.js: ' + (failures ? failures + ' check(s) FAILED' : 'all checks passed'));
process.exit(failures ? 1 : 0);
