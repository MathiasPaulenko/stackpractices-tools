/* Unix Timestamp Converter — timestamp/date conversion, unit detection and log extraction. */
(function () {
  'use strict';

  var root = document.getElementById('uts-root');
  if (!root) return;
  var i18nEl = document.getElementById('uts-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }
  function tr(key, vars) {
    var s = t[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  var els = {
    timestamp: document.getElementById('uts-timestamp'),
    unit: document.getElementById('uts-unit'),
    timezone: document.getElementById('uts-timezone'),
    datetime: document.getElementById('uts-datetime'),
    iso: document.getElementById('uts-iso'),
    logs: document.getElementById('uts-logs'),
    now: document.getElementById('uts-now'),
    error: document.getElementById('uts-error'),
    outIso: document.getElementById('uts-out-iso'),
    outZone: document.getElementById('uts-out-zone'),
    outRfc: document.getElementById('uts-out-rfc'),
    outRelative: document.getElementById('uts-out-relative'),
    outSeconds: document.getElementById('uts-out-seconds'),
    outMs: document.getElementById('uts-out-ms'),
    outUnit: document.getElementById('uts-out-unit'),
    warnings: document.getElementById('uts-warnings'),
    dateResult: document.getElementById('uts-date-result'),
    isoResult: document.getElementById('uts-iso-result'),
    batchResults: document.getElementById('uts-batch-results'),
    share: document.getElementById('uts-share'),
    copySeconds: document.getElementById('uts-copy-seconds'),
    copyIso: document.getElementById('uts-copy-iso'),
    feedback: document.getElementById('uts-feedback'),
  };
  if (!els.timestamp) return;

  var state = { timestamp: '', unit: 'auto', timezone: 'local', datetime: '', iso: '', logs: '' };
  var locale = document.documentElement.lang === 'es' ? 'es-ES' : 'en-US';
  var updating = false;

  function pow10(exp) {
    return 10n ** BigInt(exp);
  }

  function parseNumericScaled(raw) {
    var s = String(raw || '').trim();
    var match = s.match(/^([+-]?)(\d{1,40})(?:\.(\d{1,9}))?$/);
    if (!match) return null;
    try {
      var negative = match[1] === '-';
      var fraction = (match[3] || '').padEnd(9, '0');
      return {
        scaled: BigInt((negative ? '-' : '') + match[2] + fraction),
        integer: BigInt((negative ? '-' : '') + match[2]),
      };
    } catch (e) { return null; }
  }

  function detectUnit(big) {
    var abs = big < 0n ? -big : big;
    if (abs < 100000000000n) return 's';
    if (abs < 100000000000000n) return 'ms';
    if (abs < 100000000000000000n) return 'us';
    return 'ns';
  }

  function formatScaled(value, scale) {
    var negative = value < 0n;
    var digits = (negative ? -value : value).toString().padStart(scale + 1, '0');
    var integer = digits.slice(0, digits.length - scale);
    var fraction = digits.slice(-scale).replace(/0+$/, '');
    return (negative ? '-' : '') + integer + (fraction ? '.' + fraction : '');
  }

  function unitPower(unit) {
    return unit === 's' ? 0 : unit === 'ms' ? 3 : unit === 'us' ? 6 : 9;
  }

  function parseTimestamp(raw, forcedUnit) {
    var s = String(raw || '').trim();
    if (!s) return { empty: true };
    var parsedNumber = parseNumericScaled(s);
    if (parsedNumber === null) return { error: tr('invalidTimestamp') };
    var unit = forcedUnit === 'auto' ? detectUnit(parsedNumber.integer) : forcedUnit;
    var power = unitPower(unit);
    var msScale = 9 + power - 3;
    var secondsScale = 9 + power;
    var msDivisor = pow10(msScale);
    var ms = Number(parsedNumber.scaled / msDivisor);
    return finish(ms, unit, parsedNumber, msDivisor, secondsScale, msScale);
  }

  function finish(ms, unit, parsedNumber, msDivisor, secondsScale, msScale) {
    var absScaled = parsedNumber.scaled < 0n ? -parsedNumber.scaled : parsedNumber.scaled;
    if (absScaled > 8640000000000000n * msDivisor) return { error: tr('outOfRange') };
    if (!Number.isFinite(ms) || Math.abs(ms) > 8640000000000000) return { error: tr('outOfRange') };
    var date = new Date(ms);
    if (isNaN(date.getTime())) return { error: tr('outOfRange') };
    var warnings = [];
    var integerSeconds = parsedNumber.scaled / pow10(secondsScale);
    if (integerSeconds > 2147483647n) warnings.push(tr('warn2038'));
    if (parsedNumber.scaled < 0n) warnings.push(tr('warnNegative'));
    if (parsedNumber.scaled % msDivisor !== 0n) warnings.push(tr('warnSubMs'));
    return {
      ms: ms,
      date: date,
      unit: unit,
      warnings: warnings,
      exactSeconds: formatScaled(parsedNumber.scaled, secondsScale),
      exactMs: formatScaled(parsedNumber.scaled, msScale),
    };
  }

  function zoneName() {
    return state.timezone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'local' : state.timezone;
  }

  function formatZone(date) {
    return new Intl.DateTimeFormat(locale, {
      timeZone: zoneName() === 'local' ? undefined : zoneName(),
      year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short',
    }).format(date);
  }

  function relative(date) {
    var diff = date.getTime() - Date.now();
    var abs = Math.abs(diff);
    var units = [
      ['year', 31536000000], ['month', 2592000000], ['day', 86400000],
      ['hour', 3600000], ['minute', 60000], ['second', 1000],
    ];
    for (var i = 0; i < units.length; i++) {
      if (abs >= units[i][1] || i === units.length - 1) {
        return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(diff / units[i][1]), units[i][0]);
      }
    }
    return '';
  }

  function setNeutral() {
    [els.outIso, els.outZone, els.outRfc, els.outRelative, els.outSeconds, els.outMs, els.outUnit].forEach(function (el) { el.textContent = '—'; });
    els.warnings.textContent = '';
    els.error.textContent = '';
    els.error.classList.add('hidden');
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.classList.remove('hidden');
    [els.outIso, els.outZone, els.outRfc, els.outRelative, els.outSeconds, els.outMs, els.outUnit].forEach(function (el) { el.textContent = '—'; });
    els.warnings.textContent = '';
  }

  function renderTimestamp() {
    var parsed = parseTimestamp(state.timestamp, state.unit);
    if (parsed.empty) { setNeutral(); return; }
    if (parsed.error) { showError(parsed.error); return; }
    els.error.textContent = '';
    els.error.classList.add('hidden');
    els.outIso.textContent = parsed.date.toISOString();
    els.outZone.textContent = formatZone(parsed.date);
    els.outRfc.textContent = parsed.date.toUTCString();
    els.outRelative.textContent = relative(parsed.date);
    els.outSeconds.textContent = parsed.exactSeconds;
    els.outMs.textContent = parsed.exactMs;
    els.outUnit.textContent = tr('unit_' + parsed.unit);
    els.warnings.textContent = '';
    parsed.warnings.forEach(function (message) {
      var row = document.createElement('p');
      row.className = 'uts-warning rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900';
      row.textContent = message;
      els.warnings.appendChild(row);
    });
  }

  function partsInZone(ms, timeZone) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone === 'local' ? undefined : timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(new Date(ms));
    var out = {};
    parts.forEach(function (part) { if (part.type !== 'literal') out[part.type] = Number(part.value); });
    if (out.hour === 24) out.hour = 0;
    return out;
  }

  function utcTime(year, month, day, hour, minute, second) {
    var date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, 0);
    return date.getTime();
  }

  function wallTimeInZone(ms, timeZone) {
    var seen = partsInZone(ms, timeZone);
    return utcTime(seen.year, seen.month, seen.day, seen.hour, seen.minute, seen.second);
  }

  function validWallTime(wanted) {
    if (wanted.month < 1 || wanted.month > 12 || wanted.hour > 23 || wanted.minute > 59 || wanted.second > 59) return false;
    var ms = utcTime(wanted.year, wanted.month, wanted.day, wanted.hour, wanted.minute, wanted.second);
    var check = new Date(ms);
    return check.getUTCFullYear() === wanted.year && check.getUTCMonth() === wanted.month - 1 && check.getUTCDate() === wanted.day;
  }

  function parseWallTime(value) {
    var match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return null;
    var wanted = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]), hour: Number(match[4]), minute: Number(match[5]), second: Number(match[6] || 0) };
    return validWallTime(wanted) ? wanted : null;
  }

  function zonedDateTimeToUtcInfo(value, timeZone) {
    var wanted = parseWallTime(value);
    if (!wanted) return { ms: NaN, kind: 'invalid' };
    var wall = utcTime(wanted.year, wanted.month, wanted.day, wanted.hour, wanted.minute, wanted.second);
    var offsets = {};
    for (var delta = -172800000; delta <= 172800000; delta += 1800000) {
      var probe = wall + delta;
      offsets[String(wallTimeInZone(probe, timeZone) - probe)] = true;
    }
    var candidates = [];
    Object.keys(offsets).forEach(function (key) {
      var candidate = wall - Number(key);
      if (wallTimeInZone(candidate, timeZone) === wall && candidates.indexOf(candidate) === -1) candidates.push(candidate);
    });
    candidates.sort(function (a, b) { return a - b; });
    if (candidates.length) return { ms: candidates[0], kind: candidates.length > 1 ? 'ambiguous' : 'normal' };
    return { ms: NaN, kind: 'nonexistent' };
  }

  function secondsFromMilliseconds(ms) {
    var negative = ms < 0;
    var absolute = Math.abs(Math.floor(ms));
    var seconds = Math.floor(absolute / 1000);
    var remainder = absolute % 1000;
    return (negative ? '-' : '') + seconds + (remainder ? '.' + String(remainder).padStart(3, '0').replace(/0+$/, '') : '');
  }

  function timestampResultText(ms) {
    var date = new Date(ms);
    return tr('dateResult', {
      seconds: secondsFromMilliseconds(ms),
      ms: Math.floor(ms),
      iso: date.toISOString(),
    });
  }

  function renderDateConversion() {
    if (!state.datetime) {
      els.dateResult.textContent = tr('dateNeutral');
      return;
    }
    var info = zonedDateTimeToUtcInfo(state.datetime, zoneName());
    if (info.kind === 'invalid') {
      els.dateResult.textContent = tr('invalidDate');
      return;
    }
    if (info.kind === 'nonexistent') {
      els.dateResult.textContent = tr('dstNonexistent', { zone: zoneName() });
      return;
    }
    var result = timestampResultText(info.ms);
    els.dateResult.textContent = info.kind === 'ambiguous' ? tr('dstAmbiguous', { iso: new Date(info.ms).toISOString() }) + ' ' + result : result;
  }

  function normalizeIsoOffset(offset) {
    if (offset === 'Z' || offset === 'z') return 'Z';
    var compact = offset.replace(':', '');
    return compact.slice(0, 3) + ':' + compact.slice(3);
  }

  function renderIsoConversion() {
    var value = state.iso.trim();
    if (!value) {
      els.isoResult.textContent = tr('isoNeutral');
      return;
    }
    var match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:\s*(Z|z|[+-]\d{2}:?\d{2}))?)?$/);
    if (!match) {
      els.isoResult.textContent = tr('isoInvalid');
      return;
    }
    var wanted = {
      year: Number(match[1]), month: Number(match[2]), day: Number(match[3]),
      hour: Number(match[4] || 0), minute: Number(match[5] || 0), second: Number(match[6] || 0),
    };
    if (!validWallTime(wanted)) {
      els.isoResult.textContent = tr('isoInvalid');
      return;
    }
    var ms;
    var ambiguous = false;
    if (match[8]) {
      var offset = normalizeIsoOffset(match[8]);
      var offsetMatch = offset === 'Z' ? null : offset.match(/^([+-])(\d{2}):(\d{2})$/);
      if (offsetMatch && (Number(offsetMatch[2]) > 14 || (Number(offsetMatch[2]) === 14 && Number(offsetMatch[3]) !== 0))) {
        els.isoResult.textContent = tr('isoInvalid');
        return;
      }
      var fraction = (match[7] || '').slice(0, 3).padEnd(3, '0');
      var iso = match[1] + '-' + match[2] + '-' + match[3] + 'T' + String(wanted.hour).padStart(2, '0') + ':' + String(wanted.minute).padStart(2, '0') + ':' + String(wanted.second).padStart(2, '0') + '.' + fraction + offset;
      ms = Date.parse(iso);
    } else {
      var localValue = match[1] + '-' + match[2] + '-' + match[3] + 'T' + String(wanted.hour).padStart(2, '0') + ':' + String(wanted.minute).padStart(2, '0') + ':' + String(wanted.second).padStart(2, '0');
      var info = zonedDateTimeToUtcInfo(localValue, zoneName());
      if (info.kind === 'nonexistent') {
        els.isoResult.textContent = tr('dstNonexistent', { zone: zoneName() });
        return;
      }
      ambiguous = info.kind === 'ambiguous';
      ms = info.ms;
    }
    if (!Number.isFinite(ms) || Math.abs(ms) > 8640000000000000) {
      els.isoResult.textContent = tr('isoInvalid');
      return;
    }
    var notes = [];
    if (ambiguous) notes.push(tr('dstAmbiguous', { iso: new Date(ms).toISOString() }));
    if ((match[7] || '').length > 3 && /[1-9]/.test((match[7] || '').slice(3))) notes.push(tr('isoPrecision'));
    notes.push(timestampResultText(ms));
    els.isoResult.textContent = notes.join(' ');
  }

  function extractCandidates(textValue) {
    var matches = String(textValue || '').match(/(?<![\d.])[+-]?\d{9,19}(?:\.\d{1,6})?(?![\d.])/g);
    if (!matches) return [];
    var seen = {};
    var out = [];
    matches.forEach(function (value) {
      if (!seen[value] && out.length < 20) {
        seen[value] = true;
        out.push(value);
      }
    });
    return out;
  }

  function renderBatch() {
    els.batchResults.textContent = '';
    if (!state.logs.trim()) {
      var neutral = document.createElement('p');
      neutral.className = 'text-sm text-slate-500';
      neutral.textContent = tr('batchNeutral');
      els.batchResults.appendChild(neutral);
      return;
    }
    var candidates = extractCandidates(state.logs);
    if (!candidates.length) {
      var none = document.createElement('p');
      none.className = 'text-sm text-slate-500';
      none.textContent = tr('batchNone');
      els.batchResults.appendChild(none);
      return;
    }
    candidates.forEach(function (raw) {
      var parsed = parseTimestamp(raw, 'auto');
      var row = document.createElement('div');
      row.className = 'uts-batch-row rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
      var left = document.createElement('code');
      left.className = 'font-mono text-xs text-slate-600';
      left.textContent = raw;
      var right = document.createElement('span');
      right.className = 'ml-3 text-slate-800';
      right.textContent = parsed.error ? parsed.error : parsed.date.toISOString() + ' · ' + tr('unit_' + parsed.unit) + ' · ' + relative(parsed.date);
      row.appendChild(left);
      row.appendChild(right);
      els.batchResults.appendChild(row);
    });
  }

  function bounded(value, maxLength) {
    return String(value || '').slice(0, maxLength);
  }

  function syncHash() {
    var payload = { v: 1, ts: bounded(state.timestamp, 128), u: state.unit, tz: bounded(state.timezone, 64), dt: bounded(state.datetime, 32), iso: bounded(state.iso, 64) };
    history.replaceState(null, '', '#uts=' + encodeURIComponent(JSON.stringify(payload)));
  }

  function render() {
    renderTimestamp();
    renderDateConversion();
    renderIsoConversion();
    renderBatch();
    syncHash();
  }

  function copyText(value, button, doneKey, resetKey) {
    if (!value || value === '—') return;
    function done(copied) {
      if (!copied) return;
      button.textContent = tr(doneKey);
      setTimeout(function () { button.textContent = tr(resetKey); }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(function () { done(true); }, function () { done(false); });
  }

  els.timestamp.addEventListener('input', function () {
    if (updating) return;
    state.timestamp = els.timestamp.value;
    render();
  });
  els.unit.addEventListener('change', function () {
    state.unit = els.unit.value;
    render();
  });
  els.timezone.addEventListener('change', function () {
    state.timezone = els.timezone.value;
    render();
  });
  els.datetime.addEventListener('input', function () {
    state.datetime = els.datetime.value;
  state.iso = els.iso ? els.iso.value : '';
    render();
  });
  els.iso.addEventListener('input', function () {
    state.iso = els.iso.value;
    render();
  });
  els.logs.addEventListener('input', function () {
    state.logs = els.logs.value;
    renderBatch();
  });
  els.share.addEventListener('click', function () { copyText(location.href, els.share, 'copiedLink', 'shareLabel'); });
  els.copySeconds.addEventListener('click', function () { copyText(els.outSeconds.textContent, els.copySeconds, 'copied', 'copySeconds'); });
  els.copyIso.addEventListener('click', function () { copyText(els.outIso.textContent, els.copyIso, 'copied', 'copyIso'); });

  function updateNow() {
    var now = Date.now();
    els.now.textContent = tr('nowLine', { seconds: Math.floor(now / 1000), ms: now, iso: new Date(now).toISOString() });
  }

  function restore() {
    if (!location.hash || location.hash.indexOf('#uts=') !== 0) return;
    try {
      var payload = JSON.parse(decodeURIComponent(location.hash.slice(5)));
      state.timestamp = typeof payload.ts === 'string' ? payload.ts : '';
      state.unit = ['auto', 's', 'ms', 'us', 'ns'].indexOf(payload.u) !== -1 ? payload.u : 'auto';
      var payloadTimezone = typeof payload.tz === 'string' ? payload.tz : 'local';
      state.timezone = Array.prototype.some.call(els.timezone.options, function (opt) { return opt.value === payloadTimezone; }) ? payloadTimezone : 'local';
      state.datetime = typeof payload.dt === 'string' ? payload.dt : '';
      state.iso = typeof payload.iso === 'string' ? payload.iso : '';
    } catch (e) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    updating = true;
    els.timestamp.value = state.timestamp;
    els.unit.value = state.unit;
    els.timezone.value = state.timezone;
    els.datetime.value = state.datetime;
    els.iso.value = state.iso;
    updating = false;
  }

  state.timestamp = els.timestamp.value;
  state.unit = els.unit.value;
  state.timezone = els.timezone.value;
  state.datetime = els.datetime.value;
  restore();
  updateNow();
  render();
  setInterval(updateNow, 1000);
  window.__unixTimestampReady = true;
})();
