/* Error Budget / SLO calculator — 100% client-side, no network calls.
   State is serialized into the URL hash so any configuration is shareable. */
(function () {
  'use strict';

  var root = document.getElementById('ebc-root');
  if (!root) return;

  var i18nEl = document.getElementById('ebc-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var el = {
    slo: document.getElementById('ebc-slo'),
    window: document.getElementById('ebc-window'),
    requests: document.getElementById('ebc-requests'),
    errRate: document.getElementById('ebc-errrate'),
    outDowntime: document.getElementById('ebc-out-downtime'),
    outPerDay: document.getElementById('ebc-out-perday'),
    outRequests: document.getElementById('ebc-out-requests'),
    burnSection: document.getElementById('ebc-burn-section'),
    outConsumed: document.getElementById('ebc-out-consumed'),
    outBurnrate: document.getElementById('ebc-out-burnrate'),
    outExhaustion: document.getElementById('ebc-out-exhaustion'),
    copyLink: document.getElementById('ebc-copy-link'),
    copyMd: document.getElementById('ebc-copy-md'),
    downloadMd: document.getElementById('ebc-download-md'),
    feedback: document.getElementById('ebc-feedback'),
  };

  function num(input) {
    var v = parseFloat(input.value);
    return isNaN(v) ? null : v;
  }

  function fmtDuration(minutes) {
    if (minutes < 1) return (minutes * 60).toFixed(0) + ' ' + t.seconds;
    if (minutes < 120) return minutes.toFixed(1) + ' ' + t.minutes;
    if (minutes < 2880) return (minutes / 60).toFixed(2) + ' ' + t.hours;
    return (minutes / 1440).toFixed(2) + ' ' + t.days;
  }

  function fmtInt(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function state() {
    return {
      slo: el.slo.value,
      window: el.window.value,
      req: el.requests.value,
      err: el.errRate.value,
    };
  }

  function writeHash() {
    var s = state();
    var parts = [];
    if (s.slo) parts.push('slo=' + encodeURIComponent(s.slo));
    if (s.window) parts.push('window=' + encodeURIComponent(s.window));
    if (s.req) parts.push('req=' + encodeURIComponent(s.req));
    if (s.err) parts.push('err=' + encodeURIComponent(s.err));
    var hash = '#cfg=' + parts.join('&');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function readHash() {
    var m = location.hash.match(/#cfg=(.*)/);
    if (!m) return;
    m[1].split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var k = kv[0], v = decodeURIComponent(kv[1] || '');
      if (k === 'slo') el.slo.value = v;
      if (k === 'window') el.window.value = v;
      if (k === 'req') el.requests.value = v;
      if (k === 'err') el.errRate.value = v;
    });
  }

  function compute() {
    var slo = num(el.slo);
    var win = num(el.window);
    if (!slo || !win || slo <= 0 || slo >= 100 || win <= 0) {
      el.outDowntime.textContent = '—';
      el.outPerDay.textContent = '—';
      el.outRequests.textContent = '—';
      el.burnSection.hidden = true;
      return null;
    }

    var errFraction = (100 - slo) / 100;
    var windowMinutes = win * 1440;
    var budgetMinutes = windowMinutes * errFraction;

    el.outDowntime.textContent = fmtDuration(budgetMinutes) + ' / ' + win + ' ' + t.days;
    el.outPerDay.textContent = fmtDuration(budgetMinutes / win) + ' / ' + t.day;

    var req = num(el.requests);
    if (req && req > 0) {
      el.outRequests.textContent = fmtInt(req * errFraction) + ' ' + t.failedRequests;
    } else {
      el.outRequests.textContent = '—';
    }

    var result = {
      slo: slo, windowDays: win, budgetMinutes: budgetMinutes,
      requests: req, errRate: null, burnRate: null, consumedPct: null, exhaustionDays: null,
    };

    var err = num(el.errRate);
    if (err !== null && err >= 0) {
      // Burn rate = observed error rate / budgeted error rate
      var budgetedRate = 100 - slo;
      if (budgetedRate > 0) {
        var burnRate = err / budgetedRate;
        // consumed fraction of the window-scaled budget so far is unknown,
        // but projected exhaustion at constant burn rate: window / burnRate days
        var exhaustionDays = burnRate > 0 ? win / burnRate : Infinity;
        result.errRate = err;
        result.burnRate = burnRate;
        result.exhaustionDays = exhaustionDays;

        el.burnSection.hidden = false;
        el.outBurnrate.textContent = burnRate.toFixed(2) + '×';
        if (burnRate === 0) {
          el.outConsumed.textContent = t.noErrors;
          el.outExhaustion.textContent = t.never;
        } else {
          el.outConsumed.textContent = burnRate >= 1
            ? t.budgetExhaustedIn.replace('{d}', exhaustionDays.toFixed(1))
            : t.budgetLasts.replace('{d}', exhaustionDays.toFixed(1));
          el.outExhaustion.textContent = exhaustionDays.toFixed(1) + ' ' + t.days;
        }
      }
    } else {
      el.burnSection.hidden = true;
    }

    writeHash();
    return result;
  }

  function budgetText(minutes) {
    var pretty = fmtDuration(minutes);
    if (minutes >= 120) return pretty + ' (' + minutes.toFixed(1) + ' ' + t.minutes + ')';
    return pretty;
  }

  function summaryMarkdown(r) {
    if (!r) return '';
    var lines = [
      '# ' + t.mdTitle,
      '',
      '- ' + t.mdSlo + ': ' + r.slo + '%',
      '- ' + t.mdWindow + ': ' + r.windowDays + ' ' + t.days,
      '- ' + t.mdBudget + ': ' + budgetText(r.budgetMinutes),
      '- ' + t.mdPerDay + ': ' + fmtDuration(r.budgetMinutes / r.windowDays),
    ];
    if (r.requests) lines.push('- ' + t.mdFailedReq + ': ' + fmtInt(r.requests * (100 - r.slo) / 100));
    if (r.errRate !== null) {
      lines.push('- ' + t.mdObservedErr + ': ' + r.errRate + '%');
      lines.push('- ' + t.mdBurnRate + ': ' + r.burnRate.toFixed(2) + '×');
      if (r.burnRate > 0) lines.push('- ' + t.mdExhaustion + ': ' + r.exhaustionDays.toFixed(1) + ' ' + t.days);
    }
    lines.push('', t.mdGeneratedBy + ': ' + location.href.split('#')[0]);
    return lines.join('\n');
  }

  var lastResult = null;
  function recompute() { lastResult = compute(); }

  function flash(msg) {
    el.feedback.textContent = msg;
    clearTimeout(el.feedback._timer);
    el.feedback._timer = setTimeout(function () { el.feedback.textContent = ''; }, 2500);
  }

  function copyText(text, doneMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(doneMsg); });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      flash(doneMsg);
    }
  }

  el.copyLink.addEventListener('click', function () {
    copyText(location.href, t.copied);
  });

  el.copyMd.addEventListener('click', function () {
    var md = summaryMarkdown(lastResult);
    if (md) copyText(md, t.copied);
  });

  el.downloadMd.addEventListener('click', function () {
    var md = summaryMarkdown(lastResult);
    if (!md) return;
    var blob = new Blob([md], { type: 'text/markdown' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'error-budget.md';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  });

  [el.slo, el.window, el.requests, el.errRate].forEach(function (input) {
    input.addEventListener('input', recompute);
  });

  readHash();
  recompute();
})();
