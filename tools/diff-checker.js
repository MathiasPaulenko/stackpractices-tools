/* Diff Checker — compare text and code entirely in the browser with a real LCS diff, word highlighting, unified patch export and secret-safe sharing. */
(function () {
  'use strict';

  const root = document.getElementById('diff-root');
  const i18nNode = document.getElementById('diff-i18n');
  if (!root || !i18nNode) return;

  const i18n = JSON.parse(i18nNode.textContent || '{}');
  const MAX_CHARS = 400000;
  const MAX_LINES = 4000;
  const MAX_INLINE_UNITS = 3000;
  const MAX_SHARE_CHARS = 8000;
  const REDACTED = '[REDACTED]';

  const $ = (selector) => root.querySelector(selector);
  const els = {
    inputA: $('#diff-input-a'),
    inputB: $('#diff-input-b'),
    example: $('#diff-example'),
    swap: $('#diff-swap'),
    clear: $('#diff-clear'),
    granularity: $('#diff-granularity'),
    view: $('#diff-view'),
    ignoreCase: $('#diff-ignore-case'),
    trimWs: $('#diff-trim-ws'),
    ignoreWs: $('#diff-ignore-ws'),
    ignoreBlank: $('#diff-ignore-blank'),
    normalizeJson: $('#diff-normalize-json'),
    stats: $('#diff-stats'),
    warnings: $('#diff-warnings'),
    output: $('#diff-output'),
    patch: $('#diff-patch'),
    copyPatch: $('#diff-copy-patch'),
    copyShare: $('#diff-copy-share'),
    copyStatus: $('#diff-copy-status'),
    shareUrl: $('#diff-share-url'),
    shareExact: $('#diff-share-exact'),
    shareNote: $('#diff-share-note'),
    navWrap: $('#diff-nav'),
    navCounter: $('#diff-nav-counter'),
    prevChange: $('#diff-prev-change'),
    nextChange: $('#diff-next-change'),
    fileA: $('#diff-file-a'),
    fileB: $('#diff-file-b'),
    fileBtnA: $('#diff-file-btn-a'),
    fileBtnB: $('#diff-file-btn-b'),
  };

  function t(key, vars) {
    let value = i18n[key] || key;
    if (vars) for (const [name, replacement] of Object.entries(vars)) value = value.replaceAll(`{${name}}`, String(replacement));
    return value;
  }
  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function byteLength(value) {
    return new TextEncoder().encode(value).length;
  }

  /* ---------- core diff (Hirschberg linear-space LCS) ---------- */

  function lcsLengths(a, b) {
    // Rolling array LCS lengths of a vs every prefix of b. Time O(|a|*|b|), memory O(|b|).
    const width = b.length + 1;
    let prev = new Int32Array(width);
    let cur = new Int32Array(width);
    for (let i = 0; i < a.length; i++) {
      cur[0] = 0;
      const ai = a[i];
      for (let j = 0; j < b.length; j++) {
        cur[j + 1] = ai === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j]);
      }
      const swapTmp = prev;
      prev = cur;
      cur = swapTmp;
    }
    return Array.from(prev);
  }

  function diffUnits(a, b) {
    // Returns ops ordered by position: {type:'eq'|'del'|'ins', aIdx?, bIdx?}
    const ops = [];
    function rec(aPart, bPart, aOff, bOff) {
      if (aPart.length === 0) {
        for (let j = 0; j < bPart.length; j++) ops.push({ type: 'ins', bIdx: bOff + j });
        return;
      }
      if (bPart.length === 0) {
        for (let i = 0; i < aPart.length; i++) ops.push({ type: 'del', aIdx: aOff + i });
        return;
      }
      if (aPart.length === 1) {
        const idx = bPart.indexOf(aPart[0]);
        if (idx < 0) {
          ops.push({ type: 'del', aIdx: aOff });
          for (let j = 0; j < bPart.length; j++) ops.push({ type: 'ins', bIdx: bOff + j });
        } else {
          for (let j = 0; j < idx; j++) ops.push({ type: 'ins', bIdx: bOff + j });
          ops.push({ type: 'eq', aIdx: aOff, bIdx: bOff + idx });
          for (let j = idx + 1; j < bPart.length; j++) ops.push({ type: 'ins', bIdx: bOff + j });
        }
        return;
      }
      const mid = aPart.length >> 1;
      const left = aPart.slice(0, mid);
      const right = aPart.slice(mid);
      const l1 = lcsLengths(left, bPart);
      const aRev = right.slice().reverse();
      const bRev = bPart.slice().reverse();
      const l2r = lcsLengths(aRev, bRev);
      let bestK = 0;
      let bestScore = -1;
      for (let k = 0; k <= bPart.length; k++) {
        const score = l1[k] + l2r[bPart.length - k];
        if (score > bestScore) {
          bestScore = score;
          bestK = k;
        }
      }
      rec(left, bPart.slice(0, bestK), aOff, bOff);
      rec(right, bPart.slice(bestK), aOff + mid, bOff + bestK);
    }
    rec(a, b, 0, 0);
    return ops;
  }

  /* ---------- normalization ---------- */

  function splitLines(text) {
    if (text === '') return [];
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }
  function lineKey(line, opts) {
    let key = line;
    if (opts.trimWs) key = key.trim();
    if (opts.ignoreWs) key = key.replace(/\s+/g, '');
    if (opts.ignoreCase) key = key.toLowerCase();
    return key;
  }
  function isBlank(line) {
    return line.trim() === '';
  }
  function splitWords(text) {
    return text.match(/\s+|\w+|[^\w\s]+/g) || [];
  }
  function splitChars(text) {
    return Array.from(text);
  }

  /* ---------- model building ---------- */

  function normalizeJsonText(text) {
    const trimmed = text.trim();
    if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null;
    try {
      const sortDeep = (value) => {
        if (Array.isArray(value)) return value.map(sortDeep);
        if (value && typeof value === 'object') {
          const out = {};
          for (const key of Object.keys(value).sort()) out[key] = sortDeep(value[key]);
          return out;
        }
        return value;
      };
      return JSON.stringify(sortDeep(JSON.parse(trimmed)), null, 2) + '\n';
    } catch (_) {
      return null;
    }
  }

  function buildModel(textA, textB, opts) {
    const model = { warnings: [] };
    if (byteLength(textA) > MAX_CHARS || byteLength(textB) > MAX_CHARS) {
      model.warnings.push('truncated');
      textA = textA.slice(0, MAX_CHARS);
      textB = textB.slice(0, MAX_CHARS);
    }
    if (opts.normalizeJson) {
      const jsonA = normalizeJsonText(textA);
      const jsonB = normalizeJsonText(textB);
      if (jsonA !== null && jsonA !== textA) { textA = jsonA; model.jsonNormalized = true; }
      if (jsonB !== null && jsonB !== textB) { textB = jsonB; model.jsonNormalized = true; }
    }
    model.textA = textA;
    model.textB = textB;

    if (opts.granularity === 'lines') {
      let linesA = splitLines(textA);
      let linesB = splitLines(textB);
      if (opts.ignoreBlank) {
        linesA = linesA.map((line, idx) => ({ line, idx })).filter((entry) => !isBlank(entry.line));
        linesB = linesB.map((line, idx) => ({ line, idx })).filter((entry) => !isBlank(entry.line));
      } else {
        linesA = linesA.map((line, idx) => ({ line, idx }));
        linesB = linesB.map((line, idx) => ({ line, idx }));
      }
      if (linesA.length > MAX_LINES || linesB.length > MAX_LINES) {
        model.warnings.push('manyLines');
        linesA = linesA.slice(0, MAX_LINES);
        linesB = linesB.slice(0, MAX_LINES);
      }
      model.linesA = linesA.map((entry) => entry.line);
      model.linesB = linesB.map((entry) => entry.line);
      // The line terminator is part of the line identity, like in git: a mid-file line
      // ending in \n is not the same line as identical content at EOF without one.
      model.hasNlA = model.linesA.map((_, idx) => idx < model.linesA.length - 1 || textA.endsWith('\n'));
      model.hasNlB = model.linesB.map((_, idx) => idx < model.linesB.length - 1 || textB.endsWith('\n'));
      const keysA = linesA.map((entry, idx) => lineKey(entry.line, opts) + (model.hasNlA[idx] ? '' : ''));
      const keysB = linesB.map((entry, idx) => lineKey(entry.line, opts) + (model.hasNlB[idx] ? '' : ''));
      model.ops = diffUnits(keysA, keysB);
    } else {
      const splitter = opts.granularity === 'words' ? splitWords : splitChars;
      const unitsA = splitter(textA);
      const unitsB = splitter(textB);
      if (unitsA.length > MAX_INLINE_UNITS || unitsB.length > MAX_INLINE_UNITS) {
        model.warnings.push('inlineTooBig');
        let linesA = splitLines(textA);
        let linesB = splitLines(textB);
        if (linesA.length > MAX_LINES || linesB.length > MAX_LINES) {
          model.warnings.push('manyLines');
          linesA = linesA.slice(0, MAX_LINES);
          linesB = linesB.slice(0, MAX_LINES);
        }
        model.linesA = linesA;
        model.linesB = linesB;
        model.hasNlA = model.linesA.map((_, idx) => idx < model.linesA.length - 1 || textA.endsWith('\n'));
        model.hasNlB = model.linesB.map((_, idx) => idx < model.linesB.length - 1 || textB.endsWith('\n'));
        const keysA = linesA.map((line, idx) => line + (model.hasNlA[idx] ? '' : ''));
        const keysB = linesB.map((line, idx) => line + (model.hasNlB[idx] ? '' : ''));
        model.ops = diffUnits(keysA, keysB);
        model.forcedLines = true;
      } else {
        model.unitsA = unitsA;
        model.unitsB = unitsB;
        const keysA = unitsA.map((unit) => (opts.ignoreCase ? unit.toLowerCase() : unit));
        const keysB = unitsB.map((unit) => (opts.ignoreCase ? unit.toLowerCase() : unit));
        model.ops = diffUnits(keysA, keysB);
      }
    }
    return model;
  }

  /* ---------- rows for rendering ---------- */

  function buildRows(model) {
    const rows = [];
    const ops = model.ops;
    let index = 0;
    while (index < ops.length) {
      const op = ops[index];
      if (op.type === 'eq') {
        rows.push({ type: 'context', aIdx: op.aIdx, bIdx: op.bIdx });
        index += 1;
        continue;
      }
      const dels = [];
      const inss = [];
      while (index < ops.length && ops[index].type !== 'eq') {
        if (ops[index].type === 'del') dels.push(ops[index].aIdx);
        else inss.push(ops[index].bIdx);
        index += 1;
      }
      const pairs = Math.min(dels.length, inss.length);
      for (let p = 0; p < pairs; p++) rows.push({ type: 'modified', aIdx: dels[p], bIdx: inss[p] });
      for (let p = pairs; p < dels.length; p++) rows.push({ type: 'removed', aIdx: dels[p] });
      for (let p = pairs; p < inss.length; p++) rows.push({ type: 'added', bIdx: inss[p] });
    }
    markMovedRows(model, rows);
    return rows;
  }

  // Lines that were deleted in one place and inserted in another with identical
  // content are moves, not independent add/remove pairs. Count-matching avoids
  // false positives when the same line text appears multiple times.
  function markMovedRows(model, rows) {
    if (!model.linesA || !model.linesB) return;
    const removedCounts = new Map();
    const addedCounts = new Map();
    for (const row of rows) {
      if (row.type === 'removed') {
        const key = model.linesA[row.aIdx];
        if (key.trim()) removedCounts.set(key, (removedCounts.get(key) || 0) + 1);
      } else if (row.type === 'added') {
        const key = model.linesB[row.bIdx];
        if (key.trim()) addedCounts.set(key, (addedCounts.get(key) || 0) + 1);
      }
    }
    if (!removedCounts.size || !addedCounts.size) return;
    const quota = new Map();
    for (const [key, count] of removedCounts) {
      const common = Math.min(count, addedCounts.get(key) || 0);
      if (common > 0) quota.set(key, common);
    }
    if (!quota.size) return;
    const usedOut = new Map();
    const usedIn = new Map();
    for (const row of rows) {
      if (row.type === 'removed') {
        const key = model.linesA[row.aIdx];
        const limit = quota.get(key) || 0;
        const used = usedOut.get(key) || 0;
        if (used < limit) { row.type = 'movedOut'; usedOut.set(key, used + 1); }
      } else if (row.type === 'added') {
        const key = model.linesB[row.bIdx];
        const limit = quota.get(key) || 0;
        const used = usedIn.get(key) || 0;
        if (used < limit) { row.type = 'movedIn'; usedIn.set(key, used + 1); }
      }
    }
  }

  function pairInlineDiff(lineA, lineB, ignoreCase) {
    const tokensA = splitWords(lineA);
    const tokensB = splitWords(lineB);
    if (tokensA.length > 600 || tokensB.length > 600) return { a: null, b: null };
    const keysA = tokensA.map((unit) => (ignoreCase ? unit.toLowerCase() : unit));
    const keysB = tokensB.map((unit) => (ignoreCase ? unit.toLowerCase() : unit));
    const ops = diffUnits(keysA, keysB);
    const a = [];
    const b = [];
    for (const op of ops) {
      if (op.type === 'eq') {
        a.push({ kind: 'same', text: tokensA[op.aIdx] });
        b.push({ kind: 'same', text: tokensB[op.bIdx] });
      } else if (op.type === 'del') a.push({ kind: 'del', text: tokensA[op.aIdx] });
      else b.push({ kind: 'ins', text: tokensB[op.bIdx] });
    }
    return { a, b };
  }

  /* ---------- statistics ---------- */

  function computeStats(model, rows) {
    const stats = { added: 0, removed: 0, modified: 0, context: 0 };
    for (const row of rows) {
      if (row.type === 'added') stats.added += 1;
      else if (row.type === 'removed') stats.removed += 1;
      else if (row.type === 'modified') stats.modified += 1;
      else if (row.type === 'movedIn') stats.moved = (stats.moved || 0) + 1;
      else if (row.type === 'movedOut') stats.context += 0;
      else stats.context += 1;
    }
    const totalA = model.linesA ? model.linesA.length : 0;
    const totalB = model.linesB ? model.linesB.length : 0;
    const maxLines = Math.max(totalA, totalB, 1);
    stats.similarity = Math.round((stats.context / maxLines) * 100);
    return stats;
  }

  /* ---------- unified patch export ---------- */

  function buildPatch(model) {
    if (!model.linesA) return '';
    const ops = model.ops;
    // Build a merged event list with positions.
    const events = [];
    for (const op of ops) {
      if (op.type === 'eq') events.push({ type: 'ctx', aIdx: op.aIdx, bIdx: op.bIdx });
      else if (op.type === 'del') events.push({ type: 'del', aIdx: op.aIdx });
      else events.push({ type: 'ins', bIdx: op.bIdx });
    }
    const CONTEXT = 3;
    // Find change positions and group into hunks.
    const hunks = [];
    let index = 0;
    while (index < events.length) {
      if (events[index].type === 'ctx') { index += 1; continue; }
      // locate start: backtrack up to CONTEXT ctx lines
      let start = index;
      let back = 0;
      while (start > 0 && events[start - 1].type === 'ctx' && back < CONTEXT) { start -= 1; back += 1; }
      // extend end: consume changes separated by <= 2*CONTEXT ctx lines
      let end = index;
      let lastChange = index;
      while (end < events.length) {
        if (events[end].type !== 'ctx') { lastChange = end; end += 1; continue; }
        // count run of ctx
        let run = 0;
        let probe = end;
        while (probe < events.length && events[probe].type === 'ctx') { run += 1; probe += 1; }
        if (probe >= events.length) break;
        if (run <= 2 * CONTEXT) { end = probe; continue; }
        break;
      }
      end = lastChange + 1;
      // forward context
      let fwd = 0;
      while (end < events.length && events[end].type === 'ctx' && fwd < CONTEXT) { end += 1; fwd += 1; }
      hunks.push({ start, end });
      index = end;
    }
    if (!hunks.length) return '';
    const lines = ['--- a/original', '+++ b/modified'];
    for (const hunk of hunks) {
      // compute a/b start and counts
      const sliceEvents = events.slice(hunk.start, hunk.end);
      let aStart = null;
      let bStart = null;
      let aCount = 0;
      let bCount = 0;
      // infer starts: 1-indexed first line in the hunk, or insertion point when count is zero
      const firstA = sliceEvents.find((event) => event.type !== 'ins');
      const firstB = sliceEvents.find((event) => event.type !== 'del');
      if (firstA) aStart = firstA.aIdx + 1;
      else aStart = events.slice(0, hunk.start).filter((event) => event.type !== 'ins').length;
      if (firstB) bStart = firstB.bIdx + 1;
      else bStart = events.slice(0, hunk.start).filter((event) => event.type !== 'del').length;
      const body = [];
      for (const event of sliceEvents) {
        if (event.type === 'ctx') {
          body.push(` ${model.linesA[event.aIdx]}`);
          if (!model.hasNlA[event.aIdx]) body.push('\\ No newline at end of file');
          aCount += 1;
          bCount += 1;
        } else if (event.type === 'del') {
          body.push(`-${model.linesA[event.aIdx]}`);
          if (!model.hasNlA[event.aIdx]) body.push('\\ No newline at end of file');
          aCount += 1;
        } else {
          body.push(`+${model.linesB[event.bIdx]}`);
          if (!model.hasNlB[event.bIdx]) body.push('\\ No newline at end of file');
          bCount += 1;
        }
      }
      lines.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);
      lines.push(...body);
    }
    return `${lines.join('\n')}\n`;
  }

  /* ---------- secret detection and redaction ---------- */

  const SECRET_PATTERNS = [
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, // JWT
    /\bAKIA[0-9A-Z]{16}\b/g,
    /\bsk-[A-Za-z0-9_-]{16,}\b/g,
    /\bghp_[A-Za-z0-9]{20,}\b/g,
    /\bgho_[A-Za-z0-9]{20,}\b/g,
    /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/g,
  ];
  const KEY_VALUE_PATTERN = /([ \t"']?(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|auth[_-]?token|access[_-]?token|client[_-]?secret|private[_-]?key|session)["']?[ \t]*[:=][ \t]*["']?)([^\s"',;&}]{4,})/gi;

  function findSecrets(text) {
    const matches = [];
    for (const pattern of SECRET_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(text)) !== null) matches.push({ start: match.index, end: match.index + match[0].length });
    }
    KEY_VALUE_PATTERN.lastIndex = 0;
    let kv;
    while ((kv = KEY_VALUE_PATTERN.exec(text)) !== null) {
      const valueStart = kv.index + kv[1].length;
      matches.push({ start: valueStart, end: valueStart + kv[2].length });
    }
    return matches;
  }
  function redactText(text) {
    const matches = findSecrets(text);
    if (!matches.length) return text;
    matches.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const match of matches) {
      const last = merged[merged.length - 1];
      if (last && match.start <= last.end) last.end = Math.max(last.end, match.end);
      else merged.push({ start: match.start, end: match.end });
    }
    let output = '';
    let cursor = 0;
    for (const match of merged) {
      output += text.slice(cursor, match.start) + REDACTED;
      cursor = match.end;
    }
    output += text.slice(cursor);
    return output;
  }

  /* ---------- rendering ---------- */

  function renderInlineSegments(container, segments, baseClass) {
    for (const segment of segments) {
      if (segment.kind === 'same') container.append(document.createTextNode(segment.text));
      else {
        const span = node('span', segment.kind === 'del' ? 'rounded bg-red-300/70' : 'rounded bg-emerald-300/70', segment.text);
        container.append(span);
      }
    }
    if (!segments.length) container.append(document.createTextNode(''));
  }

  /* ---------- collapse of unchanged regions ---------- */

  const COLLAPSE_EDGE = 3;
  const expandedGaps = new Set();

  function collapseEntries(rows) {
    const entries = [];
    let index = 0;
    while (index < rows.length) {
      if (rows[index].type !== 'context') {
        entries.push({ type: 'row', row: rows[index] });
        index += 1;
        continue;
      }
      let end = index;
      while (end < rows.length && rows[end].type === 'context') end += 1;
      const run = rows.slice(index, end);
      if (run.length <= COLLAPSE_EDGE * 2 + 2) {
        for (const row of run) entries.push({ type: 'row', row });
      } else {
        const head = run.slice(0, COLLAPSE_EDGE);
        const tail = run.slice(run.length - COLLAPSE_EDGE);
        const hidden = run.slice(COLLAPSE_EDGE, run.length - COLLAPSE_EDGE);
        const key = `gap-${hidden[0].aIdx}-${hidden.length}`;
        for (const row of head) entries.push({ type: 'row', row });
        if (expandedGaps.has(key)) for (const row of hidden) entries.push({ type: 'row', row });
        else entries.push({ type: 'gap', key, count: hidden.length });
        for (const row of tail) entries.push({ type: 'row', row });
      }
      index = end;
    }
    return entries;
  }

  function gapRow(key, count, colspan) {
    const tr = node('tr');
    tr.dataset.gap = key;
    const td = node('td', `cursor-pointer select-none bg-slate-100 px-3 py-1.5 text-center text-xs font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-700`, t('expandLines', { count }));
    td.colSpan = colspan;
    tr.append(td);
    tr.addEventListener('click', () => {
      expandedGaps.add(key);
      render();
    });
    return tr;
  }

  function renderUnified(model, rows, opts) {
    const wrap = node('div', 'overflow-x-auto');
    const table = node('table', 'w-full border-collapse font-mono text-xs leading-5');
    for (const entry of collapseEntries(rows)) {
      if (entry.type === 'gap') {
        table.append(gapRow(entry.key, entry.count, 4));
        continue;
      }
      const row = entry.row;
      const tr = node('tr');
      if (row.type !== 'context') tr.dataset.change = '1';
      let aCell = '';
      let bCell = '';
      let sign = ' ';
      let rowClass = '';
      let contentA = null;
      let contentB = null;
      if (row.type === 'context') {
        aCell = String(row.aIdx + 1); bCell = String(row.bIdx + 1);
        contentA = model.linesA[row.aIdx];
      } else if (row.type === 'removed' || row.type === 'movedOut') {
        aCell = String(row.aIdx + 1);
        sign = row.type === 'movedOut' ? '⇄' : '-';
        rowClass = row.type === 'movedOut' ? 'bg-sky-50' : 'bg-red-50';
        contentA = model.linesA[row.aIdx];
      } else if (row.type === 'added' || row.type === 'movedIn') {
        bCell = String(row.bIdx + 1);
        sign = row.type === 'movedIn' ? '⇄' : '+';
        rowClass = row.type === 'movedIn' ? 'bg-sky-50' : 'bg-emerald-50';
        contentB = model.linesB[row.bIdx];
      } else {
        aCell = String(row.aIdx + 1); bCell = String(row.bIdx + 1);
        sign = '~';
        rowClass = 'bg-amber-50';
      }
      const tdA = node('td', 'w-10 select-none border-r border-slate-200 pr-2 text-right text-slate-400', aCell);
      const tdB = node('td', 'w-10 select-none border-r border-slate-200 pr-2 text-right text-slate-400', bCell);
      const tdSign = node('td', `w-6 select-none text-center ${rowClass}`, sign);
      const tdContent = node('td', `whitespace-pre-wrap break-all px-2 ${rowClass}`);
      if (row.type === 'modified') {
        const inline = pairInlineDiff(model.linesA[row.aIdx], model.linesB[row.bIdx], opts.ignoreCase);
        if (inline.a) {
          const leftPart = node('div', 'text-red-800');
          renderInlineSegments(leftPart, inline.a);
          const rightPart = node('div', 'text-emerald-800');
          renderInlineSegments(rightPart, inline.b);
          tdContent.append(leftPart, rightPart);
        } else {
          tdContent.append(node('div', 'text-red-800', model.linesA[row.aIdx]), node('div', 'text-emerald-800', model.linesB[row.bIdx]));
        }
      } else if (contentB !== null) tdContent.textContent = contentB;
      else tdContent.textContent = contentA;
      tr.append(tdA, tdB, tdSign, tdContent);
      table.append(tr);
    }
    wrap.append(table);
    return wrap;
  }

  function renderSideBySide(model, rows, opts) {
    const wrap = node('div', 'overflow-x-auto');
    const table = node('table', 'w-full border-collapse font-mono text-xs leading-5');
    for (const entry of collapseEntries(rows)) {
      if (entry.type === 'gap') {
        table.append(gapRow(entry.key, entry.count, 4));
        continue;
      }
      const row = entry.row;
      const tr = node('tr');
      if (row.type !== 'context') tr.dataset.change = '1';
      const leftNo = node('td', 'w-10 select-none border-r border-slate-200 pr-1 text-right text-slate-400');
      const left = node('td', 'whitespace-pre-wrap break-all px-2 border-r border-slate-200 align-top');
      const rightNo = node('td', 'w-10 select-none border-r border-slate-200 pr-1 text-right text-slate-400');
      const right = node('td', 'whitespace-pre-wrap break-all px-2 align-top');
      if (row.type === 'context') {
        leftNo.textContent = String(row.aIdx + 1);
        rightNo.textContent = String(row.bIdx + 1);
        left.textContent = model.linesA[row.aIdx];
        right.textContent = model.linesB[row.bIdx];
      } else if (row.type === 'removed' || row.type === 'movedOut') {
        leftNo.textContent = String(row.aIdx + 1);
        left.textContent = model.linesA[row.aIdx];
        if (row.type === 'movedOut') left.classList.add('bg-sky-50', 'text-sky-900');
        else left.classList.add('bg-red-50', 'text-red-900');
        right.classList.add('bg-slate-50');
      } else if (row.type === 'added' || row.type === 'movedIn') {
        rightNo.textContent = String(row.bIdx + 1);
        right.textContent = model.linesB[row.bIdx];
        if (row.type === 'movedIn') right.classList.add('bg-sky-50', 'text-sky-900');
        else right.classList.add('bg-emerald-50', 'text-emerald-900');
        left.classList.add('bg-slate-50');
      } else {
        leftNo.textContent = String(row.aIdx + 1);
        rightNo.textContent = String(row.bIdx + 1);
        const inline = pairInlineDiff(model.linesA[row.aIdx], model.linesB[row.bIdx], opts.ignoreCase);
        left.classList.add('bg-red-50');
        right.classList.add('bg-emerald-50');
        if (inline.a) {
          renderInlineSegments(left, inline.a);
          renderInlineSegments(right, inline.b);
        } else {
          left.textContent = model.linesA[row.aIdx];
          right.textContent = model.linesB[row.bIdx];
        }
      }
      tr.append(leftNo, left, rightNo, right);
      table.append(tr);
    }
    wrap.append(table);
    return wrap;
  }

  function renderInlineUnits(model) {
    const wrap = node('div', 'whitespace-pre-wrap break-all rounded-lg border border-slate-200 bg-white p-4 font-mono text-xs leading-6');
    for (const op of model.ops) {
      if (op.type === 'eq') wrap.append(document.createTextNode(model.unitsA[op.aIdx]));
      else if (op.type === 'del') wrap.append(node('span', 'rounded bg-red-200 text-red-900', model.unitsA[op.aIdx]));
      else wrap.append(node('span', 'rounded bg-emerald-200 text-emerald-900', model.unitsB[op.bIdx]));
    }
    return wrap;
  }

  function currentOptions() {
    return {
      granularity: els.granularity.value,
      view: els.view.value,
      ignoreCase: els.ignoreCase.checked,
      trimWs: els.trimWs.checked,
      ignoreWs: els.ignoreWs.checked,
      ignoreBlank: els.ignoreBlank.checked,
      normalizeJson: els.normalizeJson ? els.normalizeJson.checked : false,
    };
  }

  function render() {
    const opts = currentOptions();
    const model = buildModel(els.inputA.value, els.inputB.value, opts);
    els.warnings.textContent = '';
    const secretsFound = findSecrets(els.inputA.value).length + findSecrets(els.inputB.value).length;
    if (secretsFound) els.warnings.append(node('li', 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800', t('warningSecrets')));
    for (const key of model.warnings) els.warnings.append(node('li', 'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800', t(`warning_${key}`)));
    if (!els.inputA.value && !els.inputB.value) els.warnings.append(node('li', 'rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600', t('emptyState')));

    els.output.textContent = '';
    const isInline = (opts.granularity === 'words' || opts.granularity === 'chars') && !model.forcedLines;
    let rows = [];
    if (isInline) {
      els.output.append(renderInlineUnits(model));
      navChanges = [];
      navIndex = -1;
      updateNavUi(true);
    } else {
      rows = buildRows(model);
      if (!rows.length) {
        els.output.append(node('p', 'rounded-lg bg-slate-100 px-4 py-6 text-center text-sm text-slate-500', t('nothingToCompare')));
      } else {
        const identical = rows.every((row) => row.type === 'context');
        if (identical && rows.length) els.output.append(node('p', 'mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800', t('identical')));
        els.output.append(opts.view === 'split' ? renderSideBySide(model, rows, opts) : renderUnified(model, rows, opts));
        navChanges = Array.from(els.output.querySelectorAll('tr[data-change]'));
        navIndex = -1;
        updateNavUi(isInline);
      }
    }

    const stats = computeStats(model, rows);
    els.stats.textContent = '';
    if (isInline) {
      let added = 0;
      let removed = 0;
      for (const op of model.ops) {
        if (op.type === 'ins') added += 1;
        else if (op.type === 'del') removed += 1;
      }
      els.stats.append(
        node('span', 'rounded bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-800', t('statAddedUnits', { count: added })),
        node('span', 'rounded bg-red-100 px-2 py-1 text-xs font-medium text-red-800', t('statRemovedUnits', { count: removed })),
      );
    } else if (rows.length) {
      els.stats.append(
        node('span', 'rounded bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-800', t('statAdded', { count: stats.added })),
        node('span', 'rounded bg-red-100 px-2 py-1 text-xs font-medium text-red-800', t('statRemoved', { count: stats.removed })),
        node('span', 'rounded bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800', t('statModified', { count: stats.modified })),
        ...(stats.moved ? [node('span', 'rounded bg-sky-100 px-2 py-1 text-xs font-medium text-sky-800', t('statMoved', { count: stats.moved }))] : []),
        node('span', 'rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700', t('statSimilarity', { pct: stats.similarity })),
      );
    }

    let patch = '';
    const patchPaused = opts.ignoreBlank || Boolean(model.jsonNormalized);
    if (!patchPaused) {
      // Patches are line-based by nature; in word/char mode derive them from a lines-model.
      const patchModel = opts.granularity === 'lines' ? model : buildModel(els.inputA.value, els.inputB.value, { ...opts, granularity: 'lines' });
      patch = buildPatch(patchModel);
    }
    if (opts.ignoreBlank && (els.inputA.value || els.inputB.value)) {
      els.warnings.append(node('li', 'rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600', t('warning_patchIgnoreBlank')));
    } else if (!opts.ignoreBlank && model.jsonNormalized && (els.inputA.value || els.inputB.value)) {
      els.warnings.append(node('li', 'rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600', t('warning_patchJson')));
    }
    els.patch.value = patch;

    // share link
    const shareA = els.shareExact.checked ? els.inputA.value : redactText(els.inputA.value);
    const shareB = els.shareExact.checked ? els.inputB.value : redactText(els.inputB.value);
    if (shareA.length > MAX_SHARE_CHARS || shareB.length > MAX_SHARE_CHARS) {
      els.shareUrl.value = '';
      els.shareNote.textContent = t('shareTooLarge');
    } else {
      const payload = JSON.stringify({ v: 1, a: shareA, b: shareB, o: { g: opts.granularity, vw: opts.view, ic: opts.ignoreCase ? 1 : 0, tw: opts.trimWs ? 1 : 0, iw: opts.ignoreWs ? 1 : 0, ib: opts.ignoreBlank ? 1 : 0, nj: opts.normalizeJson ? 1 : 0 } });
      els.shareUrl.value = `${location.origin}${location.pathname}#diff=${base64UrlEncode(payload)}`;
      els.shareNote.textContent = secretsFound && !els.shareExact.checked ? t('shareRedactedNote') : '';
    }
    return model;
  }

  /* ---------- encoding ---------- */

  function base64UrlEncode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function base64UrlDecode(encoded) {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return new TextDecoder().decode(bytes);
  }

  function restore() {
    const match = location.hash.match(/^#diff=([A-Za-z0-9_-]+)/);
    if (!match) return false;
    try {
      const decoded = JSON.parse(base64UrlDecode(match[1]));
      if (decoded && decoded.v === 1 && typeof decoded.a === 'string' && typeof decoded.b === 'string') {
        els.inputA.value = decoded.a;
        els.inputB.value = decoded.b;
        if (decoded.o) {
          if (['lines', 'words', 'chars'].includes(decoded.o.g)) els.granularity.value = decoded.o.g;
          if (['unified', 'split'].includes(decoded.o.vw)) els.view.value = decoded.o.vw;
          els.ignoreCase.checked = decoded.o.ic === 1;
          els.trimWs.checked = decoded.o.tw === 1;
          els.ignoreWs.checked = decoded.o.iw === 1;
          els.ignoreBlank.checked = decoded.o.ib === 1;
          if (els.normalizeJson) els.normalizeJson.checked = decoded.o.nj === 1;
        }
        return true;
      }
    } catch (_) {
      history.replaceState(null, '', location.pathname);
    }
    return false;
  }

  /* ---------- copy helpers ---------- */

  function copyText(text) {
    const done = () => {
      els.copyStatus.textContent = t('copied');
      window.setTimeout(() => { els.copyStatus.textContent = ''; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try { document.execCommand('copy'); done(); } catch (_) { /* copying is best-effort */ }
    area.remove();
  }

  const examples = {
    code: {
      a: 'function greet(name) {\n  const message = "Hello, " + name;\n  console.log(message);\n  return message;\n}\n\ngreet("world");',
      b: 'function greet(name, punctuation = "!") {\n  const message = `Hello, ${name}${punctuation}`;\n  console.info(message);\n  return message;\n}\n\ngreet("world");',
    },
    config: {
      a: 'server {\n  listen 80;\n  server_name example.com;\n  root /var/www/html;\n  index index.html;\n}',
      b: 'server {\n  listen 443 ssl;\n  server_name example.com;\n  root /var/www/html;\n  index index.html;\n\n  ssl_certificate /etc/nginx/cert.pem;\n}',
    },
    prose: {
      a: 'The quick brown fox jumps over the lazy dog.\nPack my box with five dozen liquor jugs.\nHow vexingly quick daft zebras jump!',
      b: 'The quick brown fox jumps over the lazy dog.\nPack my box with five dozen liquor jugs!\nHow vexingly quick daft zebras jump.',
    },
  };

  /* ---------- change navigation ---------- */

  let navChanges = [];
  let navIndex = -1;

  function updateNavUi(isInline) {
    const total = navChanges.length;
    if (!els.navWrap) return;
    els.navWrap.style.display = isInline === true || total === 0 ? 'none' : 'flex';
    if (els.navCounter) els.navCounter.textContent = total ? `${navIndex + 1} / ${total}` : `0 / ${total}`;
  }

  function jumpToChange(delta) {
    if (!navChanges.length) return;
    navIndex = (navIndex + delta + navChanges.length) % navChanges.length;
    for (const row of navChanges) row.style.outline = '';
    const target = navChanges[navIndex];
    target.style.outline = '2px solid rgb(2 132 199)';
    target.style.outlineOffset = '-2px';
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    updateNavUi(false);
  }

  /* ---------- file loading ---------- */

  function loadFileInto(file, input) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      input.value = typeof reader.result === 'string' ? reader.result.slice(0, MAX_CHARS) : '';
      render();
    };
    reader.readAsText(file);
  }

  let debounceTimer = null;
  function scheduleRender() {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(render, 120);
  }

  els.inputA.addEventListener('input', scheduleRender);
  els.inputB.addEventListener('input', scheduleRender);
  for (const control of [els.granularity, els.view, els.ignoreCase, els.trimWs, els.ignoreWs, els.ignoreBlank, els.shareExact, ...(els.normalizeJson ? [els.normalizeJson] : [])]) {
    control.addEventListener('change', render);
  }
  els.example.addEventListener('change', () => {
    const example = examples[els.example.value];
    if (example) {
      els.inputA.value = example.a;
      els.inputB.value = example.b;
      render();
    }
  });
  els.swap.addEventListener('click', () => {
    const a = els.inputA.value;
    els.inputA.value = els.inputB.value;
    els.inputB.value = a;
    render();
  });
  els.clear.addEventListener('click', () => {
    els.inputA.value = '';
    els.inputB.value = '';
    history.replaceState(null, '', location.pathname);
    render();
  });
  els.copyPatch.addEventListener('click', () => copyText(els.patch.value));
  els.copyShare.addEventListener('click', () => { if (els.shareUrl.value) copyText(els.shareUrl.value); });
  if (els.prevChange) els.prevChange.addEventListener('click', () => jumpToChange(-1));
  if (els.nextChange) els.nextChange.addEventListener('click', () => jumpToChange(1));
  if (els.fileBtnA && els.fileA) {
    els.fileBtnA.addEventListener('click', () => els.fileA.click());
    els.fileA.addEventListener('change', () => { loadFileInto(els.fileA.files[0], els.inputA); els.fileA.value = ''; });
  }
  if (els.fileBtnB && els.fileB) {
    els.fileBtnB.addEventListener('click', () => els.fileB.click());
    els.fileB.addEventListener('change', () => { loadFileInto(els.fileB.files[0], els.inputB); els.fileB.value = ''; });
  }
  for (const input of [els.inputA, els.inputB]) {
    input.addEventListener('dragover', (event) => event.preventDefault());
    input.addEventListener('drop', (event) => {
      if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
        event.preventDefault();
        loadFileInto(event.dataTransfer.files[0], input);
      }
    });
  }

  if (!restore()) {
    els.inputA.value = examples.code.a;
    els.inputB.value = examples.code.b;
  }
  render();
  window.__diffCheckerReady = true;
})();
