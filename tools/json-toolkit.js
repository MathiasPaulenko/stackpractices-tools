/* JSON Toolkit — format, validate and diff JSON entirely in the browser. */
(function () {
  'use strict';

  var root = document.getElementById('jt-root');
  if (!root) return;

  var i18nEl = document.getElementById('jt-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  function tr(key, vars) {
    var s = t[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.replace('{' + k + '}', vars[k]); });
    return s;
  }

  var els = {
    input: document.getElementById('jt-input'),
    inputB: document.getElementById('jt-input-b'),
    wrapB: document.getElementById('jt-wrap-b'),
    indent: document.getElementById('jt-indent'),
    sortKeys: document.getElementById('jt-sort-keys'),
    btnMinify: document.getElementById('jt-minify'),
    btnCopy: document.getElementById('jt-copy'),
    btnDownload: document.getElementById('jt-download'),
    btnShare: document.getElementById('jt-share'),
    output: document.getElementById('jt-output'),
    status: document.getElementById('jt-status'),
    stats: document.getElementById('jt-stats'),
    modeFormat: document.getElementById('jt-mode-format'),
    modeDiff: document.getElementById('jt-mode-diff'),
    modeSchema: document.getElementById('jt-mode-schema'),
    modeQuery: document.getElementById('jt-mode-query'),
    labelB: document.getElementById('jt-input-b-label'),
    inputALabel: document.getElementById('jt-input-a-label'),
    outputTitle: document.getElementById('jt-output-title'),
  };

  var state = {
    mode: 'format',
    indent: '2',
    sortKeys: false,
  };

  /* ---------- parsing & validation ---------- */

  function stripBom(s) {
    return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
  }

  function parseErrorInfo(input, err) {
    var msg = err.message || String(err);
    var line = null, col = null;
    var m = msg.match(/line (\d+) column (\d+)/i);
    if (m) {
      line = parseInt(m[1], 10); col = parseInt(m[2], 10);
    } else {
      var mp = msg.match(/position (\d+)/i);
      if (mp) {
        var pos = parseInt(mp[1], 10);
        line = 1; col = 1;
        for (var i = 0; i < Math.min(pos, input.length); i++) {
          if (input[i] === '\n') { line++; col = 1; } else { col++; }
        }
      }
    }
    var snippet = '';
    if (line) {
      var lines = input.split('\n');
      if (lines[line - 1] !== undefined) {
        snippet = lines[line - 1].trim();
        if (snippet.length > 90) snippet = snippet.slice(0, 90) + '…';
      }
    }
    return { message: msg, line: line, col: col, snippet: snippet };
  }

  function sortKeysDeep(val) {
    if (Array.isArray(val)) return val.map(sortKeysDeep);
    if (val !== null && typeof val === 'object') {
      var out = {};
      Object.keys(val).sort().forEach(function (k) { out[k] = sortKeysDeep(val[k]); });
      return out;
    }
    return val;
  }

  function statsOf(val, raw) {
    var keys = 0, depth = 0;
    (function walk(v, d) {
      if (d > depth) depth = d;
      if (Array.isArray(v)) v.forEach(function (item) { walk(item, d + 1); });
      else if (v !== null && typeof v === 'object') {
        Object.keys(v).forEach(function (k) { keys++; walk(v[k], d + 1); });
      }
    })(val, 1);
    return { keys: keys, depth: depth, bytes: new Blob([raw]).size };
  }

  /* ---------- safe syntax highlighting (DOM construction, no innerHTML) ---------- */

  var TOKEN_RE = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

  function span(cls, text) {
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function renderHighlighted(container, jsonText) {
    container.textContent = '';
    var last = 0;
    TOKEN_RE.lastIndex = 0;
    var match;
    while ((match = TOKEN_RE.exec(jsonText)) !== null) {
      if (match.index > last) container.appendChild(document.createTextNode(jsonText.slice(last, match.index)));
      if (match[1] !== undefined) {
        container.appendChild(span(match[2] ? 'jt-key' : 'jt-string', match[1]));
        if (match[2]) container.appendChild(document.createTextNode(match[2]));
      } else if (/^(true|false|null)$/.test(match[0])) {
        container.appendChild(span('jt-literal', match[0]));
      } else {
        container.appendChild(span('jt-number', match[0]));
      }
      last = TOKEN_RE.lastIndex;
    }
    if (last < jsonText.length) container.appendChild(document.createTextNode(jsonText.slice(last)));
  }

  /* ---------- semantic diff ---------- */

  function typeOf(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'array';
    return typeof v;
  }

  function shortVal(v) {
    var s;
    try { s = JSON.stringify(v); } catch (e) { s = String(v); }
    if (s === undefined) s = String(v);
    return s.length > 80 ? s.slice(0, 80) + '…' : s;
  }

  var MAX_CHANGES = 500;

  function diffValues(a, b, path, out) {
    if (out.length >= MAX_CHANGES) return;
    var ta = typeOf(a), tb = typeOf(b);
    if (ta !== tb) {
      out.push({ type: 'changed', path: path, from: shortVal(a), to: shortVal(b) });
      return;
    }
    if (ta === 'object') {
      var keys = {};
      Object.keys(a).forEach(function (k) { keys[k] = true; });
      Object.keys(b).forEach(function (k) { keys[k] = true; });
      Object.keys(keys).sort().forEach(function (k) {
        var p = path ? path + '.' + k : k;
        if (!(k in a)) out.push({ type: 'added', path: p, to: shortVal(b[k]) });
        else if (!(k in b)) out.push({ type: 'removed', path: p, from: shortVal(a[k]) });
        else diffValues(a[k], b[k], p, out);
      });
      return;
    }
    if (ta === 'array') {
      var len = Math.max(a.length, b.length);
      for (var i = 0; i < len; i++) {
        var p = path + '[' + i + ']';
        if (i >= a.length) out.push({ type: 'added', path: p, to: shortVal(b[i]) });
        else if (i >= b.length) out.push({ type: 'removed', path: p, from: shortVal(a[i]) });
        else diffValues(a[i], b[i], p, out);
        if (out.length >= MAX_CHANGES) return;
      }
      return;
    }
    if (a !== b) out.push({ type: 'changed', path: path, from: shortVal(a), to: shortVal(b) });
  }

  /* ---------- schema inference ---------- */

  function detectFormat(str) {
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(str)) return 'email';
    if (/^https?:\/\/.+/.test(str)) return 'uri';
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(str)) return 'date-time';
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return 'date';
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(str)) return 'uuid';
    return null;
  }

  function baseSchema(val) {
    if (val === null) return { type: 'null' };
    if (Array.isArray(val)) {
      var items = null;
      val.forEach(function (item) {
        var is = baseSchema(item);
        items = items === null ? is : mergeSchemas(items, is);
      });
      var arrOut = { type: 'array' };
      if (items) arrOut.items = items;
      return arrOut;
    }
    if (typeof val === 'object') {
      var props = {}, required = [];
      Object.keys(val).forEach(function (k) {
        props[k] = baseSchema(val[k]);
        required.push(k);
      });
      var objOut = { type: 'object', properties: props };
      if (required.length) objOut.required = required.sort();
      return objOut;
    }
    if (typeof val === 'string') {
      var strOut = { type: 'string' };
      var fmt = detectFormat(val);
      if (fmt) strOut.format = fmt;
      return strOut;
    }
    if (typeof val === 'number') return { type: Number.isInteger(val) ? 'integer' : 'number' };
    if (typeof val === 'boolean') return { type: 'boolean' };
    return {};
  }

  function mergeSchemas(a, b) {
    if (JSON.stringify(a) === JSON.stringify(b)) return a;
    if (a.type !== b.type) {
      var types = [];
      [a.type, b.type].forEach(function (t) {
        if (Array.isArray(t)) t.forEach(function (x) { if (types.indexOf(x) < 0) types.push(x); });
        else if (t && types.indexOf(t) < 0) types.push(t);
      });
      var nonNumeric = types.filter(function (t) { return t !== 'integer' && t !== 'number'; });
      var hasInt = types.indexOf('integer') >= 0, hasNum = types.indexOf('number') >= 0;
      var finalTypes = nonNumeric.slice();
      if (hasNum || hasInt) finalTypes.push(hasNum ? 'number' : 'integer');
      return { type: finalTypes.length === 1 ? finalTypes[0] : finalTypes.sort() };
    }
    if (a.type === 'object') {
      var props = {}, req = [];
      Object.keys(a.properties || {}).forEach(function (k) {
        if (b.properties && k in b.properties) props[k] = mergeSchemas(a.properties[k], b.properties[k]);
        else props[k] = a.properties[k];
      });
      Object.keys(b.properties || {}).forEach(function (k) {
        if (!(a.properties && k in a.properties)) props[k] = b.properties[k];
      });
      Object.keys(props).forEach(function (k) {
        if ((a.required || []).indexOf(k) >= 0 && (b.required || []).indexOf(k) >= 0) req.push(k);
      });
      var objMerged = { type: 'object', properties: props };
      if (req.length) objMerged.required = req.sort();
      return objMerged;
    }
    if (a.type === 'array' && a.items && b.items) return { type: 'array', items: mergeSchemas(a.items, b.items) };
    if (a.type === 'string' && a.format !== b.format) return { type: 'string' };
    return a;
  }

  function generateSchema(val) {
    var base = baseSchema(val);
    var out = { '$schema': 'https://json-schema.org/draft/2020-12/schema' };
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    return out;
  }

  /* ---------- JSONPath subset ---------- */

  function tokenizePath(path) {
    var tokens = [], i = 0;
    if (path[0] === '$') i = 1;
    while (i < path.length) {
      if (path.slice(i, i + 2) === '..') {
        var m = /^\.\.([A-Za-z_$][\w$]*|\*)/.exec(path.slice(i));
        if (!m) throw new Error('Bad recursive descent at position ' + i);
        tokens.push({ op: 'recursive', key: m[1] });
        i += m[0].length;
      } else if (path[i] === '.') {
        var m2 = /^\.([A-Za-z_$][\w$]*|\*)/.exec(path.slice(i));
        if (!m2) throw new Error('Bad property at position ' + i);
        tokens.push({ op: 'child', key: m2[1] });
        i += m2[0].length;
      } else if (path[i] === '[') {
        var end = path.indexOf(']', i);
        if (end < 0) throw new Error('Unclosed bracket at position ' + i);
        var inner = path.slice(i + 1, end).trim();
        if (inner === '*') tokens.push({ op: 'wildcard' });
        else if (/^-?\d+$/.test(inner)) tokens.push({ op: 'index', index: parseInt(inner, 10) });
        else if (/^'.*'$/.test(inner) || /^".*"$/.test(inner)) tokens.push({ op: 'child', key: inner.slice(1, -1) });
        else if (inner[0] === '?') tokens.push({ op: 'filter', expr: inner.slice(1).replace(/^\(|\)$/g, '') });
        else throw new Error('Unsupported bracket: [' + inner + ']');
        i = end + 1;
      } else {
        throw new Error('Unexpected character at position ' + i);
      }
    }
    return tokens;
  }

  function parseLiteral(raw) {
    var s = raw.trim();
    if ((s[0] === '\'' && s[s.length - 1] === '\'') || (s[0] === '"' && s[s.length - 1] === '"')) return s.slice(1, -1);
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s === 'null') return null;
    if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return parseFloat(s);
    return s;
  }

  function compareOp(lv, op, rv) {
    if (op === '==' || op === '!=') {
      var eq = typeof lv === typeof rv && lv === rv;
      return op === '==' ? eq : !eq;
    }
    var ln = parseFloat(lv), rn = parseFloat(rv);
    if (op === '<') return ln < rn;
    if (op === '>') return ln > rn;
    if (op === '<=') return ln <= rn;
    if (op === '>=') return ln >= rn;
    return false;
  }

  function evalFilter(item, expr) {
    var m = /^@\.([\w$]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/.exec(expr.trim());
    if (!m) {
      var m2 = /^@\.([\w$]+)$/.exec(expr.trim());
      if (m2) return item && typeof item === 'object' && item[m2[1]] !== undefined && item[m2[1]] !== null && item[m2[1]] !== false;
      return false;
    }
    if (!item || typeof item !== 'object') return false;
    var lv = item[m[1]];
    if (lv === undefined) return false;
    var rv = parseLiteral(m[3]);
    return compareOp(lv, m[2], rv);
  }

  function descendAll(node, key, acc) {
    if (node !== null && typeof node === 'object') {
      if (key === '*') {
        Object.keys(node).forEach(function (k) { acc.push(node[k]); });
      } else if (!Array.isArray(node) && key in node) {
        acc.push(node[key]);
      }
      Object.keys(node).forEach(function (k) { descendAll(node[k], key, acc); });
    }
  }

  function applyToken(nodes, token) {
    var out = [];
    nodes.forEach(function (node) {
      if (node === null || node === undefined) return;
      if (token.op === 'child') {
        if (token.key === '*') {
          if (typeof node === 'object') Object.keys(node).forEach(function (k) { out.push(node[k]); });
        } else if (typeof node === 'object' && token.key in node) {
          out.push(node[token.key]);
        }
      } else if (token.op === 'wildcard') {
        if (typeof node === 'object') Object.keys(node).forEach(function (k) { out.push(node[k]); });
      } else if (token.op === 'index') {
        if (Array.isArray(node)) {
          var idx = token.index < 0 ? node.length + token.index : token.index;
          if (idx >= 0 && idx < node.length) out.push(node[idx]);
        }
      } else if (token.op === 'recursive') {
        descendAll(node, token.key, out);
      } else if (token.op === 'filter') {
        if (Array.isArray(node)) node.forEach(function (item) { if (evalFilter(item, token.expr)) out.push(item); });
        else if (typeof node === 'object') Object.keys(node).forEach(function (k) { var item = node[k]; if (item && typeof item === 'object' && evalFilter(item, token.expr)) out.push(item); });
      }
    });
    return out;
  }

  function evalJsonPath(data, path) {
    var tokens = tokenizePath(path.trim());
    var nodes = [data];
    tokens.forEach(function (token) { nodes = applyToken(nodes, token); });
    return nodes;
  }

  /* ---------- rendering ---------- */

  function setStatus(kind, htmlNodes) {
    els.status.textContent = '';
    var badge = document.createElement('span');
    badge.className = kind === 'ok'
      ? 'inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800'
      : kind === 'err'
        ? 'inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800'
        : 'inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600';
    htmlNodes.forEach(function (n) { badge.appendChild(n); });
    els.status.appendChild(badge);
  }

  function textNode(s) { return document.createTextNode(s); }

  function currentOutputText() {
    return els.output.textContent || '';
  }

  function indentString() {
    if (state.indent === 'tab') return '\t';
    return parseInt(state.indent, 10);
  }

  function renderFormat() {
    var input = els.input.value;
    if (!input.trim()) {
      els.output.textContent = '';
      setStatus('neutral', [textNode(tr('emptyState'))]);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var parsed;
    try {
      parsed = JSON.parse(stripBom(input));
    } catch (err) {
      var info = parseErrorInfo(input, err);
      els.output.textContent = '';
      var msg = tr('invalidJson');
      if (info.line) msg += ' — ' + tr('errorAt', { line: info.line, col: info.col });
      var nodes = [textNode(msg)];
      setStatus('err', nodes);
      var detail = document.createElement('div');
      detail.className = 'mt-3 rounded-lg border border-red-200 bg-red-50 p-4';
      var p1 = document.createElement('p');
      p1.className = 'text-sm font-medium text-red-800';
      p1.textContent = info.message;
      detail.appendChild(p1);
      if (info.snippet) {
        var p2 = document.createElement('p');
        p2.className = 'mt-2 text-xs text-red-700';
        p2.textContent = tr('offendingLine') + ':';
        var code = document.createElement('code');
        code.className = 'mt-1 block rounded bg-red-100 px-2 py-1 font-mono text-xs text-red-900';
        code.textContent = info.snippet;
        detail.appendChild(p2);
        detail.appendChild(code);
      }
      els.output.appendChild(detail);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }

    if (state.sortKeys) parsed = sortKeysDeep(parsed);
    var formatted = JSON.stringify(parsed, null, indentString());
    renderHighlighted(els.output, formatted);

    var st = statsOf(parsed, formatted);
    setStatus('ok', [textNode(tr('validJson'))]);
    els.stats.textContent = tr('statsLine', {
      keys: st.keys,
      depth: st.depth,
      size: st.bytes < 1024 ? st.bytes + ' B' : (st.bytes / 1024).toFixed(1) + ' KB',
    });
    updateButtons(true);
  }

  function renderDiff() {
    var aRaw = els.input.value, bRaw = els.inputB.value;
    if (!aRaw.trim() && !bRaw.trim()) {
      els.output.textContent = '';
      setStatus('neutral', [textNode(tr('emptyDiff'))]);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var a, b;
    try { a = JSON.parse(stripBom(aRaw)); } catch (errA) {
      var ia = parseErrorInfo(aRaw, errA);
      setStatus('err', [textNode(tr('invalidA') + (ia.line ? ' — ' + tr('errorAt', { line: ia.line, col: ia.col }) : ''))]);
      els.output.textContent = '';
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    try { b = JSON.parse(stripBom(bRaw)); } catch (errB) {
      var ib = parseErrorInfo(bRaw, errB);
      setStatus('err', [textNode(tr('invalidB') + (ib.line ? ' — ' + tr('errorAt', { line: ib.line, col: ib.col }) : ''))]);
      els.output.textContent = '';
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }

    var changes = [];
    diffValues(a, b, '', changes);
    els.output.textContent = '';

    if (!changes.length) {
      setStatus('ok', [textNode(tr('diffIdentical'))]);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }

    var counts = { added: 0, removed: 0, changed: 0 };
    changes.forEach(function (c) { counts[c.type]++; });
    setStatus('neutral', [textNode(tr('diffSummary', counts))]);

    var colors = {
      added: 'border-emerald-200 bg-emerald-50',
      removed: 'border-red-200 bg-red-50',
      changed: 'border-amber-200 bg-amber-50',
    };
    var labelColors = {
      added: 'bg-emerald-200 text-emerald-900',
      removed: 'bg-red-200 text-red-900',
      changed: 'bg-amber-200 text-amber-900',
    };

    var list = document.createElement('div');
    list.className = 'space-y-2';
    changes.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'rounded-lg border px-3 py-2 text-sm ' + colors[c.type];

      var head = document.createElement('div');
      head.className = 'flex flex-wrap items-center gap-2';
      var tag = document.createElement('span');
      tag.className = 'rounded px-1.5 py-0.5 text-xs font-bold uppercase ' + labelColors[c.type];
      tag.textContent = tr('diff_' + c.type);
      var pathEl = document.createElement('code');
      pathEl.className = 'font-mono text-xs font-semibold text-slate-900';
      pathEl.textContent = c.path || '(root)';
      head.appendChild(tag);
      head.appendChild(pathEl);
      row.appendChild(head);

      if (c.type === 'changed') {
        var vals = document.createElement('div');
        vals.className = 'mt-1 font-mono text-xs';
        var oldV = document.createElement('div');
        oldV.className = 'text-red-700';
        oldV.textContent = '− ' + c.from;
        var newV = document.createElement('div');
        newV.className = 'text-emerald-700';
        newV.textContent = '+ ' + c.to;
        vals.appendChild(oldV);
        vals.appendChild(newV);
        row.appendChild(vals);
      } else if (c.type === 'added') {
        var vA = document.createElement('div');
        vA.className = 'mt-1 font-mono text-xs text-emerald-700';
        vA.textContent = '+ ' + c.to;
        row.appendChild(vA);
      } else {
        var vR = document.createElement('div');
        vR.className = 'mt-1 font-mono text-xs text-red-700';
        vR.textContent = '− ' + c.from;
        row.appendChild(vR);
      }
      list.appendChild(row);
    });

    if (changes.length >= MAX_CHANGES) {
      var note = document.createElement('p');
      note.className = 'mt-2 text-xs text-slate-500';
      note.textContent = tr('diffTruncated', { max: MAX_CHANGES });
      list.appendChild(note);
    }

    els.output.appendChild(list);
    els.stats.textContent = '';
    updateButtons(true);
  }

  function parseOrError(raw, labelKey) {
    try {
      return { value: JSON.parse(stripBom(raw)) };
    } catch (err) {
      var info = parseErrorInfo(raw, err);
      return { error: tr(labelKey) + (info.line ? ' — ' + tr('errorAt', { line: info.line, col: info.col }) : '') };
    }
  }

  function renderSchema() {
    var input = els.input.value;
    if (!input.trim()) {
      els.output.textContent = '';
      setStatus('neutral', [textNode(tr('emptyState'))]);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var res = parseOrError(input, 'invalidJson');
    if (res.error) {
      setStatus('err', [textNode(res.error)]);
      els.output.textContent = '';
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var schema = generateSchema(res.value);
    var text = JSON.stringify(schema, null, parseInt(state.indent, 10) || 2);
    renderHighlighted(els.output, text);
    setStatus('ok', [textNode(tr('schemaReady'))]);
    var typeCount = (text.match(/"type"/g) || []).length;
    els.stats.textContent = tr('schemaStats', { types: typeCount });
    updateButtons(true);
  }

  function renderQuery() {
    var input = els.input.value, query = els.inputB.value;
    if (!input.trim() && !query.trim()) {
      els.output.textContent = '';
      setStatus('neutral', [textNode(tr('emptyQuery'))]);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    if (!query.trim() || !input.trim()) {
      els.output.textContent = '';
      setStatus('neutral', [textNode(tr('emptyQuery'))]);
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var res = parseOrError(input, 'invalidJson');
    if (res.error) {
      setStatus('err', [textNode(res.error)]);
      els.output.textContent = '';
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var matches;
    try {
      matches = evalJsonPath(res.value, query);
    } catch (err) {
      setStatus('err', [textNode(tr('badQuery') + ': ' + err.message)]);
      els.output.textContent = '';
      els.stats.textContent = '';
      updateButtons(false);
      return;
    }
    var text = JSON.stringify(matches, null, parseInt(state.indent, 10) || 2);
    renderHighlighted(els.output, text);
    setStatus(matches.length ? 'ok' : 'neutral', [textNode(tr('queryResults', { count: matches.length }))]);
    els.stats.textContent = '';
    updateButtons(true);
  }

  function render() {
    if (state.mode === 'diff') renderDiff();
    else if (state.mode === 'schema') renderSchema();
    else if (state.mode === 'query') renderQuery();
    else renderFormat();
    syncHash();
  }

  /* ---------- mode & options ---------- */

  function setMode(mode) {
    state.mode = mode;
    var isDiff = mode === 'diff';
    var isQuery = mode === 'query';
    var isFormat = mode === 'format';
    var needsB = isDiff || isQuery;
    els.wrapB.classList.toggle('hidden', !needsB);
    els.btnMinify.classList.toggle('hidden', !isFormat);
    els.sortKeys.parentElement.classList.toggle('hidden', !isFormat);
    els.indent.disabled = isDiff;
    els.inputALabel.textContent = tr(isDiff ? 'inputALabelDiff' : 'inputALabelFormat');
    els.labelB.textContent = tr(isQuery ? 'inputBLabelQuery' : 'inputBLabelDiff');
    els.outputTitle.textContent = tr(isDiff ? 'outputTitleDiff' : isQuery ? 'outputTitleQuery' : mode === 'schema' ? 'outputTitleSchema' : 'outputTitleFormat');

    [els.modeFormat, els.modeDiff, els.modeSchema, els.modeQuery].forEach(function (btn) {
      if (!btn) return;
      var btnMode = btn.getAttribute('data-mode');
      var active = btnMode === mode;
      btn.className = active
        ? 'rounded-lg px-4 py-2 text-sm font-semibold bg-brand-600 text-white'
        : 'rounded-lg px-4 py-2 text-sm font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100';
    });
    render();
  }

  function updateButtons(hasOutput) {
    els.btnCopy.disabled = !hasOutput;
    els.btnDownload.disabled = !hasOutput;
  }

  /* ---------- hash state ---------- */

  function syncHash() {
    var payload = { mode: state.mode, indent: state.indent, sort: state.sortKeys };
    var a = els.input.value;
    var b = (state.mode === 'diff' || state.mode === 'query') ? els.inputB.value : '';
    if (a.length && a.length < 1500) payload.a = a;
    if (b && b.length < 1500) payload.b = b;
    var encoded;
    try {
      encoded = encodeURIComponent(JSON.stringify(payload));
    } catch (e) { return; }
    var base = location.pathname + location.search;
    try {
      history.replaceState(null, '', base + '#jt=' + encoded);
    } catch (e) { /* ignore */ }
  }

  function loadHash() {
    var m = location.hash.match(/#jt=([^&]+)/);
    if (!m) return;
    var payload;
    try {
      payload = JSON.parse(decodeURIComponent(m[1]));
    } catch (e) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e2) {}
      return;
    }
    if (!payload || typeof payload !== 'object') return;
    if (['diff', 'format', 'schema', 'query'].indexOf(payload.mode) >= 0) state.mode = payload.mode;
    if (payload.indent === '2' || payload.indent === '4' || payload.indent === 'tab') state.indent = payload.indent;
    if (payload.sort === true) state.sortKeys = true;
    if (typeof payload.a === 'string') els.input.value = payload.a;
    if (typeof payload.b === 'string') els.inputB.value = payload.b;
  }

  /* ---------- wire up ---------- */

  els.input.addEventListener('input', render);
  els.inputB.addEventListener('input', render);
  els.indent.addEventListener('change', function () {
    state.indent = els.indent.value;
    render();
  });
  els.sortKeys.addEventListener('change', function () {
    state.sortKeys = els.sortKeys.checked;
    render();
  });
  els.btnMinify.addEventListener('click', function () {
    try {
      var parsed = JSON.parse(stripBom(els.input.value));
      els.input.value = JSON.stringify(parsed);
      render();
    } catch (e) { /* invalid input: nothing to minify */ }
  });
  els.modeFormat.addEventListener('click', function () { setMode('format'); });
  els.modeDiff.addEventListener('click', function () { setMode('diff'); });
  if (els.modeSchema) els.modeSchema.addEventListener('click', function () { setMode('schema'); });
  if (els.modeQuery) els.modeQuery.addEventListener('click', function () { setMode('query'); });

  els.btnCopy.addEventListener('click', function () {
    var text = currentOutputText();
    if (!text) return;
    function done() {
      els.btnCopy.textContent = tr('copied');
      setTimeout(function () { els.btnCopy.textContent = tr('copyLabel'); }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {});
    }
  });

  els.btnDownload.addEventListener('click', function () {
    var text = currentOutputText();
    if (!text) return;
    var blob = new Blob([text], { type: state.mode === 'diff' ? 'text/plain' : 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = state.mode === 'diff' ? 'json-diff.txt' : 'formatted.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  els.btnShare.addEventListener('click', function () {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(location.href).then(function () {
        els.btnShare.textContent = tr('copiedLink');
        setTimeout(function () { els.btnShare.textContent = tr('shareLabel'); }, 1500);
      }, function () {});
    }
  });

  /* ---------- init ---------- */

  loadHash();
  els.indent.value = state.indent;
  els.sortKeys.checked = state.sortKeys;
  setMode(state.mode);
})();
