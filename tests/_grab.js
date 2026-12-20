'use strict';
// Shared extractor: tests pull top-level functions out of studium.html and run them in `vm`.
// grab(name) returns exactly one declaration, brace-matched (strings, templates, comments and
// regex literals skipped), so no suite depends on whatever code happens to follow it.
const fs = require('fs'), path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'studium.html'), 'utf8');

function bodyEnd(src, i) {
  let depth = 0, prev = '';
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (c === '/' && src[k + 1] === '/') { k = src.indexOf('\n', k); continue; }
    if (c === '/' && src[k + 1] === '*') { k = src.indexOf('*/', k + 2) + 1; continue; }
    if (c === '"' || c === "'") { for (k++; k < src.length && src[k] !== c; k++) if (src[k] === '\\') k++; prev = c; continue; }
    if (c === '`') {
      let open = 0;
      for (k++; k < src.length; k++) {
        if (src[k] === '\\') { k++; continue; }
        if (src[k] === '`' && !open) break;
        if (src[k] === '$' && src[k + 1] === '{') { open++; k++; } else if (src[k] === '}' && open) open--;
      }
      prev = '`'; continue;
    }
    if (c === '/' && (/[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /(?:^|[^\w$])(?:return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)\s*$/.test(src.slice(Math.max(0, k - 12), k)))) {
      let cls = false;
      for (k++; k < src.length; k++) {
        if (src[k] === '\\') { k++; continue; }
        if (src[k] === '[') cls = true; else if (src[k] === ']') cls = false; else if (src[k] === '/' && !cls) break;
      }
      while (/[a-z]/.test(src[k + 1])) k++;
      prev = '/'; continue;
    }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return k;
    if (!/\s/.test(c)) prev = c;
  }
  throw new Error('unbalanced body');
}

function grab(name, src = SRC) {
  const m = new RegExp('(^|\\n)((?:async )?function ' + name.replace(/[$]/g, '\\$&') + '\\s*\\([^)]*\\)\\s*\\{)').exec(src);
  if (!m) throw new Error('Could not find function ' + name + ' in studium.html');
  const start = m.index + m[1].length;
  return src.slice(start, bodyEnd(src, start + m[2].length - 1) + 1) + '\n';
}

// Self-check: a regex literal after a keyword must not be read as division (cycle 13 audit).
if (grab('f', 'function f(s) {\n  return /}/.test(s);\n}\n') !== 'function f(s) {\n  return /}/.test(s);\n}\n') throw new Error('_grab: regex after keyword mis-extracted');

// C17: the token-economy helpers that callAI and every transport now call (cap check, volatile
// split, usage normalisers, ledger). Fixtures that load those functions load these with them.
const ECONOMY_HELPERS = ['_estTokens', '_splitVolatile', '_flatUser', '_anthropicUserContent', '_anthropicUsage',
  '_openaiUsage', '_googleUsage', '_logUsage', '_logStream', '_usageToday', '_capCheck', '_syncUsageLog', '_reserveUsage', '_settleUsage'];
function economySource(src = SRC) {
  return src.slice(src.indexOf('var ROTATE_AT_TOKENS'), src.indexOf('function _estTokens'))
    + "var lsSet = typeof lsSet === 'function' ? lsSet : function() {};\n"
    + ECONOMY_HELPERS.map((n) => grab(n, src)).join('');
}

// C23-T2: the card task-metadata vocabulary and helpers that the card editor, the new-card
// form and _newSelfCard call. Fixtures that load those functions load these with them.
const CARD_TASK_HELPERS = ['_cardKind', '_cardKindLabel', '_applyCardTaskFields', '_cardKindOptions',
  '_cardNeedsAttempt', '_cardRevealAllowed', '_autoRatingPermitted', '_attemptProvenance', '_cardAttemptFor', '_cardAttemptState'];
function cardTaskSource(src = SRC) {
  const m = /\nvar CARD_KINDS = [^\n]*\n/.exec(src);
  if (!m) throw new Error('Could not find CARD_KINDS in studium.html');
  return m[0] + CARD_TASK_HELPERS.map((n) => grab(n, src)).join('');
}

// C24-T1: the data-action helper and its table. Fixtures that render a control which acts on data
// (an id, a topic, a tab) load these, since such controls carry data-act and data-args, not code.
function uiActionSource(src = SRC) {
  const attrs = /\nvar UI_ACT_ATTRS = [^\n]*\n/.exec(src), table = /\nvar UI_ACTIONS = \{[\s\S]*?\n\};\n/.exec(src);
  if (!attrs || !table) throw new Error('Could not find UI_ACT_ATTRS / UI_ACTIONS in studium.html');
  return attrs[0] + grab('_act', src) + table[0];
}

module.exports = { SRC, grab, economySource, cardTaskSource, uiActionSource };
