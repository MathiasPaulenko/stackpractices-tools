/* JWT Decoder — decode, inspect and verify JWTs entirely in the browser. */
(function () {
  'use strict';

  var root = document.getElementById('jwt-root');
  if (!root) return;

  var i18nEl = document.getElementById('jwt-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  function tr(key, vars) {
    var s = t[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  var els = {
    input: document.getElementById('jwt-input'),
    secret: document.getElementById('jwt-secret'),
    keyInput: document.getElementById('jwt-key-input'),
    status: document.getElementById('jwt-status'),
    warnings: document.getElementById('jwt-warnings'),
    claims: document.getElementById('jwt-claims'),
    timeline: document.getElementById('jwt-timeline'),
    clockSkew: document.getElementById('jwt-clock-skew'),
    compareInput: document.getElementById('jwt-compare-input'),
    diff: document.getElementById('jwt-diff'),
    encodeHeader: document.getElementById('jwt-encode-header'),
    encodePayload: document.getElementById('jwt-encode-payload'),
    encodeSecret: document.getElementById('jwt-encode-secret'),
    encodeSign: document.getElementById('jwt-encode-sign'),
    encodeCopy: document.getElementById('jwt-encode-copy'),
    encodeOutput: document.getElementById('jwt-encode-output'),
    encodeStatus: document.getElementById('jwt-encode-status'),
    headerOutput: document.getElementById('jwt-header-output'),
    payloadOutput: document.getElementById('jwt-payload-output'),
    signatureOutput: document.getElementById('jwt-signature-output'),
    signatureStatus: document.getElementById('jwt-signature-status'),
    copyHeader: document.getElementById('jwt-copy-header'),
    copyPayload: document.getElementById('jwt-copy-payload'),
    share: document.getElementById('jwt-share'),
    shareRedacted: document.getElementById('jwt-share-redacted'),
    copyReport: document.getElementById('jwt-copy-report'),
    shareNote: document.getElementById('jwt-share-note'),
    headerNote: document.getElementById('jwt-header-note'),
    payloadNote: document.getElementById('jwt-payload-note'),
  };

  if (!els.input || !els.secret || !els.status || !els.headerOutput || !els.payloadOutput) return;

  var MAX_RENDER_CHARS = 60000;
  var MAX_HASH_INPUT = 8000;
  var state = {
    verifyRun: 0,
    countdownTimer: null,
    countdowns: [],
    headerCopy: '',
    payloadCopy: '',
    shareableToken: '',
    shareTooLarge: false,
    currentToken: '',
    lastResult: null,
    lastWarnings: [],
    encodedToken: '',
  };

  function textNode(s) { return document.createTextNode(s); }

  function displayText(value, maxLength) {
    var limit = maxLength || 120;
    var text = String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ');
    return text.length > limit ? text.slice(0, limit) + '…' : text;
  }

  function span(cls, text) {
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function badgeClass(kind) {
    if (kind === 'ok') return 'inline-flex items-center rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800';
    if (kind === 'err') return 'inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800';
    if (kind === 'info') return 'inline-flex items-center rounded-full bg-sky-100 px-3 py-1 text-xs font-semibold text-sky-800';
    return 'inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600';
  }

  function setStatus(kind, message) {
    els.status.textContent = '';
    var badge = document.createElement('span');
    badge.className = badgeClass(kind);
    badge.textContent = message;
    els.status.appendChild(badge);
  }

  function setSignatureStatus(kind, message) {
    els.signatureStatus.textContent = '';
    var badge = document.createElement('span');
    badge.className = badgeClass(kind);
    badge.textContent = message;
    els.signatureStatus.appendChild(badge);
  }

  /* ---------- base64url and JWT parsing ---------- */

  function base64UrlToBytes(segment) {
    if (!/^[A-Za-z0-9_-]*={0,2}$/.test(segment)) throw new Error('invalid base64url characters');
    if (segment.indexOf('=') !== -1 && segment.length % 4 !== 0) throw new Error('invalid base64url padding');
    var unpadded = segment.replace(/=+$/g, '');
    if (unpadded.length % 4 === 1) throw new Error('invalid base64url length');
    var s = unpadded.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var binary;
    try { binary = atob(s); } catch (e) { throw new Error('invalid base64url data'); }
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function decodeBase64Url(segment) {
    var bytes = base64UrlToBytes(segment);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  function normalizeTokenInput(value) {
    var token = value.trim();
    var previous = '';
    while (token !== previous) {
      previous = token;
      token = token.trim();
      if ((token.charAt(0) === '"' && token.charAt(token.length - 1) === '"') || (token.charAt(0) === "'" && token.charAt(token.length - 1) === "'")) {
        token = token.slice(1, -1).trim();
      }
      token = token.replace(/^Bearer\s+/i, '');
    }
    var compactMatch = token.match(/(^|[^A-Za-z0-9_.-])([A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)(?=$|[\s\"'`,;\)\]\}])/);
    if (compactMatch && compactMatch[2] !== token) token = compactMatch[2];
    return token.replace(/\s+/g, '');
  }

  function parseJsonObject(text) {
    var value = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('JWT part is not a JSON object');
    return value;
  }

  function parseToken(token) {
    var result = {
      parts: [],
      header: null,
      payload: null,
      headerRaw: '',
      payloadRaw: '',
      signature: '',
      errors: [],
    };
    var parts = token.split('.');
    if (parts.length === 5) {
      result.parts = parts;
      try {
        result.headerRaw = decodeBase64Url(parts[0]);
        result.header = parseJsonObject(result.headerRaw);
      } catch (err) {
        result.errors.push({ part: 'header', kind: /base64url/.test(err.message) ? 'base64' : 'json', message: err.message });
      }
      result.errors.push({ part: 'token', kind: 'jwe' });
      return result;
    }
    if (parts.length !== 3) {
      result.errors.push({ part: 'token', kind: 'parts' });
      return result;
    }
    result.parts = parts;
    result.signature = parts[2];

    try {
      result.headerRaw = decodeBase64Url(parts[0]);
      result.header = parseJsonObject(result.headerRaw);
    } catch (err) {
      result.errors.push({ part: 'header', kind: /base64url/.test(err.message) ? 'base64' : 'json', message: err.message });
    }

    try {
      result.payloadRaw = decodeBase64Url(parts[1]);
      result.payload = parseJsonObject(result.payloadRaw);
    } catch (err) {
      result.errors.push({ part: 'payload', kind: /base64url/.test(err.message) ? 'base64' : 'json', message: err.message });
    }

    if (parts[2]) {
      try { base64UrlToBytes(parts[2]); } catch (err) {
        result.errors.push({ part: 'signature', kind: 'base64', message: err.message });
      }
    }

    return result;
  }

  /* ---------- safe JSON syntax highlighting ---------- */

  var TOKEN_RE = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

  function renderHighlighted(container, jsonText, noteEl) {
    container.textContent = '';
    var truncated = jsonText.length > MAX_RENDER_CHARS;
    var visibleText = truncated ? jsonText.slice(0, MAX_RENDER_CHARS) + '\n…' : jsonText;
    var fragment = document.createDocumentFragment();
    var last = 0;
    var match;
    TOKEN_RE.lastIndex = 0;
    while ((match = TOKEN_RE.exec(visibleText)) !== null) {
      if (match.index > last) fragment.appendChild(document.createTextNode(visibleText.slice(last, match.index)));
      if (match[1] !== undefined) {
        fragment.appendChild(span(match[2] ? 'jwt-key' : 'jwt-string', match[1]));
        if (match[2]) fragment.appendChild(document.createTextNode(match[2]));
      } else if (/^(true|false|null)$/.test(match[0])) {
        fragment.appendChild(span('jwt-literal', match[0]));
      } else {
        fragment.appendChild(span('jwt-number', match[0]));
      }
      last = TOKEN_RE.lastIndex;
    }
    if (last < visibleText.length) fragment.appendChild(document.createTextNode(visibleText.slice(last)));
    container.appendChild(fragment);
    if (noteEl) {
      noteEl.textContent = truncated ? tr('truncatedOutput', { size: formatBytes(jsonText.length) }) : '';
      noteEl.classList.toggle('hidden', !truncated);
    }
  }

  function stringifyPretty(value) {
    try { return JSON.stringify(value, null, 2); } catch (e) { return null; }
  }

  function renderPlain(container, text, noteEl) {
    container.textContent = text.length > MAX_RENDER_CHARS ? text.slice(0, MAX_RENDER_CHARS) + '\n…' : text;
    if (noteEl) {
      var truncated = text.length > MAX_RENDER_CHARS;
      noteEl.textContent = truncated ? tr('truncatedOutput', { size: formatBytes(text.length) }) : '';
      noteEl.classList.toggle('hidden', !truncated);
    }
  }

  /* ---------- temporal claims ---------- */

  function numericDate(value) {
    var n = null;
    if (typeof value === 'number') n = value;
    else if (typeof value === 'string' && value.trim() !== '') n = Number(value);
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 8.64e12) return null;
    return n;
  }

  function formatDate(seconds) {
    var date = new Date(seconds * 1000);
    try {
      return new Intl.DateTimeFormat(t.locale || 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    } catch (e) {
      return date.toLocaleString();
    }
  }

  function unitKey(unit, count) {
    return count === 1 ? unit : unit + 's';
  }

  function formatDuration(seconds) {
    var abs = Math.max(0, Math.round(seconds));
    var units = [
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
      ['second', 1],
    ];
    if (abs === 0) return '0 ' + tr('time_seconds');
    for (var i = 0; i < units.length; i++) {
      var unit = units[i][0];
      var size = units[i][1];
      if (abs >= size || i === units.length - 1) {
        var count = Math.max(1, Math.round(abs / size));
        return count + ' ' + tr('time_' + unitKey(unit, count));
      }
    }
    return '0 ' + tr('time_seconds');
  }

  function temporalText(kind, seconds) {
    var diff = seconds - Math.floor(Date.now() / 1000);
    if (kind === 'exp') return diff > 0 ? tr('expiresIn', { time: formatDuration(diff) }) : tr('expiredAgo', { time: formatDuration(-diff) });
    if (kind === 'nbf') return diff > 0 ? tr('validIn', { time: formatDuration(diff) }) : tr('validSince', { time: formatDuration(-diff) });
    return diff >= 0 ? tr('issuedIn', { time: formatDuration(diff) }) : tr('issuedAgo', { time: formatDuration(-diff) });
  }

  function updateCountdowns() {
    state.countdowns.forEach(function (item) {
      if (!item.el.isConnected) return;
      item.el.textContent = temporalText(item.kind, item.seconds);
    });
  }

  function renderClaims(payload) {
    els.claims.textContent = '';
    if (els.timeline) els.timeline.textContent = '';
    state.countdowns = [];
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
    if (!payload) {
      var empty = document.createElement('p');
      empty.className = 'text-sm text-slate-500';
      empty.textContent = tr('claimsEmpty');
      els.claims.appendChild(empty);
      return;
    }

    var names = ['exp', 'iat', 'nbf'];
    var rendered = 0;
    var list = document.createElement('div');
    list.className = 'space-y-3';

    names.forEach(function (name) {
      if (!Object.prototype.hasOwnProperty.call(payload, name)) return;
      var value = numericDate(payload[name]);
      if (value === null) return;
      rendered++;

      var row = document.createElement('div');
      row.className = 'jwt-claim rounded-lg border border-slate-200 bg-slate-50 p-3';

      var top = document.createElement('div');
      top.className = 'flex flex-wrap items-baseline gap-x-3 gap-y-1';
      var claimName = document.createElement('code');
      claimName.setAttribute('data-claim-name', name);
      claimName.className = 'rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs font-bold text-slate-900';
      claimName.textContent = name;
      var rawValue = document.createElement('span');
      rawValue.setAttribute('data-claim-value', String(value));
      rawValue.className = 'font-mono text-xs text-slate-500';
      rawValue.textContent = String(value);
      top.appendChild(claimName);
      top.appendChild(rawValue);

      var dateEl = document.createElement('div');
      dateEl.setAttribute('data-claim-date', '');
      dateEl.className = 'mt-2 text-sm font-medium text-slate-800';
      dateEl.textContent = formatDate(value);

      var countdown = document.createElement('div');
      countdown.setAttribute('data-claim-countdown', '');
      countdown.className = 'mt-1 text-sm text-slate-600';
      countdown.textContent = temporalText(name, value);
      state.countdowns.push({ el: countdown, kind: name, seconds: value });

      row.appendChild(top);
      row.appendChild(dateEl);
      row.appendChild(countdown);
      list.appendChild(row);
    });

    if (!rendered) {
      var none = document.createElement('p');
      none.className = 'text-sm text-slate-500';
      none.textContent = tr('claimsEmpty');
      els.claims.appendChild(none);
      return;
    }

    els.claims.appendChild(list);
    state.countdownTimer = setInterval(updateCountdowns, 1000);
  }

  function renderTimeline(payload) {
    if (!els.timeline) return;
    els.timeline.textContent = '';
    var empty = document.createElement('p');
    empty.className = 'text-sm text-slate-500';
    if (!payload || typeof payload !== 'object') {
      empty.textContent = tr('timelineEmpty');
      els.timeline.appendChild(empty);
      return;
    }

    var points = [];
    ['iat', 'nbf', 'exp'].forEach(function (name) {
      var seconds = numericDate(payload[name]);
      if (seconds !== null) points.push({ kind: name, seconds: seconds });
    });
    if (!points.length) {
      empty.textContent = tr('timelineEmpty');
      els.timeline.appendChild(empty);
      return;
    }

    var skew = els.clockSkew ? parseInt(els.clockSkew.value, 10) || 0 : 0;
    var effectiveNow = Math.floor(Date.now() / 1000) + skew;
    points.push({ kind: 'now', seconds: effectiveNow });
    var min = points.reduce(function (acc, point) { return Math.min(acc, point.seconds); }, points[0].seconds);
    var max = points.reduce(function (acc, point) { return Math.max(acc, point.seconds); }, points[0].seconds);
    var padding = Math.max(3600, Math.ceil((max - min) * 0.08));
    min -= padding;
    max += padding;

    function position(seconds) {
      return Math.max(0, Math.min(100, ((seconds - min) / (max - min)) * 100));
    }

    var statusKey = 'timelineMissingTimes';
    if (typeof numericDate(payload.exp) === 'number' || typeof numericDate(payload.nbf) === 'number') {
      var exp = numericDate(payload.exp);
      var nbf = numericDate(payload.nbf);
      if (exp !== null && effectiveNow >= exp) statusKey = 'timelineExpired';
      else if (nbf !== null && effectiveNow < nbf) statusKey = 'timelineNotYetValid';
      else statusKey = 'timelineValidNow';
    }

    var status = document.createElement('div');
    status.className = 'mb-4 text-sm font-medium text-slate-800';
    status.setAttribute('data-timeline-status', statusKey);
    status.textContent = tr(statusKey);
    els.timeline.appendChild(status);

    var track = document.createElement('div');
    track.className = 'relative h-2 rounded-full bg-slate-200';
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', tr('timelineAria'));
    els.timeline.appendChild(track);

    var legend = document.createElement('div');
    legend.className = 'mt-5 grid gap-2 sm:grid-cols-2';

    points.forEach(function (point) {
      var percent = position(point.seconds);
      var marker = document.createElement('span');
      var color = point.kind === 'now' ? 'bg-indigo-600' : point.kind === 'exp' ? 'bg-red-500' : 'bg-emerald-500';
      marker.className = 'absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ' + color;
      marker.style.left = percent + '%';
      track.appendChild(marker);

      var row = document.createElement('div');
      row.className = 'flex items-center gap-2 text-xs text-slate-600';
      var dot = document.createElement('span');
      dot.className = 'h-2.5 w-2.5 rounded-full ' + color;
      var label = document.createElement('span');
      var pointLabel = point.kind === 'now' ? tr('timelineNow') : point.kind;
      label.textContent = pointLabel + ' — ' + formatDate(point.seconds);
      row.appendChild(dot);
      row.appendChild(label);
      legend.appendChild(row);
    });

    els.timeline.appendChild(legend);
  }

  /* ---------- token diff ---------- */

  function flattenDiff(value, prefix, output, depth) {
    var target = output || {};
    var currentDepth = depth || 0;
    if (!prefix) return target;
    if (value === null || typeof value !== 'object') {
      target[prefix] = value;
      return target;
    }
    if (currentDepth > 30) {
      target[prefix] = '[truncated]';
      return target;
    }
    var keys = Object.keys(value);
    if (!keys.length) {
      target[prefix] = Array.isArray(value) ? [] : {};
      return target;
    }
    keys.forEach(function (key) {
      flattenDiff(value[key], prefix + '.' + key, target, currentDepth + 1);
    });
    return target;
  }

  function diffValueText(path, value) {
    var text;
    if (typeof value === 'string') text = JSON.stringify(value);
    else {
      try { text = JSON.stringify(value); } catch (err) { text = String(value); }
      if (text === undefined) text = String(value);
    }
    if (/^payload\.(exp|iat|nbf)$/.test(path) && typeof value === 'number') text += ' (' + formatDate(value) + ')';
    return displayText(text, 100);
  }

  function countSeverities(warnings) {
    var counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    warnings.forEach(function (warning) {
      if (!Object.prototype.hasOwnProperty.call(counts, warning.severity)) counts[warning.severity] = 0;
      counts[warning.severity] += 1;
    });
    return counts;
  }

  function appendDiffSection(container, title, rows, className) {
    if (!rows.length) return;
    var section = document.createElement('section');
    var heading = document.createElement('h3');
    heading.className = 'text-xs font-semibold uppercase tracking-wide text-slate-500';
    heading.textContent = title + ' (' + rows.length + ')';
    var list = document.createElement('ul');
    list.className = 'mt-2 space-y-1.5';
    rows.slice(0, 30).forEach(function (row) {
      var item = document.createElement('li');
      item.className = 'rounded-lg border px-2.5 py-2 text-xs ' + className;
      var path = document.createElement('code');
      path.className = 'mr-2 font-mono font-semibold';
      path.textContent = row.path;
      item.appendChild(path);
      item.appendChild(textNode(row.text));
      list.appendChild(item);
    });
    if (rows.length > 30) {
      var more = document.createElement('li');
      more.className = 'text-xs text-slate-500';
      more.textContent = tr('diffMore', { count: rows.length - 30 });
      list.appendChild(more);
    }
    section.appendChild(heading);
    section.appendChild(list);
    container.appendChild(section);
  }

  function renderDiff() {
    if (!els.diff || !els.compareInput) return;
    els.diff.textContent = '';
    var secondToken = normalizeTokenInput(els.compareInput.value || '');
    var firstToken = normalizeTokenInput(els.input.value || '');
    var note = document.createElement('p');
    note.className = 'text-sm text-slate-500';
    if (!secondToken) {
      note.textContent = tr('diffEmpty');
      els.diff.appendChild(note);
      return;
    }
    if (!firstToken) {
      note.textContent = tr('diffNeedFirst');
      els.diff.appendChild(note);
      return;
    }

    var first = parseToken(firstToken);
    var second = parseToken(secondToken);
    if (!first.header || !first.payload || !second.header || !second.payload) {
      note.className = 'rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800';
      note.textContent = (!first.header || !first.payload) ? tr('diffInvalidFirst') : tr('diffInvalidSecond');
      els.diff.appendChild(note);
      return;
    }

    var firstFlat = {};
    var secondFlat = {};
    flattenDiff(first.header, 'header', firstFlat);
    flattenDiff(first.payload, 'payload', firstFlat);
    flattenDiff(second.header, 'header', secondFlat);
    flattenDiff(second.payload, 'payload', secondFlat);

    var added = [];
    var removed = [];
    var changed = [];
    Object.keys(secondFlat).sort().forEach(function (path) {
      if (!Object.prototype.hasOwnProperty.call(firstFlat, path)) added.push({ path: path, text: diffValueText(path, secondFlat[path]) });
      else if (JSON.stringify(firstFlat[path]) !== JSON.stringify(secondFlat[path])) changed.push({ path: path, text: diffValueText(path, firstFlat[path]) + ' → ' + diffValueText(path, secondFlat[path]) });
    });
    Object.keys(firstFlat).sort().forEach(function (path) {
      if (!Object.prototype.hasOwnProperty.call(secondFlat, path)) removed.push({ path: path, text: diffValueText(path, firstFlat[path]) });
    });

    var summary = document.createElement('div');
    summary.className = 'mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700';
    summary.setAttribute('data-diff-summary', '');
    if (!added.length && !removed.length && !changed.length) summary.textContent = tr('diffNoDifferences');
    else summary.textContent = tr('diffSummary', { added: added.length, removed: removed.length, changed: changed.length });
    els.diff.appendChild(summary);

    var grid = document.createElement('div');
    grid.className = 'grid gap-4 lg:grid-cols-3';
    appendDiffSection(grid, tr('diffAdded'), added, 'border-emerald-200 bg-emerald-50 text-emerald-900');
    appendDiffSection(grid, tr('diffRemoved'), removed, 'border-red-200 bg-red-50 text-red-900');
    appendDiffSection(grid, tr('diffChanged'), changed, 'border-amber-200 bg-amber-50 text-amber-900');
    els.diff.appendChild(grid);

    var firstWarnings = computeWarnings(first.header, first.payload, first.signature);
    var secondWarnings = computeWarnings(second.header, second.payload, second.signature);
    var firstCounts = countSeverities(firstWarnings);
    var secondCounts = countSeverities(secondWarnings);
    var warningBox = document.createElement('div');
    warningBox.className = 'mt-4 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700';
    warningBox.setAttribute('data-diff-warnings', '');
    if (JSON.stringify(firstCounts) === JSON.stringify(secondCounts)) {
      warningBox.textContent = tr('diffWarningsSame', { count: firstWarnings.length });
    } else {
      warningBox.textContent = tr('diffWarningCounts', {
        first: firstWarnings.length,
        second: secondWarnings.length,
        firstCritical: firstCounts.critical + firstCounts.high,
        secondCritical: secondCounts.critical + secondCounts.high,
      });
    }
    els.diff.appendChild(warningBox);
  }

  /* ---------- sensitive claim detection and redaction ---------- */

  var EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
  var UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
  var SENSITIVE_KEYS = {
    accountid: true, address: true, birthdate: true, clientid: true, correlationid: true, dateofbirth: true, deviceid: true, displayname: true,
    email: true, emailaddress: true, emails: true, familyname: true, fullname: true, givenname: true,
    group: true, groups: true, ip: true, ipaddress: true, clientip: true, jku: true, jti: true,
    jwk: true, name: true, oid: true, org: true, orgid: true, organization: true, organizationid: true,
    permission: true, permissions: true, phone: true, phonenumber: true, preferredusername: true,
    loginhint: true, requestid: true, role: true, roles: true, scp: true, scope: true, session: true, sessionid: true,
    sessionstate: true, sid: true, sub: true, tenant: true, tenantid: true, traceid: true, uid: true, uniquename: true, upn: true, userid: true, username: true, x5c: true, x5u: true,
  };

  function hasEmbeddedIdentifier(key) {
    var raw = String(key);
    return EMAIL_RE.test(raw) || UUID_RE.test(raw);
  }

  function isSensitiveKey(key) {
    var raw = String(key);
    var normalized = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    return hasEmbeddedIdentifier(raw) || Boolean(Object.prototype.hasOwnProperty.call(SENSITIVE_KEYS, normalized)) || /(email|username|tenantid|orgid|organizationid|sessionid|deviceid|correlationid|userid)$/.test(normalized);
  }

  function isSensitiveValue(value) {
    return typeof value === 'string' && (EMAIL_RE.test(value) || UUID_RE.test(value));
  }

  function collectSensitiveClaims(value, path, output, depth) {
    var results = output || [];
    var currentPath = path || '';
    var currentDepth = depth || 0;
    if (!value || typeof value !== 'object' || currentDepth > 80) return results;
    Object.keys(value).forEach(function (key) {
      var childPath = currentPath ? currentPath + '.' + key : key;
      var child = value[key];
      if (isSensitiveKey(key) || isSensitiveValue(child)) results.push(childPath);
      if (child && typeof child === 'object') collectSensitiveClaims(child, childPath, results, currentDepth + 1);
    });
    return results;
  }

  function redactClaimPath(path) {
    return String(path)
      .replace(new RegExp(EMAIL_RE.source, 'g'), '[redacted-key]')
      .replace(new RegExp(UUID_RE.source, 'gi'), '[redacted-key]');
  }

  function redactSensitiveValue(value, key, depth) {
    var currentDepth = depth || 0;
    if ((key && isSensitiveKey(key)) || isSensitiveValue(value) || currentDepth > 80) return '[redacted]';
    if (Array.isArray(value)) return value.map(function (item) { return redactSensitiveValue(item, '', currentDepth + 1); });
    if (value && typeof value === 'object') {
      var copy = {};
      var redactedKeyIndex = 0;
      Object.keys(value).forEach(function (childKey) {
        var outputKey = childKey;
        if (hasEmbeddedIdentifier(childKey)) {
          do {
            redactedKeyIndex += 1;
            outputKey = '[redacted-key-' + redactedKeyIndex + ']';
          } while (Object.prototype.hasOwnProperty.call(value, outputKey) || Object.prototype.hasOwnProperty.call(copy, outputKey));
        }
        Object.defineProperty(copy, outputKey, {
          value: redactSensitiveValue(value[childKey], childKey, currentDepth + 1),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      });
      return copy;
    }
    return value;
  }

  function base64UrlEncodeText(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function makeRedactedToken(token) {
    var result = parseToken(token);
    if (!result.header || !result.payload) return null;
    var redactedHeader = redactSensitiveValue(result.header, '');
    var redactedPayload = redactSensitiveValue(result.payload, '');
    return base64UrlEncodeText(JSON.stringify(redactedHeader)) + '.' + base64UrlEncodeText(JSON.stringify(redactedPayload)) + '.redacted';
  }

  /* ---------- security warnings ---------- */

  function computeWarnings(header, payload, signature) {
    var warnings = [];
    if (!header) return warnings;

    var alg = header.alg;
    if (alg === 'none') {
      warnings.push({ severity: 'critical', message: tr('warnAlgNone') });
    } else if (typeof alg !== 'string') {
      warnings.push({ severity: 'high', message: tr(Object.prototype.hasOwnProperty.call(header, 'alg') ? 'warnInvalidAlg' : 'warnMissingAlg') });
    } else if (!alg.trim()) {
      warnings.push({ severity: 'high', message: tr('warnMissingAlg') });
    } else if (/^HS(256|384|512)$/.test(alg)) {
      warnings.push({ severity: 'info', message: tr('warnHmac') });
    } else if (!/^(RS|ES|PS)(256|384|512)$|^EdDSA$/.test(alg)) {
      warnings.push({ severity: 'medium', message: tr('warnUnknownAlg', { alg: displayText(alg, 80) }) });
    }

    if (!Object.prototype.hasOwnProperty.call(header, 'typ') || (typeof header.typ === 'string' && !header.typ.trim())) {
      warnings.push({ severity: 'info', message: tr('warnMissingTyp') });
    } else if (typeof header.typ !== 'string') {
      warnings.push({ severity: 'info', message: tr('warnInvalidTyp') });
    }
    if (alg === 'none' && signature) warnings.push({ severity: 'medium', message: tr('warnNoneWithSignature') });
    if (typeof alg === 'string' && alg && alg !== 'none' && !signature) warnings.push({ severity: 'high', message: tr('warnEmptySignature') });

    var hasRemoteKeyUrl = Object.prototype.hasOwnProperty.call(header, 'jku') || Object.prototype.hasOwnProperty.call(header, 'x5u');
    var hasEmbeddedKey = Object.prototype.hasOwnProperty.call(header, 'jwk') || Object.prototype.hasOwnProperty.call(header, 'x5c');
    if (hasRemoteKeyUrl) warnings.push({ severity: 'high', message: tr('warnRemoteKeyUrl') });
    if (hasEmbeddedKey) warnings.push({ severity: 'high', message: tr('warnEmbeddedKey') });
    var jwkKty = header.jwk && typeof header.jwk === 'object' && typeof header.jwk.kty === 'string' ? header.jwk.kty.toLowerCase() : '';
    var hmacAlg = typeof alg === 'string' && /^HS(256|384|512)$/.test(alg);
    var asymmetricAlg = typeof alg === 'string' && (/^(RS|ES|PS)(256|384|512)$/.test(alg) || alg === 'EdDSA');
    if ((hmacAlg && (hasRemoteKeyUrl || Object.prototype.hasOwnProperty.call(header, 'x5c') || (jwkKty && jwkKty !== 'oct'))) || (asymmetricAlg && jwkKty === 'oct')) {
      warnings.push({ severity: 'high', message: tr('warnKeyAlgorithmMismatch') });
    }
    if (typeof header.kid === 'string' && /(\.\.|%2e|\\|\/|%2f|%5c|%00|\0|^https?:)/i.test(header.kid)) warnings.push({ severity: 'high', message: tr('warnSuspiciousKid') });
    if (Object.prototype.hasOwnProperty.call(header, 'crit')) warnings.push({ severity: 'medium', message: tr('warnCritHeader') });

    if (!payload) return warnings;

    var now = Math.floor(Date.now() / 1000);
    if (!Object.prototype.hasOwnProperty.call(payload, 'exp')) {
      warnings.push({ severity: 'medium', message: tr('warnMissingExp') });
    } else {
      var exp = numericDate(payload.exp);
      if (exp === null) warnings.push({ severity: 'medium', message: tr('warnInvalidExp') });
      else if (exp <= now) warnings.push({ severity: 'high', message: tr('warnExpired', { time: formatDuration(now - exp) }) });
    }

    var hasNbf = Object.prototype.hasOwnProperty.call(payload, 'nbf');
    var nbfTime = null;
    if (hasNbf) {
      nbfTime = numericDate(payload.nbf);
      if (nbfTime === null) warnings.push({ severity: 'medium', message: tr('warnInvalidNbf') });
      else if (nbfTime > now) warnings.push({ severity: 'medium', message: tr('warnNbfFuture', { time: formatDuration(nbfTime - now) }) });
    }

    var hasIat = Object.prototype.hasOwnProperty.call(payload, 'iat');
    var iat = null;
    if (hasIat) {
      iat = numericDate(payload.iat);
      if (iat === null) warnings.push({ severity: 'medium', message: tr('warnInvalidIat') });
      else if (iat > now + 60) warnings.push({ severity: 'medium', message: tr('warnIatFuture', { time: formatDuration(iat - now) }) });
    }

    var stringTimeClaims = ['exp', 'iat', 'nbf'].filter(function (name) {
      return typeof payload[name] === 'string' && numericDate(payload[name]) !== null;
    });
    if (stringTimeClaims.length) warnings.push({ severity: 'medium', message: tr('warnStringTimeClaims', { claims: stringTimeClaims.join(', ') }) });

    if (!Object.prototype.hasOwnProperty.call(payload, 'iss') || typeof payload.iss !== 'string' || !payload.iss.trim()) warnings.push({ severity: 'info', message: tr('warnMissingIss') });

    var audiences = [];
    if (typeof payload.aud === 'string' && payload.aud.trim()) audiences = [payload.aud];
    else if (Array.isArray(payload.aud)) audiences = payload.aud.filter(function (item) { return typeof item === 'string' && item.trim(); });
    if (!Object.prototype.hasOwnProperty.call(payload, 'aud') || !audiences.length) {
      warnings.push({ severity: 'info', message: tr('warnMissingAud') });
    } else {
      if (Array.isArray(payload.aud) && audiences.length !== payload.aud.length) warnings.push({ severity: 'medium', message: tr('warnInvalidAud') });
      var azp = typeof payload.azp === 'string' && payload.azp.trim() ? payload.azp : '';
      if (audiences.length > 1 && !azp) warnings.push({ severity: 'medium', message: tr('warnAzpMissing') });
      if (azp && audiences.indexOf(azp) === -1) warnings.push({ severity: 'medium', message: tr('warnAzpMismatch') });
    }

    var expTime = Object.prototype.hasOwnProperty.call(payload, 'exp') ? numericDate(payload.exp) : null;
    if (expTime !== null && nbfTime !== null && nbfTime >= expTime) warnings.push({ severity: 'high', message: tr('warnNbfAfterExp') });
    if (expTime !== null && iat !== null && iat > expTime) warnings.push({ severity: 'high', message: tr('warnIatAfterExp') });
    if (expTime !== null && iat !== null && expTime > iat && expTime - iat > 30 * 86400) warnings.push({ severity: 'medium', message: tr('warnLongLived') });

    if (typeof payload.iss === 'string') {
      var iss = payload.iss;
      var auth0 = iss.match(/^https:\/\/[A-Za-z0-9-]+\.(?:[a-z0-9-]+\.)?auth0\.com\/?$/i);
      var azure = iss.match(/^https:\/\/(?:login\.microsoftonline\.com|sts\.windows\.net)\/[0-9a-f-]{36}\/?(?:v2\.0)?\/?$/i);
      var firebase = iss.match(/^https:\/\/securetoken\.google\.com\/([A-Za-z0-9-]+)\/?$/);
      var cognito = iss.match(/^https:\/\/cognito-idp\.[a-z0-9-]+\.amazonaws\.com\/[A-Za-z0-9-]+_[A-Za-z0-9]+\/?$/);
      var google = /^https:\/\/accounts\.google\.com$/.test(iss) || iss === 'accounts.google.com';
      var provider = auth0 ? 'Auth0' : azure ? 'Microsoft Entra ID' : firebase ? 'Firebase' : cognito ? 'AWS Cognito' : google ? 'Google' : '';
      if (provider) {
        warnings.push({ severity: 'info', message: tr('providerDetected', { provider: provider }) });
        if (firebase && payload.aud !== firebase[1]) warnings.push({ severity: 'high', message: tr('providerFirebaseAud') });
        if (firebase && typeof payload.auth_time !== 'number') warnings.push({ severity: 'medium', message: tr('providerFirebaseAuthTime') });
        if (azure && typeof payload.tid !== 'string') warnings.push({ severity: 'medium', message: tr('providerAzureTid') });
        if (cognito && payload.token_use !== 'id' && payload.token_use !== 'access') warnings.push({ severity: 'high', message: tr('providerCognitoTokenUse') });
        if (cognito && payload.token_use === 'access' && typeof payload.client_id !== 'string') warnings.push({ severity: 'medium', message: tr('providerCognitoClientId') });
        if (google && Object.prototype.hasOwnProperty.call(payload, 'email') && payload.email_verified !== true) warnings.push({ severity: 'medium', message: tr('providerGoogleEmailVerified') });
      }
    }

    var sensitiveClaims = collectSensitiveClaims(payload);
    if (sensitiveClaims.length) warnings.push({ severity: 'medium', message: tr('warnSensitiveClaims', { claims: sensitiveClaims.slice(0, 6).map(function (claim) { return displayText(redactClaimPath(claim), 100); }).join(', ') }) });

    return warnings;
  }

  function severityStyles(severity) {
    if (severity === 'critical') return ['border-red-300 bg-red-50 text-red-900', 'bg-red-200 text-red-950'];
    if (severity === 'high') return ['border-orange-300 bg-orange-50 text-orange-900', 'bg-orange-200 text-orange-950'];
    if (severity === 'medium') return ['border-amber-300 bg-amber-50 text-amber-900', 'bg-amber-200 text-amber-950'];
    return ['border-sky-200 bg-sky-50 text-sky-900', 'bg-sky-200 text-sky-950'];
  }

  function renderWarnings(warnings) {
    els.warnings.textContent = '';
    if (!warnings.length) {
      var none = document.createElement('p');
      none.className = 'text-sm text-slate-500';
      none.textContent = tr('noWarnings');
      els.warnings.appendChild(none);
      return;
    }
    var list = document.createElement('div');
    list.className = 'space-y-2';
    warnings.forEach(function (warning) {
      var styles = severityStyles(warning.severity);
      var row = document.createElement('div');
      row.className = 'jwt-warning rounded-lg border px-3 py-2 text-sm ' + styles[0];
      row.setAttribute('data-severity', warning.severity);
      var label = document.createElement('span');
      label.className = 'mr-2 inline-flex rounded px-1.5 py-0.5 text-xs font-bold uppercase ' + styles[1];
      label.textContent = tr('severity_' + warning.severity);
      row.appendChild(label);
      row.appendChild(textNode(warning.message));
      list.appendChild(row);
    });
    els.warnings.appendChild(list);
  }

  /* ---------- HMAC signature verification ---------- */

  function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  function hmacHashName(alg) {
    if (alg === 'HS256') return 'SHA-256';
    if (alg === 'HS384') return 'SHA-384';
    if (alg === 'HS512') return 'SHA-512';
    return null;
  }

  function verifyHmac(unsigned, signature, secret, alg) {
    var hashName = hmacHashName(alg);
    if (!hashName) return Promise.resolve(null);
    if (!window.crypto || !window.crypto.subtle) return Promise.reject(new Error('WebCrypto unavailable'));
    var encoder = new TextEncoder();
    var keyPromise = window.crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: { name: hashName } },
      false,
      ['sign']
    );
    return keyPromise.then(function (key) {
      return window.crypto.subtle.sign('HMAC', key, encoder.encode(unsigned));
    }).then(function (signatureBuffer) {
      var expected = new Uint8Array(signatureBuffer);
      var actual;
      try { actual = base64UrlToBytes(signature); } catch (e) { return false; }
      return constantTimeEqual(expected, actual);
    });
  }

  /* ---------- asymmetric signature verification ---------- */

  function asymmetricFamily(alg) {
    if (/^RS(256|384|512)$/.test(alg)) return 'RSASSA-PKCS1-v1_5';
    if (/^PS(256|384|512)$/.test(alg)) return 'RSA-PSS';
    if (/^ES(256|384|512)$/.test(alg)) return 'ECDSA';
    if (alg === 'EdDSA') return 'Ed25519';
    return null;
  }

  function asymmetricHashName(alg) {
    if (/(256)$/.test(alg)) return 'SHA-256';
    if (/(384)$/.test(alg)) return 'SHA-384';
    if (/(512)$/.test(alg)) return 'SHA-512';
    return null;
  }

  function ecdsaCurve(alg) {
    if (alg === 'ES256') return 'P-256';
    if (alg === 'ES384') return 'P-384';
    if (alg === 'ES512') return 'P-521';
    return null;
  }

  function keyInputError(code) {
    var err = new Error(code);
    err.code = code;
    return err;
  }

  function keyMatchesAlgorithm(jwk, alg) {
    if (!jwk || typeof jwk !== 'object') return false;
    var family = asymmetricFamily(alg);
    if (family === 'RSASSA-PKCS1-v1_5' || family === 'RSA-PSS') return jwk.kty === 'RSA';
    if (family === 'ECDSA') return jwk.kty === 'EC' && jwk.crv === ecdsaCurve(alg);
    if (family === 'Ed25519') return jwk.kty === 'OKP' && jwk.crv === 'Ed25519';
    return false;
  }

  function standardBase64ToBytes(text) {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) throw keyInputError('keyInvalid');
    var binary;
    try { binary = atob(text); } catch (err) { throw keyInputError('keyInvalid'); }
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function derLength(length) {
    if (length < 128) return [length];
    var bytes = [];
    var value = length;
    while (value) {
      bytes.unshift(value & 255);
      value = Math.floor(value / 256);
    }
    return [128 + bytes.length].concat(bytes);
  }

  function derBytes(tag, content) {
    return [tag].concat(derLength(content.length)).concat(content);
  }

  function wrapPkcs1RsaKey(pkcs1Bytes) {
    var pkcs1 = Array.prototype.slice.call(pkcs1Bytes);
    var algorithmIdentifier = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
    var bitString = derBytes(0x03, [0].concat(pkcs1));
    var spki = derBytes(0x30, algorithmIdentifier.concat(bitString));
    return new Uint8Array(spki);
  }

  function pemToSpkiBytes(text) {
    var match = text.match(/-----BEGIN (RSA )?PUBLIC KEY-----([\s\S]*?)-----END (?:RSA )?PUBLIC KEY-----/);
    if (!match) throw keyInputError('keyInvalid');
    var body = match[2].replace(/\s+/g, '');
    var bytes = standardBase64ToBytes(body);
    return match[1] ? wrapPkcs1RsaKey(bytes) : bytes;
  }

  function parseVerificationKeyInput(text, alg, kid) {
    var input = (text || '').trim();
    if (!input) throw keyInputError('keyEmpty');
    if (input.length > 200000) throw keyInputError('keyTooLarge');
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(input)) throw keyInputError('keyPrivate');

    if (input.charAt(0) === '{') {
      var parsed;
      try { parsed = JSON.parse(input); } catch (err) { throw keyInputError('keyInvalidJson'); }
      var keys = Array.isArray(parsed.keys) ? parsed.keys : [parsed];
      var compatible = keys.filter(function (jwk) { return keyMatchesAlgorithm(jwk, alg); });
      if (!compatible.length) throw keyInputError('keyNoCompatible');
      var selected = null;
      if (kid) {
        selected = compatible.filter(function (jwk) { return jwk.kid === kid; })[0] || null;
        if (!selected) throw keyInputError('keyKidNotFound');
      } else selected = compatible[0];
      if (Object.prototype.hasOwnProperty.call(selected, 'd')) throw keyInputError('keyPrivate');
      return { format: 'jwk', jwk: selected };
    }

    if (input.indexOf('-----BEGIN') !== -1) return { format: 'spki', bytes: pemToSpkiBytes(input) };
    throw keyInputError('keyInvalid');
  }

  function importAsymmetricKey(keyData, alg) {
    var family = asymmetricFamily(alg);
    var importAlgorithm;
    if (family === 'RSASSA-PKCS1-v1_5') importAlgorithm = { name: family, hash: { name: asymmetricHashName(alg) } };
    else if (family === 'RSA-PSS') importAlgorithm = { name: family, hash: { name: asymmetricHashName(alg) } };
    else if (family === 'ECDSA') importAlgorithm = { name: family, namedCurve: ecdsaCurve(alg) };
    else if (family === 'Ed25519') importAlgorithm = { name: family };
    else return Promise.reject(keyInputError('keyUnsupported'));

    if (keyData.format === 'jwk') return window.crypto.subtle.importKey('jwk', keyData.jwk, importAlgorithm, false, ['verify']);
    return window.crypto.subtle.importKey('spki', keyData.bytes, importAlgorithm, false, ['verify']);
  }

  function asymmetricVerifyAlgorithm(alg) {
    var family = asymmetricFamily(alg);
    if (family === 'RSA-PSS') return { name: family, saltLength: asymmetricHashName(alg) === 'SHA-256' ? 32 : asymmetricHashName(alg) === 'SHA-384' ? 48 : 64 };
    if (family === 'ECDSA') return { name: family, hash: { name: asymmetricHashName(alg) } };
    return { name: family };
  }

  function verifyAsymmetric(unsigned, signature, keyText, alg, kid) {
    if (!window.crypto || !window.crypto.subtle) return Promise.reject(new Error('WebCrypto unavailable'));
    var keyData;
    try { keyData = parseVerificationKeyInput(keyText, alg, kid); } catch (err) { return Promise.reject(err); }
    var signatureBytes;
    try { signatureBytes = base64UrlToBytes(signature); } catch (err) { return Promise.resolve(false); }
    return importAsymmetricKey(keyData, alg).then(function (key) {
      return window.crypto.subtle.verify(asymmetricVerifyAlgorithm(alg), key, signatureBytes, new TextEncoder().encode(unsigned));
    });
  }

  function renderSignatureVerification(result) {
    var run = ++state.verifyRun;
    var alg = result.header && typeof result.header.alg === 'string' ? result.header.alg : '';
    var secret = els.secret.value;
    var keyText = els.keyInput ? els.keyInput.value : '';

    if (!result.parts.length || result.errors.length) {
      setSignatureStatus('neutral', tr('signatureUnavailable'));
      return;
    }
    if (alg === 'none') {
      setSignatureStatus('neutral', tr('signatureNone'));
      return;
    }

    var unsigned = result.parts[0] + '.' + result.parts[1];
    if (hmacHashName(alg)) {
      if (!secret) {
        setSignatureStatus('neutral', tr('signatureEmpty'));
        return;
      }
      setSignatureStatus('info', tr('signatureVerifying'));
      verifyHmac(unsigned, result.signature, secret, alg).then(function (valid) {
        if (run !== state.verifyRun) return;
        setSignatureStatus(valid ? 'ok' : 'err', valid ? tr('signatureValid') : tr('signatureInvalid'));
        if (valid) setStatus('ok', tr('validVerified'));
      }).catch(function () {
        if (run !== state.verifyRun) return;
        setSignatureStatus('err', tr('signatureError'));
      });
      return;
    }

    if (asymmetricFamily(alg)) {
      if (!keyText.trim()) {
        setSignatureStatus('neutral', tr('signatureKeyEmpty'));
        return;
      }
      setSignatureStatus('info', tr('signatureVerifying'));
      var kid = result.header && typeof result.header.kid === 'string' ? result.header.kid : '';
      verifyAsymmetric(unsigned, result.signature, keyText, alg, kid).then(function (valid) {
        if (run !== state.verifyRun) return;
        setSignatureStatus(valid ? 'ok' : 'err', valid ? tr('signatureValid') : tr('signatureInvalid'));
        if (valid) setStatus('ok', tr('validVerified'));
      }).catch(function (err) {
        if (run !== state.verifyRun) return;
        var key = err && err.code && t[err.code] ? err.code : 'signatureError';
        setSignatureStatus('err', tr(key));
      });
      return;
    }

    setSignatureStatus('info', tr('signatureUnsupported', { alg: alg ? displayText(alg, 80) : tr('unknownAlg') }));
  }

  /* ---------- local HMAC test-token signer ---------- */

  function bytesToBase64Url(bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function encoderError(code) {
    var err = new Error(code);
    err.code = code;
    return err;
  }

  function parseEncoderJson(text, code) {
    if (!text.trim()) throw encoderError(code);
    if (text.length > 100000) throw encoderError('encodeTooLarge');
    try {
      var value = JSON.parse(text);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not object');
      return value;
    } catch (err) {
      throw encoderError(code);
    }
  }

  function signTestToken() {
    if (!els.encodeOutput || !els.encodeStatus) return;
    els.encodeStatus.textContent = '';
    try {
      var header = parseEncoderJson(els.encodeHeader.value, 'encodeInvalidHeader');
      var payload = parseEncoderJson(els.encodePayload.value, 'encodeInvalidPayload');
      var alg = typeof header.alg === 'string' ? header.alg : '';
      if (!hmacHashName(alg)) throw encoderError('encodeUnsupportedAlg');
      if (!els.encodeSecret.value) throw encoderError('encodeMissingSecret');
      var unsigned = base64UrlEncodeText(JSON.stringify(header)) + '.' + base64UrlEncodeText(JSON.stringify(payload));
      var encoder = new TextEncoder();
      els.encodeStatus.className = 'text-sm text-sky-700';
      els.encodeStatus.textContent = tr('encodeSigning');
      window.crypto.subtle.importKey('raw', encoder.encode(els.encodeSecret.value), { name: 'HMAC', hash: { name: hmacHashName(alg) } }, false, ['sign']).then(function (key) {
        return window.crypto.subtle.sign('HMAC', key, encoder.encode(unsigned));
      }).then(function (signature) {
        state.encodedToken = unsigned + '.' + bytesToBase64Url(new Uint8Array(signature));
        els.encodeOutput.textContent = state.encodedToken;
        if (els.encodeCopy) els.encodeCopy.disabled = false;
        els.encodeStatus.className = 'text-sm text-emerald-700';
        els.encodeStatus.textContent = tr('encodeSuccess');
      }).catch(function () {
        els.encodeStatus.className = 'text-sm text-red-700';
        els.encodeStatus.textContent = tr('encodeError');
      });
    } catch (err) {
      state.encodedToken = '';
      els.encodeOutput.textContent = '';
      if (els.encodeCopy) els.encodeCopy.disabled = true;
      els.encodeStatus.className = 'text-sm text-red-700';
      els.encodeStatus.textContent = tr(err && err.code && t[err.code] ? err.code : 'encodeError');
    }
  }

  /* ---------- rendering ---------- */

  function clearOutputs() {
    els.headerOutput.textContent = '';
    els.payloadOutput.textContent = '';
    els.signatureOutput.textContent = '';
    els.warnings.textContent = '';
    els.claims.textContent = '';
    els.headerNote.textContent = '';
    els.payloadNote.textContent = '';
    els.headerNote.classList.add('hidden');
    els.payloadNote.classList.add('hidden');
    state.headerCopy = '';
    state.payloadCopy = '';
    updateButtons();
  }

  function updateButtons() {
    els.copyHeader.disabled = !state.headerCopy;
    els.copyPayload.disabled = !state.payloadCopy;
    if (els.share) els.share.disabled = !state.shareableToken;
    if (els.shareRedacted) els.shareRedacted.disabled = !state.payloadCopy;
    if (els.copyReport) els.copyReport.disabled = !state.currentToken;
    if (els.shareNote) {
      els.shareNote.textContent = state.shareTooLarge ? tr('shareTooLarge', { max: Math.floor(MAX_HASH_INPUT / 1000) }) : '';
      els.shareNote.classList.toggle('hidden', !state.shareTooLarge);
    }
  }

  function errorMessageFor(error) {
    if (error.kind === 'jwe') return tr('jweUnsupported');
    if (error.kind === 'parts') return tr('invalidParts');
    if (error.kind === 'base64') return tr('invalidBase64', { part: tr('part_' + error.part) });
    return tr('invalidJsonPart', { part: tr('part_' + error.part) });
  }

  function render() {
    var token = normalizeTokenInput(els.input.value);
    state.verifyRun++;

    if (!token) {
      clearOutputs();
      state.currentToken = '';
      state.lastResult = null;
      state.lastWarnings = [];
      setStatus('neutral', tr('emptyState'));
      setSignatureStatus('neutral', tr('signatureEmpty'));
      renderClaims(null);
      renderTimeline(null);
      renderDiff();
      syncHash('');
      return;
    }

    var result = parseToken(token);
    state.currentToken = token;
    state.lastResult = result;

    if (result.header) {
      var headerText = stringifyPretty(result.header);
      state.headerCopy = headerText || result.headerRaw;
      if (headerText) renderHighlighted(els.headerOutput, headerText, els.headerNote);
      else renderPlain(els.headerOutput, result.headerRaw || '', els.headerNote);
    } else {
      state.headerCopy = '';
      renderPlain(els.headerOutput, result.headerRaw || '', els.headerNote);
    }

    if (result.payload) {
      var payloadText = stringifyPretty(result.payload);
      state.payloadCopy = payloadText || result.payloadRaw;
      if (payloadText) renderHighlighted(els.payloadOutput, payloadText, els.payloadNote);
      else renderPlain(els.payloadOutput, result.payloadRaw || '', els.payloadNote);
    } else {
      state.payloadCopy = '';
      renderPlain(els.payloadOutput, result.payloadRaw || '', els.payloadNote);
    }

    els.signatureOutput.textContent = result.signature || tr('emptySignature');
    updateButtons();

    if (result.errors.length) {
      setStatus('err', result.errors.map(errorMessageFor).join(' · '));
    } else {
      setStatus('ok', tr('validStructure'));
    }

    var warnings = computeWarnings(result.header, result.payload, result.signature);
    state.lastWarnings = warnings;
    renderWarnings(warnings);
    renderClaims(result.payload);
    renderTimeline(result.payload);
    renderDiff();
    renderSignatureVerification(result);
    syncHash(token);
  }

  /* ---------- shareable URL hash ---------- */

  function syncHash(token) {
    var hash = '';
    state.shareableToken = '';
    state.shareTooLarge = Boolean(token && token.length >= MAX_HASH_INPUT);
    if (token && token.length < MAX_HASH_INPUT) {
      try {
        hash = '#jwt=' + encodeURIComponent(JSON.stringify({ v: 1, t: token }));
        state.shareableToken = token;
      } catch (e) {
        hash = '';
      }
    }
    try {
      history.replaceState(null, '', location.pathname + location.search + hash);
    } catch (e) { /* ignore */ }
    updateButtons();
  }

  function repairHash() {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
  }

  function loadHash() {
    if (!location.hash || location.hash.indexOf('#jwt=') !== 0) return;
    var encoded = location.hash.slice('#jwt='.length);
    var payload;
    try {
      payload = JSON.parse(decodeURIComponent(encoded));
    } catch (e) {
      els.input.value = '';
      repairHash();
      return;
    }
    if (!payload || typeof payload !== 'object' || typeof payload.t !== 'string' || !payload.t.trim()) {
      els.input.value = '';
      repairHash();
      return;
    }
    els.input.value = payload.t;
  }

  /* ---------- redacted incident report ---------- */

  function sha256Hex(text) {
    if (!window.crypto || !window.crypto.subtle) return Promise.resolve('unavailable');
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buffer) {
      return Array.prototype.map.call(new Uint8Array(buffer), function (byte) {
        return byte.toString(16).padStart(2, '0');
      }).join('');
    });
  }

  function reportScalar(value) {
    if (value === undefined || value === null || value === '') return tr('reportNotPresent');
    if (Array.isArray(value)) return value.join(', ');
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function buildIncidentReport(result, warnings, fingerprint) {
    var header = result && result.header ? result.header : {};
    var payload = result && result.payload ? result.payload : {};
    var lines = [
      '# ' + tr('reportHeading'),
      '',
      '- ' + tr('reportStructure') + ': ' + (result && !result.errors.length ? tr('validStructure') : tr('reportInvalidStructure')),
      '- ' + tr('reportAlgorithm') + ': ' + reportScalar(header.alg),
      '- ' + tr('reportType') + ': ' + reportScalar(header.typ),
      '- ' + tr('reportIssuer') + ': ' + reportScalar(payload.iss),
      '- ' + tr('reportAudience') + ': ' + reportScalar(payload.aud),
      '- ' + tr('reportSubject') + ': ' + (payload.sub ? '[redacted]' : tr('reportNotPresent')),
      '- ' + tr('reportFingerprint') + ': ' + fingerprint,
    ];
    var exp = numericDate(payload.exp);
    if (exp !== null) lines.push('- ' + tr('reportExpiration') + ': ' + formatDate(exp) + ' (' + temporalText('exp', exp) + ')');
    lines.push('', '## ' + tr('reportWarnings'));
    if (warnings.length) {
      warnings.forEach(function (warning) {
        lines.push('- [' + tr('severity_' + warning.severity) + '] ' + warning.message);
      });
    } else {
      lines.push('- ' + tr('noWarnings'));
    }
    var sensitiveClaims = payload ? collectSensitiveClaims(payload) : [];
    lines.push('', '## ' + tr('reportSensitiveClaims'));
    if (sensitiveClaims.length) {
      sensitiveClaims.slice(0, 30).forEach(function (claim) {
        lines.push('- ' + redactClaimPath(claim) + ': [redacted]');
      });
      if (sensitiveClaims.length > 30) lines.push('- …');
    } else {
      lines.push('- ' + tr('reportNoSensitiveClaims'));
    }
    lines.push('', tr('reportPrivacyNote'));
    return lines.join('\n');
  }

  /* ---------- actions ---------- */

  function fallbackCopyText(text) {
    return new Promise(function (resolve) {
      var area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      var copied = false;
      try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
      document.body.removeChild(area);
      resolve(copied);
    });
  }

  function writeClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () {
        return fallbackCopyText(text);
      });
    }
    return fallbackCopyText(text);
  }

  function copyText(text, button, doneKey, labelKey) {
    if (!text) return;
    writeClipboard(text).then(function (copied) {
      if (!copied) return;
      button.textContent = tr(doneKey);
      setTimeout(function () { button.textContent = tr(labelKey); }, 1500);
    });
  }

  var controlsForm = document.getElementById('jwt-controls');
  if (controlsForm) {
    controlsForm.addEventListener('submit', function (event) {
      event.preventDefault();
    });
  }
  els.input.addEventListener('input', render);
  els.secret.addEventListener('input', render);
  if (els.keyInput) els.keyInput.addEventListener('input', render);
  if (els.clockSkew) els.clockSkew.addEventListener('change', render);
  if (els.compareInput) els.compareInput.addEventListener('input', renderDiff);

  els.copyHeader.addEventListener('click', function () {
    copyText(state.headerCopy, els.copyHeader, 'copied', 'copyLabel');
  });

  els.copyPayload.addEventListener('click', function () {
    copyText(state.payloadCopy, els.copyPayload, 'copied', 'copyLabel');
  });

  els.share.addEventListener('click', function () {
    if (!state.shareableToken) return;
    var hash = '#jwt=' + encodeURIComponent(JSON.stringify({ v: 1, t: state.shareableToken }));
    var url = location.origin + location.pathname + location.search + hash;
    writeClipboard(url).then(function (copied) {
      if (!copied) return;
      els.share.textContent = tr('copiedLink');
      setTimeout(function () { els.share.textContent = tr('shareLabel'); }, 1500);
    });
  });

  if (els.shareRedacted) {
    els.shareRedacted.addEventListener('click', function () {
      var redacted = makeRedactedToken(normalizeTokenInput(els.input.value));
      if (!redacted) return;
      if (redacted.length >= MAX_HASH_INPUT) {
        if (els.shareNote) {
          els.shareNote.textContent = tr('redactedTooLarge', { max: Math.floor(MAX_HASH_INPUT / 1000) });
          els.shareNote.classList.remove('hidden');
        }
        return;
      }
      var hash = '#jwt=' + encodeURIComponent(JSON.stringify({ v: 1, t: redacted }));
      var url = location.origin + location.pathname + location.search + hash;
      writeClipboard(url).then(function (copied) {
        if (!copied) return;
        els.shareRedacted.textContent = tr('copiedRedactedLink');
        setTimeout(function () { els.shareRedacted.textContent = tr('shareRedactedLabel'); }, 1800);
      });
    });
  }

  if (els.copyReport) {
    els.copyReport.addEventListener('click', function () {
      if (!state.currentToken || !state.lastResult) return;
      sha256Hex(state.currentToken).then(function (fingerprint) {
        var report = buildIncidentReport(state.lastResult, state.lastWarnings, fingerprint);
        return writeClipboard(report).then(function (copied) {
          if (!copied) return;
          els.copyReport.textContent = tr('copiedReport');
          setTimeout(function () { els.copyReport.textContent = tr('reportLabel'); }, 1800);
        });
      });
    });
  }

  if (els.encodeSign) {
    els.encodeSign.addEventListener('click', signTestToken);
  }
  if (els.encodeCopy) {
    els.encodeCopy.addEventListener('click', function () {
      copyText(state.encodedToken, els.encodeCopy, 'copied', 'copyLabel');
    });
  }

  window.addEventListener('hashchange', function () {
    loadHash();
    render();
  });

  /* ---------- init ---------- */

  loadHash();
  render();
  window.__jwtDecoderReady = true;
})();
