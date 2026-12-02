/* Cron expression generator — 100% client-side.
   Parses, validates, explains and previews cron schedules. State in URL hash. */
(function () {
  'use strict';

  var root = document.getElementById('cbg-root');
  if (!root) return;

  var i18nEl = document.getElementById('cbg-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var exprInput = document.getElementById('cbg-expr');
  var fieldInputs = {};
  ['minute', 'hour', 'dom', 'month', 'dow'].forEach(function (f) {
    fieldInputs[f] = document.getElementById('cbg-f-' + f);
  });
  var descEl = document.getElementById('cbg-desc');
  var nextEl = document.getElementById('cbg-next');
  var errEl = document.getElementById('cbg-error');
  var copyExprBtn = document.getElementById('cbg-copy-expr');
  var copyLinkBtn = document.getElementById('cbg-copy-link');
  var feedback = document.getElementById('cbg-feedback');

  var MONTH_NAMES = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var DOW_NAMES = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  var MACROS = {
    '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *',
    '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
  };

  /* ---------- parsing ---------- */

  function parseField(src, min, max, names) {
    var values = new Set();
    var parts = src.split(',');
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p].trim();
      if (!part) return null;
      var step = 1;
      var slashIdx = part.indexOf('/');
      var rangePart = part;
      if (slashIdx !== -1) {
        rangePart = part.slice(0, slashIdx);
        step = parseInt(part.slice(slashIdx + 1), 10);
        if (isNaN(step) || step < 1) return null;
      }
      var lo, hi;
      if (rangePart === '*' || rangePart === '') {
        if (rangePart === '' && slashIdx === -1) return null;
        lo = min; hi = max;
      } else if (rangePart.indexOf('-') !== -1) {
        var bits = rangePart.split('-');
        if (bits.length !== 2) return null;
        lo = atom(bits[0], names);
        hi = atom(bits[1], names);
        if (lo === null || hi === null || lo > hi) return null;
      } else {
        lo = atom(rangePart, names);
        if (lo === null) return null;
        hi = slashIdx !== -1 ? max : lo;
      }
      if (lo < min || hi > max) return null;
      for (var v = lo; v <= hi; v += step) values.add(v);
    }
    return values;
  }

  function atom(s, names) {
    var low = s.trim().toLowerCase();
    if (names && low in names) return names[low];
    if (!/^\d+$/.test(low)) return null;
    return parseInt(low, 10);
  }

  function parse(expr) {
    var raw = expr.trim().toLowerCase();
    if (raw === '@reboot') return { reboot: true };
    if (raw in MACROS) raw = MACROS[raw];
    var fields = raw.split(/\s+/);
    if (fields.length !== 5) return null;
    var minute = parseField(fields[0], 0, 59);
    var hour = parseField(fields[1], 0, 23);
    var dom = parseField(fields[2], 1, 31);
    var month = parseField(fields[3], 1, 12, MONTH_NAMES);
    var dowRaw = parseField(fields[4], 0, 7, DOW_NAMES);
    if (!minute || !hour || !dom || !month || !dowRaw) return null;
    var dow = new Set();
    dowRaw.forEach(function (d) { dow.add(d === 7 ? 0 : d); });
    return {
      minute: minute, hour: hour, dom: dom, month: month, dow: dow,
      domStar: fields[2] === '*', dowStar: fields[4] === '*',
      fields: fields
    };
  }

  /* ---------- next runs ---------- */

  function matches(c, date) {
    if (!c.month.has(date.getMonth() + 1)) return false;
    var domOk = c.dom.has(date.getDate());
    var dowOk = c.dow.has(date.getDay());
    // POSIX: if both dom and dow are restricted, either matching is enough
    var dayOk;
    if (!c.domStar && !c.dowStar) dayOk = domOk || dowOk;
    else dayOk = domOk && dowOk;
    return dayOk && c.hour.has(date.getHours()) && c.minute.has(date.getMinutes());
  }

  function nextRuns(c, count) {
    var runs = [];
    var cursor = new Date();
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);
    var limit = new Date(cursor.getTime());
    limit.setFullYear(limit.getFullYear() + 4);
    var guard = 0;
    while (runs.length < count && cursor < limit && guard < 200000) {
      guard++;
      if (matches(c, cursor)) {
        runs.push(new Date(cursor.getTime()));
        cursor.setMinutes(cursor.getMinutes() + 1);
        continue;
      }
      // skip ahead aggressively
      if (!c.month.has(cursor.getMonth() + 1) || !dayMatches(c, cursor)) {
        cursor.setDate(cursor.getDate() + 1);
        cursor.setHours(0, 0, 0, 0);
      } else if (!c.hour.has(cursor.getHours())) {
        cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      } else {
        cursor.setMinutes(cursor.getMinutes() + 1);
      }
    }
    return runs;
  }

  function dayMatches(c, date) {
    var domOk = c.dom.has(date.getDate());
    var dowOk = c.dow.has(date.getDay());
    if (!c.domStar && !c.dowStar) return domOk || dowOk;
    return domOk && dowOk;
  }

  /* ---------- human description ---------- */

  function listStr(values, names, conj) {
    var arr = Array.from(values).sort(function (a, b) { return a - b; });
    var strs = arr.map(function (v) { return names ? names[v] : String(v); });
    if (strs.length === 1) return strs[0];
    if (strs.length === 2) return strs[0] + ' ' + conj + ' ' + strs[1];
    return strs.slice(0, -1).join(', ') + ' ' + conj + ' ' + strs[strs.length - 1];
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function describe(c) {
    if (c.reboot) return t.descReboot;
    var everyMinute = c.minute.size === 60;
    var everyHour = c.hour.size === 24;
    var everyDom = c.dom.size === 31;
    var everyMonth = c.month.size === 12;
    var everyDow = c.dow.size === 7;

    if (everyMinute && everyHour && everyDom && everyMonth && everyDow) return t.descEveryMinute;

    var parts = [];

    // time part
    var minStep = stepOf(c.minute, 59);
    var hourStep = stepOf(c.hour, 23);
    if (c.minute.size === 1 && c.hour.size === 1) {
      var h = c.hour.values().next().value;
      var m = c.minute.values().next().value;
      parts.push(t.atTime.replace('{t}', pad(h) + ':' + pad(m)));
    } else if (c.minute.size === 1 && c.hour.size > 1 && c.hour.size <= 6) {
      var mm = c.minute.values().next().value;
      var times = Array.from(c.hour).sort(function (a, b) { return a - b; })
        .map(function (hh) { return pad(hh) + ':' + pad(mm); });
      var timeList = times.length === 2
        ? times[0] + ' ' + t.conj + ' ' + times[1]
        : times.slice(0, -1).join(', ') + ' ' + t.conj + ' ' + times[times.length - 1];
      parts.push(t.atTime.replace('{t}', timeList));
    } else if (everyMinute && c.hour.size === 1) {
      parts.push(t.everyMinuteOfHour.replace('{h}', String(c.hour.values().next().value)));
    } else if (everyMinute && !everyHour) {
      parts.push(t.everyMinuteDuringHours.replace('{v}', listStr(c.hour, null, t.conj)));
    } else if (c.minute.size === 1 && hourStep) {
      parts.push(t.atMinuteEveryNHours
        .replace('{m}', String(c.minute.values().next().value))
        .replace('{n}', String(hourStep)));
    } else if (c.minute.size === 1 && everyHour) {
      parts.push(t.atMinutePastEveryHour.replace('{m}', String(c.minute.values().next().value)));
    } else if (everyMinute && everyHour) {
      parts.push(t.everyMinute);
    } else if (minStep && everyHour) {
      parts.push(t.everyNMinutes.replace('{n}', String(minStep)));
    } else if (!everyMinute && everyHour) {
      parts.push(t.atMinutesListPastEveryHour.replace('{v}', listStr(c.minute, null, t.conj)));
    } else {
      var timeBits = [];
      timeBits.push(everyMinute ? t.everyMinute : t.minutesAre.replace('{v}', listStr(c.minute, null, t.conj)));
      timeBits.push(everyHour ? t.everyHourTxt : t.hoursAre.replace('{v}', listStr(c.hour, null, t.conj)));
      parts.push(timeBits.join(', '));
    }

    // month part
    if (!everyMonth) {
      parts.push(t.inMonths.replace('{v}', listStr(c.month, t.monthNames, t.conj)));
    }

    // day part
    if (!everyDom && c.dowStar) {
      parts.push(t.onDom.replace('{v}', listStr(c.dom, null, t.conj)));
    } else if (everyDom && !everyDow) {
      parts.push(t.onDow.replace('{v}', listStr(c.dow, t.dowNames, t.conj)));
    } else if (!everyDom && !everyDow && !c.domStar && !c.dowStar) {
      parts.push(t.onDomOrDow
        .replace('{d}', listStr(c.dom, null, t.conj))
        .replace('{w}', listStr(c.dow, t.dowNames, t.conj)));
    } else if (everyDom && everyDow) {
      parts.push(t.everyDay);
    }
    return parts.join(' — ');
  }

  function stepOf(values, max) {
    // only a true */n covering the whole field: starts at 0, even spacing, reaches the end
    if (values.size < 2) return null;
    var arr = Array.from(values).sort(function (a, b) { return a - b; });
    var step = arr[1] - arr[0];
    if (step < 2) return null;
    for (var i = 1; i < arr.length; i++) {
      if (arr[i] - arr[i - 1] !== step) return null;
    }
    if (arr[0] !== 0) return null;
    if (arr[arr.length - 1] + step <= max) return null;
    return step;
  }

  /* ---------- UI wiring ---------- */

  function syncFromExpr() {
    var raw = exprInput.value.trim().toLowerCase();
    if (raw in MACROS) raw = MACROS[raw];
    var fields = raw.split(/\s+/);
    if (fields.length === 5) {
      fieldInputs.minute.value = fields[0];
      fieldInputs.hour.value = fields[1];
      fieldInputs.dom.value = fields[2];
      fieldInputs.month.value = fields[3];
      fieldInputs.dow.value = fields[4];
    }
  }

  function syncToExpr() {
    exprInput.value = [fieldInputs.minute.value, fieldInputs.hour.value, fieldInputs.dom.value, fieldInputs.month.value, fieldInputs.dow.value]
      .map(function (s) { return s.trim() || '*'; })
      .join(' ');
  }

  function fmtDate(d) {
    return d.toLocaleString(t.locale, {
      weekday: 'short', year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function render() {
    var expr = exprInput.value.trim();
    if (!expr) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
      descEl.textContent = '—';
      nextEl.innerHTML = '';
      writeHash(expr);
      return;
    }
    var c = parse(expr);
    if (!c) {
      errEl.textContent = t.errInvalid;
      errEl.classList.remove('hidden');
      descEl.textContent = '—';
      nextEl.innerHTML = '';
      writeHash(expr);
      return;
    }
    errEl.textContent = '';
    errEl.classList.add('hidden');
    descEl.textContent = describe(c);
    if (c.reboot) {
      nextEl.innerHTML = '<li class="text-slate-500">' + t.noRunsReboot + '</li>';
    } else {
      var runs = nextRuns(c, 5);
      if (!runs.length) {
        nextEl.innerHTML = '<li class="text-slate-500">' + t.noRuns + '</li>';
      } else {
        nextEl.innerHTML = runs.map(function (d) {
          return '<li class="flex items-center gap-2"><span class="inline-block h-1.5 w-1.5 rounded-full bg-brand-500"></span>' + fmtDate(d) + '</li>';
        }).join('');
      }
    }
    writeHash(expr);
  }

  function writeHash(expr) {
    var hash = expr && expr !== exprInput.defaultValue ? '#expr=' + encodeURIComponent(expr) : '';
    var target = hash || location.pathname + location.search;
    if (location.hash !== hash) history.replaceState(null, '', target);
  }

  function readHash() {
    var m = location.hash.match(/#expr=([^&]+)/);
    if (!m) return;
    try {
      var expr = decodeURIComponent(m[1]);
      if (parse(expr)) {
        exprInput.value = expr;
        syncFromExpr();
      }
    } catch (e) { /* invalid hash ignored */ }
  }

  function flash(msg) {
    feedback.textContent = msg;
    clearTimeout(feedback._timer);
    feedback._timer = setTimeout(function () { feedback.textContent = ''; }, 2500);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(t.copied); });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      flash(t.copied);
    }
  }

  exprInput.addEventListener('input', function () { syncFromExpr(); render(); });
  Object.keys(fieldInputs).forEach(function (f) {
    fieldInputs[f].addEventListener('input', function () { syncToExpr(); render(); });
  });

  root.querySelectorAll('[data-preset]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      exprInput.value = btn.getAttribute('data-preset');
      syncFromExpr();
      render();
    });
  });

  copyExprBtn.addEventListener('click', function () { copyText(exprInput.value.trim()); });
  copyLinkBtn.addEventListener('click', function () { copyText(location.href); });

  readHash();
  render();
})();
