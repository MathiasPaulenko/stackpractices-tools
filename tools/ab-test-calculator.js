/* A/B test significance, sample size and duration calculator — 100% client-side.
   State is serialized into the URL hash so any configuration is shareable. */
(function () {
  'use strict';

  var root = document.getElementById('abc-root');
  if (!root) return;

  var i18nEl = document.getElementById('abc-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var el = {
    tabSignificance: document.getElementById('abc-tab-significance'),
    tabSample: document.getElementById('abc-tab-sample'),
    tabDuration: document.getElementById('abc-tab-duration'),
    panelSignificance: document.getElementById('abc-panel-significance'),
    panelSample: document.getElementById('abc-panel-sample'),
    panelDuration: document.getElementById('abc-panel-duration'),

    sigControlVisitors: document.getElementById('abc-sig-control-visitors'),
    sigControlConversions: document.getElementById('abc-sig-control-conversions'),
    sigVariantVisitors: document.getElementById('abc-sig-variant-visitors'),
    sigVariantConversions: document.getElementById('abc-sig-variant-conversions'),
    sigConfidence: document.getElementById('abc-sig-confidence'),
    sigTails: document.getElementById('abc-sig-tails'),
    sigVerdictBox: document.getElementById('abc-sig-verdict-box'),
    sigVerdict: document.getElementById('abc-sig-verdict'),
    sigControlRate: document.getElementById('abc-sig-control-rate'),
    sigVariantRate: document.getElementById('abc-sig-variant-rate'),
    sigAbsUplift: document.getElementById('abc-sig-abs-uplift'),
    sigRelUplift: document.getElementById('abc-sig-rel-uplift'),
    sigZ: document.getElementById('abc-sig-z'),
    sigP: document.getElementById('abc-sig-p'),
    sigCi: document.getElementById('abc-sig-ci'),
    sigNote: document.getElementById('abc-sig-note'),

    ssBaseline: document.getElementById('abc-ss-baseline'),
    ssMde: document.getElementById('abc-ss-mde'),
    ssPower: document.getElementById('abc-ss-power'),
    ssSignificance: document.getElementById('abc-ss-significance'),
    ssPerVariant: document.getElementById('abc-ss-per-variant'),
    ssTotal: document.getElementById('abc-ss-total'),
    ssTargetRate: document.getElementById('abc-ss-target-rate'),
    ssNote: document.getElementById('abc-ss-note'),
    ssUseDuration: document.getElementById('abc-ss-use-duration'),

    durSample: document.getElementById('abc-dur-sample'),
    durTraffic: document.getElementById('abc-dur-traffic'),
    durAllocation: document.getElementById('abc-dur-allocation'),
    durRecommended: document.getElementById('abc-dur-recommended'),
    durRaw: document.getElementById('abc-dur-raw'),
    durTotal: document.getElementById('abc-dur-total'),
    durDaily: document.getElementById('abc-dur-daily'),
    durNote: document.getElementById('abc-dur-note'),

    copyLink: document.getElementById('abc-copy-link'),
    copyMd: document.getElementById('abc-copy-md'),
    downloadMd: document.getElementById('abc-download-md'),
    feedback: document.getElementById('abc-feedback'),
  };

  var modes = ['significance', 'sample', 'duration'];
  var activeMode = 'significance';
  var lastResults = { significance: null, sample: null, duration: null };

  function num(input) {
    var v = parseFloat(input.value);
    return isNaN(v) || !isFinite(v) ? null : v;
  }

  function isWhole(v) {
    return v !== null && v % 1 === 0;
  }

  function isSafeWhole(v) {
    return isWhole(v) && v <= 9007199254740991;
  }

  function fmtInt(n) {
    return Math.round(n).toLocaleString(t.locale || 'en-US');
  }

  function fmtCount(n) {
    if (n % 1 === 0) return fmtInt(n);
    return n.toLocaleString(t.locale || 'en-US', { maximumFractionDigits: 2 });
  }

  function fmtRate(p) {
    return (p * 100).toFixed(2) + '%';
  }

  function fmtSignedPercent(p) {
    var v = p * 100;
    return (v > 0 ? '+' : '') + v.toFixed(1) + '%';
  }

  function fmtPp(p) {
    var v = p * 100;
    return (v >= 0 ? '+' : '') + v.toFixed(2) + ' pp';
  }

  function fmtPValue(p) {
    if (p < 0.0001) return '<0.0001';
    return p.toFixed(4);
  }

  function clamp01(p) {
    return Math.max(0, Math.min(1, p));
  }

  // Abramowitz & Stegun erf approximation: fast, and accurate to ~1e-7,
  // which is well below the precision that matters in experiment analysis.
  function erf(x) {
    var sign = x < 0 ? -1 : 1;
    var ax = Math.abs(x);
    var tt = 1 / (1 + 0.5 * ax);
    var tau = tt * Math.exp(-ax * ax - 1.26551223 + tt * (1.00002368 + tt * (0.37409196 +
      tt * (0.09678418 + tt * (-0.18628806 + tt * (0.27886807 + tt * (-1.13520398 +
      tt * (1.48851587 + tt * (-0.82215223 + tt * 0.17087277)))))))));
    return sign * (1 - tau);
  }

  function normalCdf(x) {
    return 0.5 * (1 + erf(x / Math.sqrt(2)));
  }

  // Acklam's inverse normal CDF approximation. Used for confidence/power
  // critical values, where its error is negligible at experiment-planning precision.
  function inverseNormalCdf(p) {
    if (p <= 0) return -Infinity;
    if (p >= 1) return Infinity;

    var a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02,
      1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    var b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02,
      6.680131188771972e+01, -1.328068155288572e+01];
    var c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00,
      -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    var d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00,
      3.754408661907416e+00];
    var plow = 0.02425;
    var phigh = 1 - plow;
    var q;
    var r;
    var x;

    if (p < plow) {
      q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= phigh) {
      q = p - 0.5;
      r = q * q;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else {
      q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }

    // One Halley refinement step removes most of the approximation error.
    var err = normalCdf(x) - p;
    var pdf = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
    return x - err / (pdf + x * err / 2);
  }

  function setText(node, value) {
    node.textContent = value;
  }

  function resetSignificanceOutputs() {
    setText(el.sigVerdict, t.enterValid);
    el.sigVerdictBox.className = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
    el.sigVerdict.className = 'text-xl font-bold text-slate-700';
    setText(el.sigControlRate, '—');
    setText(el.sigVariantRate, '—');
    setText(el.sigAbsUplift, '—');
    setText(el.sigRelUplift, '—');
    setText(el.sigZ, '—');
    setText(el.sigP, '—');
    setText(el.sigCi, '—');
    setText(el.sigNote, '');
  }

  function computeSignificance() {
    var cv = num(el.sigControlVisitors);
    var cc = num(el.sigControlConversions);
    var vv = num(el.sigVariantVisitors);
    var vc = num(el.sigVariantConversions);
    var confidence = parseFloat(el.sigConfidence.value);
    var oneTailed = el.sigTails.value === 'one';

    if (!cv || !vv || cv <= 0 || vv <= 0 || cc === null || vc === null ||
        !isSafeWhole(cv) || !isSafeWhole(vv) || !isSafeWhole(cc) || !isSafeWhole(vc) ||
        cc < 0 || vc < 0 || cc > cv || vc > vv) {
      resetSignificanceOutputs();
      return null;
    }

    var p1 = cc / cv;
    var p2 = vc / vv;
    var diff = p2 - p1;
    var pooled = (cc + vc) / (cv + vv);
    var sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / cv + 1 / vv));
    var seUnpooled = Math.sqrt(p1 * (1 - p1) / cv + p2 * (1 - p2) / vv);
    var alpha = 1 - confidence / 100;
    var z = sePooled > 0 ? diff / sePooled : 0;
    var p = oneTailed ? 1 - normalCdf(z) : 2 * (1 - normalCdf(Math.abs(z)));
    p = clamp01(p);

    var zCrit = inverseNormalCdf(1 - alpha / 2);
    var ciLow = diff - zCrit * seUnpooled;
    var ciHigh = diff + zCrit * seUnpooled;
    var significant = p < alpha;

    if (significant && diff > 0) {
      setText(el.sigVerdict, t.sigBetter.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-emerald-200 bg-emerald-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-emerald-700';
    } else if (significant && diff < 0) {
      setText(el.sigVerdict, t.sigWorse.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-red-200 bg-red-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-red-700';
    } else {
      setText(el.sigVerdict, t.notSig.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-slate-700';
    }

    setText(el.sigControlRate, fmtRate(p1));
    setText(el.sigVariantRate, fmtRate(p2));
    setText(el.sigAbsUplift, fmtPp(diff));
    setText(el.sigRelUplift, p1 === 0 ? (p2 === 0 ? '0.0%' : '∞') : fmtSignedPercent(diff / p1));
    setText(el.sigZ, z.toFixed(3));
    setText(el.sigP, fmtPValue(p));
    setText(el.sigCi, fmtPp(ciLow) + ' … ' + fmtPp(ciHigh));

    var sparse = cc < 5 || vc < 5 || (cv - cc) < 5 || (vv - vc) < 5;
    setText(el.sigNote, sparse ? t.smallSampleWarning : '');

    return {
      controlVisitors: cv,
      controlConversions: cc,
      variantVisitors: vv,
      variantConversions: vc,
      confidence: confidence,
      oneTailed: oneTailed,
      p1: p1,
      p2: p2,
      diff: diff,
      relative: p1 === 0 ? (p2 === 0 ? 0 : null) : diff / p1,
      z: z,
      p: p,
      ciLow: ciLow,
      ciHigh: ciHigh,
      significant: significant,
    };
  }

  function resetSampleOutputs() {
    setText(el.ssPerVariant, '—');
    setText(el.ssTotal, '—');
    setText(el.ssTargetRate, '—');
    setText(el.ssNote, t.enterValid);
    el.ssUseDuration.disabled = true;
  }

  function computeSampleSize() {
    var baselinePct = num(el.ssBaseline);
    var mdePct = num(el.ssMde);
    var power = parseFloat(el.ssPower.value);
    var significance = parseFloat(el.ssSignificance.value);

    if (!baselinePct || baselinePct <= 0 || baselinePct >= 100 || !mdePct || mdePct <= 0) {
      resetSampleOutputs();
      return null;
    }

    var p1 = baselinePct / 100;
    var p2 = p1 * (1 + mdePct / 100);
    if (p2 >= 1) {
      resetSampleOutputs();
      return null;
    }

    var alpha = 1 - significance / 100;
    var zAlpha = inverseNormalCdf(1 - alpha / 2);
    var zBeta = inverseNormalCdf(power / 100);
    var variance = p1 * (1 - p1) + p2 * (1 - p2);

    // Standard two-proportion sample size approximation:
    // n = ((zα/2 + zβ)^2 × (p1(1-p1) + p2(1-p2))) / (p2-p1)^2
    var n = Math.ceil(Math.pow(zAlpha + zBeta, 2) * variance / Math.pow(p2 - p1, 2));
    if (!isFinite(n) || n > 9007199254740991) {
      resetSampleOutputs();
      return null;
    }

    setText(el.ssPerVariant, fmtInt(n));
    setText(el.ssTotal, fmtInt(n * 2));
    setText(el.ssTargetRate, fmtRate(p2));
    setText(el.ssNote, t.sampleSizeNote.replace('{power}', power).replace('{significance}', significance));
    el.ssUseDuration.disabled = false;

    return {
      baselinePct: baselinePct,
      mdePct: mdePct,
      power: power,
      significance: significance,
      p1: p1,
      p2: p2,
      perVariant: n,
      total: n * 2,
    };
  }

  function resetDurationOutputs() {
    setText(el.durRecommended, '—');
    setText(el.durRaw, '—');
    setText(el.durTotal, '—');
    setText(el.durDaily, '—');
    setText(el.durNote, t.enterValid);
  }

  function computeDuration() {
    var perVariant = num(el.durSample);
    var traffic = num(el.durTraffic);
    var allocation = num(el.durAllocation);

    if (!perVariant || perVariant <= 0 || !isSafeWhole(perVariant) ||
        !traffic || traffic <= 0 || !isSafeWhole(traffic) ||
        !allocation || allocation <= 0 || allocation > 100 || !isSafeWhole(allocation)) {
      resetDurationOutputs();
      return null;
    }

    var total = perVariant * 2;
    var experimentVisitorsPerDay = traffic * allocation / 100;
    var rawDays = total / experimentVisitorsPerDay;
    var roundedDays = Math.max(7, Math.ceil(rawDays / 7) * 7);
    var weeks = roundedDays / 7;

    if (!isFinite(total) || !isFinite(experimentVisitorsPerDay) || experimentVisitorsPerDay <= 0 ||
        !isFinite(rawDays) || !isFinite(roundedDays)) {
      resetDurationOutputs();
      return null;
    }

    setText(el.durRecommended, fmtInt(roundedDays) + ' ' + t.days + ' (' + fmtInt(weeks) + ' ' + (weeks === 1 ? t.week : t.weeks) + ')');
    setText(el.durRaw, rawDays.toFixed(1) + ' ' + t.days);
    setText(el.durTotal, fmtInt(total));
    setText(el.durDaily, fmtCount(experimentVisitorsPerDay));
    setText(el.durNote, t.durationNote);

    return {
      perVariant: perVariant,
      traffic: traffic,
      allocation: allocation,
      total: total,
      experimentVisitorsPerDay: experimentVisitorsPerDay,
      rawDays: rawDays,
      roundedDays: roundedDays,
      weeks: weeks,
    };
  }

  function fieldValues() {
    return {
      mode: activeMode,
      cv: el.sigControlVisitors.value,
      cc: el.sigControlConversions.value,
      vv: el.sigVariantVisitors.value,
      vc: el.sigVariantConversions.value,
      conf: el.sigConfidence.value,
      tails: el.sigTails.value,
      base: el.ssBaseline.value,
      mde: el.ssMde.value,
      power: el.ssPower.value,
      sig: el.ssSignificance.value,
      n: el.durSample.value,
      traffic: el.durTraffic.value,
      alloc: el.durAllocation.value,
    };
  }

  function writeHash() {
    var s = fieldValues();
    var keys = ['mode', 'cv', 'cc', 'vv', 'vc', 'conf', 'tails', 'base', 'mde', 'power', 'sig', 'n', 'traffic', 'alloc'];
    var parts = [];
    keys.forEach(function (key) {
      if (s[key] !== '') parts.push(key + '=' + encodeURIComponent(s[key]));
    });
    var hash = '#cfg=' + parts.join('&');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function decodeHashValue(value) {
    try { return decodeURIComponent(value); } catch (e) { return null; }
  }

  function sanitizeSelect(input, fallback) {
    var valid = false;
    for (var i = 0; i < input.options.length; i++) {
      if (input.options[i].value === input.value) valid = true;
    }
    if (!valid) input.value = fallback;
  }

  function sanitizeSelects() {
    sanitizeSelect(el.sigConfidence, '95');
    sanitizeSelect(el.sigTails, 'two');
    sanitizeSelect(el.ssPower, '80');
    sanitizeSelect(el.ssSignificance, '95');
  }

  function readHash() {
    var m = location.hash.match(/#cfg=(.*)/);
    if (!m) return;
    var fields = {
      cv: el.sigControlVisitors,
      cc: el.sigControlConversions,
      vv: el.sigVariantVisitors,
      vc: el.sigVariantConversions,
      conf: el.sigConfidence,
      tails: el.sigTails,
      base: el.ssBaseline,
      mde: el.ssMde,
      power: el.ssPower,
      sig: el.ssSignificance,
      n: el.durSample,
      traffic: el.durTraffic,
      alloc: el.durAllocation,
    };
    m[1].split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var k = kv[0];
      var v = decodeHashValue(kv[1] || '');
      if (v === null) return;
      if (fields[k]) fields[k].value = v;
      if (k === 'mode' && modes.indexOf(v) !== -1) activeMode = v;
    });
    sanitizeSelects();
  }

  function tabButtonClass(active) {
    return active
      ? 'rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white'
      : 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100';
  }

  function setMode(mode, skipHash) {
    activeMode = mode;
    var tabs = {
      significance: el.tabSignificance,
      sample: el.tabSample,
      duration: el.tabDuration,
    };
    var panels = {
      significance: el.panelSignificance,
      sample: el.panelSample,
      duration: el.panelDuration,
    };
    modes.forEach(function (name) {
      var active = name === mode;
      tabs[name].setAttribute('aria-selected', active ? 'true' : 'false');
      tabs[name].className = tabButtonClass(active);
      panels[name].hidden = !active;
    });
    if (!skipHash) writeHash();
  }

  function recompute() {
    lastResults.significance = computeSignificance();
    lastResults.sample = computeSampleSize();
    lastResults.duration = computeDuration();
    writeHash();
  }

  function formatTailLabel(oneTailed) {
    return oneTailed ? t.oneTailed : t.twoTailed;
  }

  function significanceMarkdown(r) {
    var verdict = r.significant
      ? (r.diff > 0 ? t.sigBetter : t.sigWorse).replace('{confidence}', r.confidence)
      : t.notSig.replace('{confidence}', r.confidence);
    var lines = [
      '# ' + t.mdSigTitle,
      '',
      '- ' + t.mdControl + ': ' + fmtInt(r.controlVisitors) + ' ' + t.visitors + ', ' + fmtInt(r.controlConversions) + ' ' + t.conversions + ' (' + fmtRate(r.p1) + ')',
      '- ' + t.mdVariant + ': ' + fmtInt(r.variantVisitors) + ' ' + t.visitors + ', ' + fmtInt(r.variantConversions) + ' ' + t.conversions + ' (' + fmtRate(r.p2) + ')',
      '- ' + t.mdConfidence + ': ' + r.confidence + '%',
      '- ' + t.mdTails + ': ' + formatTailLabel(r.oneTailed),
      '- ' + t.mdAbsUplift + ': ' + fmtPp(r.diff),
      '- ' + t.mdRelUplift + ': ' + (r.relative === null ? '∞' : fmtSignedPercent(r.relative)),
      '- z-score: ' + r.z.toFixed(3),
      '- p-value: ' + fmtPValue(r.p),
      '- ' + r.confidence + '% ' + t.mdCi + ': ' + fmtPp(r.ciLow) + ' … ' + fmtPp(r.ciHigh),
      '- ' + t.mdVerdict + ': ' + verdict,
    ];
    lines.push('', t.mdGeneratedBy + ': ' + location.href.split('#')[0]);
    return lines.join('\n');
  }

  function sampleMarkdown(r) {
    var lines = [
      '# ' + t.mdSampleTitle,
      '',
      '- ' + t.mdBaseline + ': ' + r.baselinePct + '%',
      '- ' + t.mdMde + ': ' + r.mdePct + '% ' + t.relative,
      '- ' + t.mdPower + ': ' + r.power + '%',
      '- ' + t.mdSignificance + ': ' + r.significance + '%',
      '- ' + t.mdTargetRate + ': ' + fmtRate(r.p2),
      '- ' + t.mdPerVariant + ': ' + fmtInt(r.perVariant),
      '- ' + t.mdTotal + ': ' + fmtInt(r.total),
    ];
    lines.push('', t.mdGeneratedBy + ': ' + location.href.split('#')[0]);
    return lines.join('\n');
  }

  function durationMarkdown(r) {
    var lines = [
      '# ' + t.mdDurationTitle,
      '',
      '- ' + t.mdPerVariant + ': ' + fmtInt(r.perVariant),
      '- ' + t.mdTraffic + ': ' + fmtInt(r.traffic) + ' / ' + t.day,
      '- ' + t.mdAllocation + ': ' + r.allocation + '%',
      '- ' + t.mdTotal + ': ' + fmtInt(r.total),
      '- ' + t.mdExperimentVisitors + ': ' + fmtCount(r.experimentVisitorsPerDay) + ' / ' + t.day,
      '- ' + t.mdRawDuration + ': ' + r.rawDays.toFixed(1) + ' ' + t.days,
      '- ' + t.mdRecommendedDuration + ': ' + fmtInt(r.roundedDays) + ' ' + t.days + ' (' + fmtInt(r.weeks) + ' ' + (r.weeks === 1 ? t.week : t.weeks) + ')',
    ];
    lines.push('', t.mdGeneratedBy + ': ' + location.href.split('#')[0]);
    return lines.join('\n');
  }

  function activeSummaryMarkdown() {
    var r = lastResults[activeMode];
    if (!r) return '';
    if (activeMode === 'significance') return significanceMarkdown(r);
    if (activeMode === 'sample') return sampleMarkdown(r);
    return durationMarkdown(r);
  }

  function flash(msg) {
    el.feedback.textContent = msg;
    clearTimeout(el.feedback._timer);
    el.feedback._timer = setTimeout(function () { el.feedback.textContent = ''; }, 2500);
  }

  function fallbackCopyText(text, doneMsg) {
    var ta = document.createElement('textarea');
    var copied = false;
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { copied = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    flash(copied ? doneMsg : t.copyFailed);
  }

  function copyText(text, doneMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { flash(doneMsg); },
        function () { fallbackCopyText(text, doneMsg); }
      );
    } else {
      fallbackCopyText(text, doneMsg);
    }
  }

  function downloadMarkdown() {
    var md = activeSummaryMarkdown();
    if (!md) {
      flash(t.enterValid);
      return;
    }
    var names = {
      significance: 'ab-test-significance.md',
      sample: 'ab-test-sample-size.md',
      duration: 'ab-test-duration.md',
    };
    var blob = new Blob([md], { type: 'text/markdown' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = names[activeMode];
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }

  function moveTab(delta, fromIndex) {
    var next = (fromIndex + delta + modes.length) % modes.length;
    var tabs = {
      significance: el.tabSignificance,
      sample: el.tabSample,
      duration: el.tabDuration,
    };
    setMode(modes[next]);
    tabs[modes[next]].focus();
  }

  [el.tabSignificance, el.tabSample, el.tabDuration].forEach(function (tab, index) {
    tab.addEventListener('click', function () { setMode(modes[index]); });
    tab.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveTab(1, index);
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveTab(-1, index);
      }
    });
  });

  el.ssUseDuration.addEventListener('click', function () {
    if (!lastResults.sample) return;
    el.durSample.value = String(lastResults.sample.perVariant);
    setMode('duration');
    recompute();
  });

  el.copyLink.addEventListener('click', function () {
    copyText(location.href, t.copied);
  });

  el.copyMd.addEventListener('click', function () {
    var md = activeSummaryMarkdown();
    if (md) {
      copyText(md, t.copied);
    } else {
      flash(t.enterValid);
    }
  });

  el.downloadMd.addEventListener('click', downloadMarkdown);

  [
    el.sigControlVisitors, el.sigControlConversions, el.sigVariantVisitors, el.sigVariantConversions,
    el.sigConfidence, el.sigTails, el.ssBaseline, el.ssMde, el.ssPower, el.ssSignificance,
    el.durSample, el.durTraffic, el.durAllocation,
  ].forEach(function (input) {
    input.addEventListener('input', recompute);
    input.addEventListener('change', recompute);
  });

  window.addEventListener('hashchange', function () {
    readHash();
    setMode(activeMode, true);
    recompute();
  });

  readHash();
  sanitizeSelects();
  setMode(activeMode, true);
  recompute();
})();
