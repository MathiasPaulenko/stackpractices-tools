/* A/B test significance, sample size, detectable effect and duration calculator — 100% client-side.
   State is serialized into the URL hash so any configuration is shareable. */
(function () {
  'use strict';

  var root = document.getElementById('abc-root');
  if (!root) return;

  var i18nEl = document.getElementById('abc-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var MAX_VARIANTS = 4;

  var el = {
    tabSignificance: document.getElementById('abc-tab-significance'),
    tabSample: document.getElementById('abc-tab-sample'),
    tabDetect: document.getElementById('abc-tab-detect'),
    tabDuration: document.getElementById('abc-tab-duration'),
    tabAudit: document.getElementById('abc-tab-audit'),
    panelSignificance: document.getElementById('abc-panel-significance'),
    panelSample: document.getElementById('abc-panel-sample'),
    panelDetect: document.getElementById('abc-panel-detect'),
    panelDuration: document.getElementById('abc-panel-duration'),
    panelAudit: document.getElementById('abc-panel-audit'),

    arms: document.getElementById('abc-arms'),
    addVariant: document.getElementById('abc-add-variant'),
    sigControlVisitors: document.getElementById('abc-sig-control-visitors'),
    sigControlConversions: document.getElementById('abc-sig-control-conversions'),
    sigVariantVisitors: document.getElementById('abc-sig-variant-visitors'),
    sigVariantConversions: document.getElementById('abc-sig-variant-conversions'),
    sigConfidence: document.getElementById('abc-sig-confidence'),
    sigTails: document.getElementById('abc-sig-tails'),
    sigTailsRow: document.getElementById('abc-sig-tails-row'),
    sigTestType: document.getElementById('abc-sig-test-type'),
    sigNiMarginRow: document.getElementById('abc-sig-ni-margin-row'),
    sigNiMargin: document.getElementById('abc-sig-ni-margin'),
    sigControlShare: document.getElementById('abc-sig-control-share'),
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
    sigSrmBox: document.getElementById('abc-sig-srm-box'),
    sigMultiSection: document.getElementById('abc-sig-multi-section'),
    sigMultiBody: document.getElementById('abc-sig-multi-body'),
    sigBayesSection: document.getElementById('abc-sig-bayes-section'),
    sigBayesBody: document.getElementById('abc-sig-bayes-body'),

    auditPlanned: document.getElementById('abc-audit-planned'),
    auditDays: document.getElementById('abc-audit-days'),
    auditLooks: document.getElementById('abc-audit-looks'),
    auditChanges: document.getElementById('abc-audit-changes'),
    auditEvents: document.getElementById('abc-audit-events'),
    auditMinEffect: document.getElementById('abc-audit-min-effect'),
    auditVerdictBox: document.getElementById('abc-audit-verdict-box'),
    auditVerdict: document.getElementById('abc-audit-verdict'),
    auditVerdictWhy: document.getElementById('abc-audit-verdict-why'),
    auditChecks: document.getElementById('abc-audit-checks'),

    ssBaseline: document.getElementById('abc-ss-baseline'),
    ssMde: document.getElementById('abc-ss-mde'),
    ssPower: document.getElementById('abc-ss-power'),
    ssSignificance: document.getElementById('abc-ss-significance'),
    ssPerVariant: document.getElementById('abc-ss-per-variant'),
    ssTotal: document.getElementById('abc-ss-total'),
    ssTargetRate: document.getElementById('abc-ss-target-rate'),
    ssNote: document.getElementById('abc-ss-note'),
    ssUseDuration: document.getElementById('abc-ss-use-duration'),

    detBaseline: document.getElementById('abc-det-baseline'),
    detPower: document.getElementById('abc-det-power'),
    detSignificance: document.getElementById('abc-det-significance'),
    detTraffic: document.getElementById('abc-det-traffic'),
    detAllocation: document.getElementById('abc-det-allocation'),
    detBody: document.getElementById('abc-det-body'),
    detNote: document.getElementById('abc-det-note'),

    durSample: document.getElementById('abc-dur-sample'),
    durTraffic: document.getElementById('abc-dur-traffic'),
    durAllocation: document.getElementById('abc-dur-allocation'),
    durElapsed: document.getElementById('abc-dur-elapsed'),
    durCollected: document.getElementById('abc-dur-collected'),
    durRecommended: document.getElementById('abc-dur-recommended'),
    durRaw: document.getElementById('abc-dur-raw'),
    durTotal: document.getElementById('abc-dur-total'),
    durDaily: document.getElementById('abc-dur-daily'),
    durProgressRow: document.getElementById('abc-dur-progress-row'),
    durProgress: document.getElementById('abc-dur-progress'),
    durRemainingRow: document.getElementById('abc-dur-remaining-row'),
    durRemaining: document.getElementById('abc-dur-remaining'),
    durDaysLeftRow: document.getElementById('abc-dur-daysleft-row'),
    durDaysLeft: document.getElementById('abc-dur-daysleft'),
    durNote: document.getElementById('abc-dur-note'),
    durPace: document.getElementById('abc-dur-pace'),

    copyLink: document.getElementById('abc-copy-link'),
    copyMd: document.getElementById('abc-copy-md'),
    downloadMd: document.getElementById('abc-download-md'),
    feedback: document.getElementById('abc-feedback'),
  };

  var modes = ['significance', 'sample', 'detect', 'duration', 'audit'];
  var activeMode = 'significance';
  var lastResults = { significance: null, sample: null, detect: null, duration: null, audit: null };
  var extraArms = [];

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

  function fmtPpMag(p) {
    return (p * 100).toFixed(2) + ' pp';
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

  // Lanczos approximation of the log gamma function, needed for the
  // incomplete gamma used in chi-square survival probabilities.
  function lnGamma(z) {
    var c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
      771.32342877765313, -176.61502916214059, 12.507343278686905,
      -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) {
      return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
    }
    z -= 1;
    var x = c[0];
    for (var i = 1; i < 9; i++) {
      x += c[i] / (z + i);
    }
    var g = z + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(g) - g + Math.log(x);
  }

  // Regularized upper incomplete gamma Q(a, x) using the Numerical Recipes
  // series/continued-fraction split. chi-square survival = Q(df/2, x/2).
  function gammaQ(a, x) {
    if (x < 0 || a <= 0) return NaN;
    if (x === 0) return 1;
    var gln = lnGamma(a);
    var i;
    if (x < a + 1) {
      var ap = a;
      var sum = 1 / a;
      var del = sum;
      for (i = 1; i <= 200; i++) {
        ap += 1;
        del *= x / ap;
        sum += del;
        if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
      }
      var p = sum * Math.exp(-x + a * Math.log(x) - gln);
      return clamp01(1 - p);
    }
    var b = x + 1 - a;
    var cc = 1 / 1e-300;
    var dd = 1 / b;
    var h = dd;
    for (i = 1; i <= 200; i++) {
      var an = -i * (i - a);
      b += 2;
      dd = an * dd + b;
      if (Math.abs(dd) < 1e-300) dd = 1e-300;
      cc = b + an / cc;
      if (Math.abs(cc) < 1e-300) cc = 1e-300;
      dd = 1 / dd;
      del = dd * cc;
      h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return clamp01(Math.exp(-x + a * Math.log(x) - gln) * h);
  }

  function chi2Sf(df, x) {
    if (x < 0) return 1;
    return gammaQ(df / 2, x / 2);
  }

  // Regularized incomplete beta I_x(a, b) using the Numerical Recipes continued
  // fraction. Validated against mpmath to ~1e-15; the posterior calculations
  // below depend on it.
  function betaCf(a, b, x) {
    var qab = a + b;
    var qap = a + 1;
    var qam = a - 1;
    var c = 1;
    var d = 1 - qab * x / qap;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= 200; m++) {
      var m2 = 2 * m;
      var aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < 1e-30) d = 1e-30;
      c = 1 + aa / c;
      if (Math.abs(c) < 1e-30) c = 1e-30;
      d = 1 / d;
      h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < 1e-30) d = 1e-30;
      c = 1 + aa / c;
      if (Math.abs(c) < 1e-30) c = 1e-30;
      d = 1 / d;
      var dl = d * c;
      h *= dl;
      if (Math.abs(dl - 1) < 3e-14) break;
    }
    return h;
  }

  function betaCdf(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    if (x < (a + 1) / (a + b + 2)) return clamp01(bt * betaCf(a, b, x) / a);
    return clamp01(1 - bt * betaCf(b, a, 1 - x) / b);
  }

  function betaPdf(x, a, b) {
    if (x < 0 || x > 1) return 0;
    var lnB = lnGamma(a) + lnGamma(b) - lnGamma(a + b);
    if (x === 0) return a === 1 ? Math.exp(-lnB) : 0;
    if (x === 1) return b === 1 ? Math.exp(-lnB) : 0;
    return Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - lnB);
  }

  // The beta-binomial posteriors concentrate on a narrow band as n grows, so the
  // integrals run over the posterior's effective support (mean +/- 8 sd) instead
  // of the whole unit interval: accuracy stays around 1e-7 at a fixed cost that
  // does not depend on the sample size. Validated against mpmath references.
  function posteriorGrid(a, b, points) {
    var n = a + b;
    var mean = a / n;
    var sd = Math.sqrt(a * b / (n * n * (n + 1)));
    return {
      lo: Math.max(0, mean - 8 * sd),
      hi: Math.min(1, mean + 8 * sd),
      n: points,
    };
  }

  function trapezoid(grid, fn) {
    var h = (grid.hi - grid.lo) / grid.n;
    var total = 0;
    for (var i = 0; i <= grid.n; i++) {
      var w = (i === 0 || i === grid.n) ? 0.5 : 1;
      total += w * fn(grid.lo + i * h);
    }
    return total * h;
  }

  var bayesCache = {};

  // Beta-binomial posteriors with a flat Beta(1,1) prior, integrated numerically.
  // Expected loss uses E[max(pA - x, 0)] = meanA(1 - F(x; aA+1, bA)) - x(1 - F(x; aA, bA)),
  // which reduces the double integral to a single pass. The credible interval of the
  // difference is found by bisection on P(pB - pA < d) = ∫ fB(x)(1 - FA(x - d)) dx.
  function bayesCompare(cv, cc, vv, vc) {
    var key = cv + ',' + cc + ',' + vv + ',' + vc;
    if (bayesCache[key]) return bayesCache[key];

    var aA = cc + 1;
    var bA = cv - cc + 1;
    var aB = vc + 1;
    var bB = vv - vc + 1;
    var meanA = aA / (aA + bA);
    var meanB = aB / (aB + bB);
    var gridB = posteriorGrid(aB, bB, 1024);
    var gridA = posteriorGrid(aA, bA, 1024);

    var probWin = trapezoid(gridB, function (x) {
      return betaPdf(x, aB, bB) * betaCdf(x, aA, bA);
    });
    var lossShip = trapezoid(gridB, function (x) {
      var g = meanA * (1 - betaCdf(x, aA + 1, bA)) - x * (1 - betaCdf(x, aA, bA));
      return betaPdf(x, aB, bB) * g;
    });
    var lossStay = trapezoid(gridA, function (x) {
      var g = meanB * (1 - betaCdf(x, aB + 1, bB)) - x * (1 - betaCdf(x, aB, bB));
      return betaPdf(x, aA, bA) * g;
    });

    // pdfB does not depend on the bisection point, so it is precomputed once for
    // the coarser interval grid and reused across every pass.
    var gridCi = posteriorGrid(aB, bB, 512);
    var hCi = (gridCi.hi - gridCi.lo) / gridCi.n;
    var pdfB = [];
    var weights = [];
    for (var i = 0; i <= gridCi.n; i++) {
      pdfB.push(betaPdf(gridCi.lo + i * hCi, aB, bB));
      weights.push((i === 0 || i === gridCi.n) ? 0.5 : 1);
    }
    function probDiffLess(d) {
      var total = 0;
      for (var j = 0; j <= gridCi.n; j++) {
        total += weights[j] * pdfB[j] * (1 - betaCdf(gridCi.lo + j * hCi - d, aA, bA));
      }
      return total * hCi;
    }
    function quantile(target) {
      var lo = -1;
      var hi = 1;
      for (var it = 0; it < 28; it++) {
        var mid = (lo + hi) / 2;
        if (probDiffLess(mid) < target) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      return (lo + hi) / 2;
    }

    var result = {
      probWin: clamp01(probWin),
      lossShip: Math.max(0, lossShip),
      lossStay: Math.max(0, lossStay),
      ciLow: quantile(0.025),
      ciHigh: quantile(0.975),
    };
    if (Object.keys(bayesCache).length > 200) bayesCache = {};
    bayesCache[key] = result;
    return result;
  }

  // mulberry32: tiny seeded PRNG. The fixed seed keeps the peeking simulation
  // reproducible across loads and machines.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var z = Math.imul(a ^ (a >>> 15), 1 | a);
      z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
  }

  var peekCache = {};

  // False-positive rate under repeated peeking: for an A/A test the z-statistic
  // at equally spaced information times is a Brownian motion in information
  // time, so the inflation depends only on the number of looks and the nominal
  // alpha. Matches the exact bivariate-normal result for two looks and the
  // published figures (5 looks ~14%, 10 looks ~19% at alpha 5%).
  function peekingFp(looks, alpha) {
    var key = looks + ',' + alpha;
    if (peekCache[key] !== undefined) return peekCache[key];
    var zc = inverseNormalCdf(1 - alpha / 2);
    var trials = 20000;
    var rng = mulberry32(42);
    var hits = 0;
    for (var trial = 0; trial < trials; trial++) {
      var w = 0;
      var tprev = 0;
      var mx = 0;
      for (var k = 1; k <= looks; k++) {
        var tk = k / looks;
        var u1 = rng();
        if (u1 < 1e-12) u1 = 1e-12;
        var g = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
        w += g * Math.sqrt(tk - tprev);
        tprev = tk;
        var z = w / Math.sqrt(tk);
        if (Math.abs(z) > mx) mx = Math.abs(z);
      }
      if (mx > zc) hits++;
    }
    var fp = hits / trials;
    peekCache[key] = fp;
    return fp;
  }

  function setText(node, value) {
    node.textContent = value;
  }

  function armLetter(index) {
    return 'BCDE'.charAt(index - 1);
  }

  function armInputs() {
    var pairs = [{ visitors: el.sigVariantVisitors, conversions: el.sigVariantConversions, key: 'v' }];
    extraArms.forEach(function (arm) {
      pairs.push({ visitors: arm.visitors, conversions: arm.conversions, key: arm.key });
    });
    return pairs;
  }

  function createArmRow(position) {
    var key = 'v' + (position + 2);
    var letter = 'CDE'.charAt(position);
    var wrap = document.createElement('div');
    wrap.className = 'rounded-lg border border-slate-200 bg-white p-4';
    var head = document.createElement('div');
    head.className = 'flex items-center justify-between gap-2';
    var title = document.createElement('p');
    title.className = 'text-sm font-semibold text-slate-800';
    title.textContent = t.variantLabel.replace('{letter}', letter);
    var remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-xs font-medium text-red-600 hover:text-red-700 hover:underline';
    remove.textContent = t.removeVariant;
    remove.setAttribute('aria-label', t.removeVariant + ' ' + letter);
    head.appendChild(title);
    head.appendChild(remove);
    var grid = document.createElement('div');
    grid.className = 'mt-3 grid gap-4 sm:grid-cols-2';
    grid.innerHTML =
      '<div><label class="block text-sm font-medium text-slate-700"></label>' +
      '<input type="number" min="1" step="1" class="abc-in mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" /></div>' +
      '<div><label class="block text-sm font-medium text-slate-700"></label>' +
      '<input type="number" min="0" step="1" class="abc-in mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" /></div>';
    var labels = grid.querySelectorAll('label');
    var inputs = grid.querySelectorAll('input');
    inputs[0].id = 'abc-sig-' + key + '-visitors';
    inputs[1].id = 'abc-sig-' + key + '-conversions';
    labels[0].textContent = t.variantVisitorsLabel;
    labels[0].setAttribute('for', inputs[0].id);
    labels[1].textContent = t.variantConversionsLabel;
    labels[1].setAttribute('for', inputs[1].id);
    wrap.appendChild(head);
    wrap.appendChild(grid);
    var arm = { key: key, row: wrap, visitors: inputs[0], conversions: inputs[1], title: title, removeBtn: remove, labels: labels };
    remove.addEventListener('click', function () {
      removeArm(arm.key);
    });
    return arm;
  }

  // Rows are keyed and lettered by position, so removing a middle variant
  // re-keys the ones after it: keys stay contiguous (v2, v3, v4) and never
  // collide with a row added later.
  function relayoutArms() {
    extraArms.forEach(function (arm, position) {
      var letter = 'CDE'.charAt(position);
      arm.key = 'v' + (position + 2);
      arm.visitors.id = 'abc-sig-' + arm.key + '-visitors';
      arm.conversions.id = 'abc-sig-' + arm.key + '-conversions';
      arm.title.textContent = t.variantLabel.replace('{letter}', letter);
      arm.removeBtn.setAttribute('aria-label', t.removeVariant + ' ' + letter);
      arm.labels[0].setAttribute('for', arm.visitors.id);
      arm.labels[1].setAttribute('for', arm.conversions.id);
    });
  }

  function syncAddButton() {
    el.addVariant.disabled = extraArms.length >= MAX_VARIANTS - 1;
  }

  function addArm(skipRecompute) {
    if (extraArms.length >= MAX_VARIANTS - 1) return;
    var arm = createArmRow(extraArms.length);
    extraArms.push(arm);
    el.arms.appendChild(arm.row);
    syncAddButton();
    if (!skipRecompute) recompute();
  }

  function removeArm(key) {
    for (var i = 0; i < extraArms.length; i++) {
      if (extraArms[i].key === key) {
        el.arms.removeChild(extraArms[i].row);
        extraArms.splice(i, 1);
        break;
      }
    }
    relayoutArms();
    syncAddButton();
    recompute();
  }

  function ensureArms(count) {
    while (extraArms.length < count - 1 && extraArms.length < MAX_VARIANTS - 1) {
      addArm(true);
    }
    while (extraArms.length > count - 1 && extraArms.length > 0) {
      removeArm(extraArms[extraArms.length - 1].key);
    }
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
    el.sigSrmBox.hidden = true;
    el.sigMultiSection.hidden = true;
    el.sigMultiBody.innerHTML = '';
    el.sigBayesSection.hidden = true;
    el.sigBayesBody.innerHTML = '';
  }

  function compareArms(cv, cc, vv, vc, alpha, oneTailed, niMargin) {
    var p1 = cc / cv;
    var p2 = vc / vv;
    var diff = p2 - p1;
    var pooled = (cc + vc) / (cv + vv);
    var sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / cv + 1 / vv));
    var seUnpooled = Math.sqrt(p1 * (1 - p1) / cv + p2 * (1 - p2) / vv);
    var z;
    var p;
    if (niMargin !== null) {
      // Non-inferiority: the null is "the variant is worse than control by more
      // than the margin", tested one-sided against the unpooled standard error.
      z = seUnpooled > 0 ? (diff + niMargin) / seUnpooled : 0;
      p = 1 - normalCdf(z);
    } else {
      z = sePooled > 0 ? diff / sePooled : 0;
      p = oneTailed ? 1 - normalCdf(z) : 2 * (1 - normalCdf(Math.abs(z)));
    }
    var zCrit = inverseNormalCdf(1 - alpha / 2);
    return {
      p1: p1,
      p2: p2,
      diff: diff,
      relative: p1 === 0 ? (p2 === 0 ? 0 : null) : diff / p1,
      z: z,
      p: clamp01(p),
      ciLow: diff - zCrit * seUnpooled,
      ciHigh: diff + zCrit * seUnpooled,
    };
  }

  // Holm step-down correction: controls the family-wise error rate when each
  // variant is compared against the same control, without assuming independence.
  function holmAdjust(pvals) {
    var m = pvals.length;
    var order = pvals.map(function (p, i) { return { p: p, i: i }; });
    order.sort(function (a, b) { return a.p - b.p; });
    var adjusted = new Array(m);
    var running = 0;
    for (var rank = 0; rank < m; rank++) {
      var raw = Math.min(1, (m - rank) * order[rank].p);
      running = Math.max(running, raw);
      adjusted[order[rank].i] = running;
    }
    return adjusted;
  }

  function computeSrm(counts, controlSharePct) {
    if (!controlSharePct || controlSharePct <= 0 || controlSharePct >= 100) return null;
    var k = counts.length;
    var total = 0;
    counts.forEach(function (c) { total += c; });
    if (total <= 0) return null;
    var controlShare = controlSharePct / 100;
    var restShare = (1 - controlShare) / (k - 1);
    var chi2 = 0;
    for (var i = 0; i < k; i++) {
      var share = i === 0 ? controlShare : restShare;
      var expected = total * share;
      if (expected <= 0) return null;
      chi2 += Math.pow(counts[i] - expected, 2) / expected;
    }
    var df = k - 1;
    return { chi2: chi2, df: df, p: clamp01(chi2Sf(df, chi2)) };
  }

  function computeSignificance() {
    var cv = num(el.sigControlVisitors);
    var cc = num(el.sigControlConversions);
    var confidence = parseFloat(el.sigConfidence.value);
    var oneTailed = el.sigTails.value === 'one';
    var controlShare = num(el.sigControlShare);
    var niMode = el.sigTestType.value === 'ni';
    var niMarginPp = num(el.sigNiMargin);
    var arms = armInputs();

    el.sigTailsRow.hidden = niMode;
    el.sigNiMarginRow.hidden = !niMode;

    var valid = cv && cc !== null && cv > 0 && cc >= 0 && cc <= cv && isSafeWhole(cv) && isSafeWhole(cc);
    if (niMode && (!niMarginPp || niMarginPp <= 0 || niMarginPp >= 100)) valid = false;
    var counts = [cv];
    var armData = [];
    arms.forEach(function (pair) {
      var vv = num(pair.visitors);
      var vc = num(pair.conversions);
      var ok = vv && vc !== null && vv > 0 && vc >= 0 && vc <= vv && isSafeWhole(vv) && isSafeWhole(vc);
      if (!ok) valid = false;
      counts.push(vv);
      armData.push({ visitors: vv, conversions: vc });
    });

    if (!valid) {
      resetSignificanceOutputs();
      return null;
    }

    var niMargin = niMode ? niMarginPp / 100 : null;
    var alpha = 1 - confidence / 100;
    var comparisons = armData.map(function (arm) {
      return compareArms(cv, cc, arm.visitors, arm.conversions, alpha, oneTailed, niMargin);
    });
    var pvals = comparisons.map(function (c) { return c.p; });
    var holm = holmAdjust(pvals);

    var first = comparisons[0];
    var significant = first.p < alpha;

    if (niMode && significant) {
      setText(el.sigVerdict, t.niPass.replace('{confidence}', confidence).replace('{margin}', niMarginPp));
      el.sigVerdictBox.className = 'rounded-lg border border-emerald-200 bg-emerald-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-emerald-700';
    } else if (niMode) {
      setText(el.sigVerdict, t.niFail.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-slate-700';
    } else if (significant && first.diff > 0) {
      setText(el.sigVerdict, t.sigBetter.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-emerald-200 bg-emerald-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-emerald-700';
    } else if (significant && first.diff < 0) {
      setText(el.sigVerdict, t.sigWorse.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-red-200 bg-red-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-red-700';
    } else {
      setText(el.sigVerdict, t.notSig.replace('{confidence}', confidence));
      el.sigVerdictBox.className = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
      el.sigVerdict.className = 'text-xl font-bold text-slate-700';
    }

    setText(el.sigControlRate, fmtRate(first.p1));
    setText(el.sigVariantRate, fmtRate(first.p2));
    setText(el.sigAbsUplift, fmtPp(first.diff));
    setText(el.sigRelUplift, first.p1 === 0 ? (first.p2 === 0 ? '0.0%' : '∞') : fmtSignedPercent(first.diff / first.p1));
    setText(el.sigZ, first.z.toFixed(3));
    setText(el.sigP, fmtPValue(first.p));
    setText(el.sigCi, fmtPp(first.ciLow) + ' … ' + fmtPp(first.ciHigh));

    var sparse = cc < 5 || (cv - cc) < 5;
    armData.forEach(function (arm) {
      if (arm.conversions < 5 || (arm.visitors - arm.conversions) < 5) sparse = true;
    });
    var noteText = sparse ? t.smallSampleWarning : '';
    if (niMode) noteText = (noteText ? noteText + ' ' : '') + t.niNote;
    setText(el.sigNote, noteText);

    var srm = computeSrm(counts, controlShare);
    if (srm) {
      el.sigSrmBox.hidden = false;
      var srmText;
      if (srm.p < 0.001) {
        srmText = t.srmFail.replace('{p}', fmtPValue(srm.p));
        el.sigSrmBox.className = 'mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800';
      } else if (srm.p < 0.01) {
        srmText = t.srmBorderline.replace('{p}', fmtPValue(srm.p));
        el.sigSrmBox.className = 'mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800';
      } else {
        srmText = t.srmOk.replace('{p}', fmtPValue(srm.p));
        el.sigSrmBox.className = 'mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800';
      }
      el.sigSrmBox.textContent = srmText;
    } else {
      el.sigSrmBox.hidden = true;
    }

    el.sigMultiBody.innerHTML = '';
    if (comparisons.length > 1) {
      el.sigMultiSection.hidden = false;
      comparisons.forEach(function (cmp, idx) {
        var tr = document.createElement('tr');
        var sig = holm[idx] < alpha;
        var cells = [
          armLetter(idx + 1),
          fmtRate(cmp.p2),
          fmtPp(cmp.diff),
          cmp.relative === null ? '∞' : fmtSignedPercent(cmp.relative),
          fmtPValue(cmp.p),
          fmtPValue(holm[idx]),
          sig ? t.yes : t.no,
        ];
        cells.forEach(function (value, cellIdx) {
          var td = document.createElement('td');
          td.className = cellIdx === 0
            ? 'px-3 py-2 text-sm font-semibold text-slate-900'
            : 'px-3 py-2 font-mono text-sm text-slate-700';
          if (cellIdx === 6) {
            td.className = sig
              ? 'px-3 py-2 text-sm font-semibold text-emerald-700'
              : 'px-3 py-2 text-sm text-slate-500';
          }
          td.textContent = value;
          tr.appendChild(td);
        });
        el.sigMultiBody.appendChild(tr);
      });
    } else {
      el.sigMultiSection.hidden = true;
    }

    var bayes = armData.map(function (arm) {
      return bayesCompare(cv, cc, arm.visitors, arm.conversions);
    });
    el.sigBayesSection.hidden = false;
    el.sigBayesBody.innerHTML = '';
    bayes.forEach(function (b, idx) {
      var tr = document.createElement('tr');
      var cells = [
        armLetter(idx + 1),
        (b.probWin * 100).toFixed(1) + '%',
        fmtPpMag(b.lossShip),
        fmtPpMag(b.lossStay),
        fmtPp(b.ciLow) + ' … ' + fmtPp(b.ciHigh),
      ];
      cells.forEach(function (value, cellIdx) {
        var td = document.createElement('td');
        td.className = cellIdx === 0
          ? 'px-3 py-2 text-sm font-semibold text-slate-900'
          : 'px-3 py-2 font-mono text-sm text-slate-700';
        td.textContent = value;
        tr.appendChild(td);
      });
      el.sigBayesBody.appendChild(tr);
    });

    return {
      controlVisitors: cv,
      controlConversions: cc,
      variantVisitors: armData[0].visitors,
      variantConversions: armData[0].conversions,
      confidence: confidence,
      oneTailed: oneTailed,
      niMode: niMode,
      niMarginPp: niMarginPp,
      controlShare: controlShare,
      p1: first.p1,
      p2: first.p2,
      diff: first.diff,
      relative: first.relative,
      z: first.z,
      p: first.p,
      ciLow: first.ciLow,
      ciHigh: first.ciHigh,
      significant: significant,
      arms: armData,
      comparisons: comparisons,
      holm: holm,
      alpha: alpha,
      srm: srm,
      bayes: bayes,
      sparse: sparse,
    };
  }

  function resetSampleOutputs() {
    setText(el.ssPerVariant, '—');
    setText(el.ssTotal, '—');
    setText(el.ssTargetRate, '—');
    setText(el.ssNote, t.enterValid);
    el.ssUseDuration.disabled = true;
  }

  // Standard two-proportion sample size approximation:
  // n = ((zα/2 + zβ)^2 × (p1(1-p1) + p2(1-p2))) / (p2-p1)^2
  function requiredSampleFloat(p1, relMdePct, power, significance) {
    var p2 = p1 * (1 + relMdePct / 100);
    if (p2 >= 1 || p2 <= p1) return Infinity;
    var alpha = 1 - significance / 100;
    var zAlpha = inverseNormalCdf(1 - alpha / 2);
    var zBeta = inverseNormalCdf(power / 100);
    var variance = p1 * (1 - p1) + p2 * (1 - p2);
    return Math.pow(zAlpha + zBeta, 2) * variance / Math.pow(p2 - p1, 2);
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

    var n = Math.ceil(requiredSampleFloat(p1, mdePct, power, significance));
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

  // Inverts the sample size formula by bisection: the required n decreases
  // monotonically as the MDE grows, so the smallest detectable MDE is the
  // point where required n equals the available n. The search is capped at a
  // +100% relative effect: if even a doubling of the conversion rate cannot be
  // detected, the honest planning answer is "not detectable", not a larger number.
  function invertMde(p1, availableN, power, significance) {
    if (availableN < 4) return null;
    var lo = 1e-6;
    var hi = Math.min(100, ((0.999 / p1) - 1) * 100);
    if (!isFinite(hi) || hi <= lo) return null;
    if (requiredSampleFloat(p1, hi, power, significance) > availableN) return null;
    for (var i = 0; i < 80; i++) {
      var mid = (lo + hi) / 2;
      if (requiredSampleFloat(p1, mid, power, significance) > availableN) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return hi;
  }

  function resetDetectOutputs() {
    el.detBody.innerHTML = '';
    setText(el.detNote, t.enterValid);
  }

  function computeDetect() {
    var baselinePct = num(el.detBaseline);
    var power = parseFloat(el.detPower.value);
    var significance = parseFloat(el.detSignificance.value);
    var traffic = num(el.detTraffic);
    var allocation = num(el.detAllocation);

    if (!baselinePct || baselinePct <= 0 || baselinePct >= 100 ||
        !traffic || traffic <= 0 || !isSafeWhole(traffic) ||
        !allocation || allocation <= 0 || allocation > 100 || !isSafeWhole(allocation)) {
      resetDetectOutputs();
      return null;
    }

    var p1 = baselinePct / 100;
    var experimentPerDay = traffic * allocation / 100;
    var rows = [];
    var anyDetectable = false;

    el.detBody.innerHTML = '';
    for (var weeks = 1; weeks <= 6; weeks++) {
      var perVariant = Math.floor(experimentPerDay * 7 * weeks / 2);
      var mde = invertMde(p1, perVariant, power, significance);
      rows.push({ weeks: weeks, perVariant: perVariant, mde: mde });

      var tr = document.createElement('tr');
      var cells;
      if (mde === null) {
        cells = [
          weeks + ' ' + (weeks === 1 ? t.week : t.weeks),
          fmtInt(perVariant),
          t.notDetectable,
          '—',
          '—',
        ];
      } else {
        anyDetectable = true;
        var p2 = p1 * (1 + mde / 100);
        cells = [
          weeks + ' ' + (weeks === 1 ? t.week : t.weeks),
          fmtInt(perVariant),
          '+' + mde.toFixed(1) + '%',
          fmtPp(p2 - p1),
          fmtRate(p2),
        ];
      }
      cells.forEach(function (value, cellIdx) {
        var td = document.createElement('td');
        td.className = cellIdx === 0
          ? 'px-3 py-2 text-sm font-semibold text-slate-900'
          : 'px-3 py-2 font-mono text-sm text-slate-700';
        td.textContent = value;
        tr.appendChild(td);
      });
      el.detBody.appendChild(tr);
    }

    setText(el.detNote, anyDetectable ? t.detectNote : t.detectNone);

    return {
      baselinePct: baselinePct,
      power: power,
      significance: significance,
      traffic: traffic,
      allocation: allocation,
      experimentPerDay: experimentPerDay,
      rows: rows,
      p1: p1,
    };
  }

  function resetDurationOutputs() {
    setText(el.durRecommended, '—');
    setText(el.durRaw, '—');
    setText(el.durTotal, '—');
    setText(el.durDaily, '—');
    setText(el.durNote, t.enterValid);
    setText(el.durPace, '');
    el.durProgressRow.hidden = true;
    el.durRemainingRow.hidden = true;
    el.durDaysLeftRow.hidden = true;
  }

  function computeDuration() {
    var perVariant = num(el.durSample);
    var traffic = num(el.durTraffic);
    var allocation = num(el.durAllocation);
    var elapsed = num(el.durElapsed);
    var collected = num(el.durCollected);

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

    var progress = null;
    var paceText = '';
    var runningValid = collected !== null && collected >= 0 && isSafeWhole(collected) &&
      (elapsed === null || (elapsed >= 0 && isSafeWhole(elapsed)));

    if (runningValid && collected > 0) {
      progress = Math.min(100, collected / total * 100);
      var remaining = Math.max(0, total - collected);
      var observedRate = elapsed && elapsed > 0 ? collected / elapsed : null;
      var rate = observedRate || experimentVisitorsPerDay;
      var daysLeft = rate > 0 ? remaining / rate : null;
      var daysLeftRounded = daysLeft !== null ? Math.max(0, Math.ceil(daysLeft / 7) * 7) : null;

      el.durProgressRow.hidden = false;
      el.durRemainingRow.hidden = false;
      el.durDaysLeftRow.hidden = daysLeft === null;
      setText(el.durProgress, progress.toFixed(1) + '%');
      setText(el.durRemaining, fmtInt(remaining));
      if (daysLeft !== null) {
        setText(el.durDaysLeft, daysLeft.toFixed(1) + ' ' + t.days +
          (daysLeftRounded !== daysLeft ? ' (~' + fmtInt(daysLeftRounded) + ' ' + t.days + ')' : ''));
      }

      if (observedRate !== null && remaining > 0) {
        var ratio = observedRate / experimentVisitorsPerDay;
        if (ratio > 1.1) {
          paceText = t.paceAhead.replace('{observed}', fmtCount(observedRate)).replace('{planned}', fmtCount(experimentVisitorsPerDay));
        } else if (ratio < 0.9) {
          paceText = t.paceBehind.replace('{observed}', fmtCount(observedRate)).replace('{planned}', fmtCount(experimentVisitorsPerDay));
        } else {
          paceText = t.paceOnPlan.replace('{observed}', fmtCount(observedRate)).replace('{planned}', fmtCount(experimentVisitorsPerDay));
        }
      }
      if (remaining === 0) {
        paceText = t.sampleComplete;
      }
    } else {
      el.durProgressRow.hidden = true;
      el.durRemainingRow.hidden = true;
      el.durDaysLeftRow.hidden = true;
    }
    setText(el.durPace, paceText);

    return {
      perVariant: perVariant,
      traffic: traffic,
      allocation: allocation,
      total: total,
      experimentVisitorsPerDay: experimentVisitorsPerDay,
      rawDays: rawDays,
      roundedDays: roundedDays,
      weeks: weeks,
      elapsed: elapsed,
      collected: collected,
      progress: progress,
      paceText: paceText,
    };
  }

  function renderCheck(check) {
    var colors = {
      pass: 'border-emerald-200 bg-emerald-50',
      warn: 'border-amber-200 bg-amber-50',
      fail: 'border-red-200 bg-red-50',
      skip: 'border-slate-200 bg-slate-50',
    };
    var dotColors = {
      pass: 'bg-emerald-500',
      warn: 'bg-amber-500',
      fail: 'bg-red-500',
      skip: 'bg-slate-300',
    };
    var row = document.createElement('div');
    row.className = 'flex gap-3 rounded-lg border p-3 ' + colors[check.status];
    var dot = document.createElement('span');
    dot.className = 'mt-1.5 h-2.5 w-2.5 flex-none rounded-full ' + dotColors[check.status];
    dot.setAttribute('aria-hidden', 'true');
    var body = document.createElement('div');
    var name = document.createElement('p');
    name.className = 'text-sm font-semibold text-slate-900';
    name.textContent = check.name;
    var detail = document.createElement('p');
    detail.className = 'mt-0.5 text-sm text-slate-700';
    detail.textContent = check.text;
    body.appendChild(name);
    body.appendChild(detail);
    row.appendChild(dot);
    row.appendChild(body);
    return row;
  }

  // Rule-based audit of the experiment as run. Every rule is a heuristic with a
  // documented rationale, not statistical proof — the verdict is only as good as
  // the context the user volunteers (planned sample, days, looks).
  function computeAudit() {
    var r = lastResults.significance;
    var planned = num(el.auditPlanned);
    var days = num(el.auditDays);
    var looks = num(el.auditLooks);
    var changesYes = el.auditChanges.value === 'yes';
    var eventsYes = el.auditEvents.value === 'yes';
    var minEffect = num(el.auditMinEffect);

    if (planned !== null && (planned <= 0 || !isSafeWhole(planned))) planned = null;
    if (days !== null && (days <= 0 || !isFinite(days) || days > 3650)) days = null;
    if (looks !== null && (!isWhole(looks) || looks < 1 || looks > 100)) looks = null;
    if (minEffect !== null && (minEffect <= 0 || minEffect > 1000)) minEffect = null;

    el.auditChecks.innerHTML = '';
    if (!r) {
      setText(el.auditVerdict, t.auditNeedData);
      setText(el.auditVerdictWhy, '');
      el.auditVerdictBox.className = 'rounded-lg border border-slate-200 bg-slate-50 p-4';
      el.auditVerdict.className = 'text-lg font-bold text-slate-700';
      return null;
    }

    var first = r.comparisons[0];
    var checks = [];
    var srmFail = false;
    var sampleIncomplete = false;
    var durationShort = false;
    var severePeeking = false;
    var inflated = null;
    var ciRulesOutMeaningful = false;

    if (!r.srm) {
      checks.push({ name: t.chkSrm, status: 'skip', text: t.chkSkipSrm });
    } else {
      if (r.srm.p < 0.001) {
        srmFail = true;
        checks.push({ name: t.chkSrm, status: 'fail', text: t.srmFail.replace('{p}', fmtPValue(r.srm.p)) });
      } else if (r.srm.p < 0.01) {
        checks.push({ name: t.chkSrm, status: 'warn', text: t.srmBorderline.replace('{p}', fmtPValue(r.srm.p)) });
      } else {
        checks.push({ name: t.chkSrm, status: 'pass', text: t.srmOk.replace('{p}', fmtPValue(r.srm.p)) });
      }
    }

    if (planned === null) {
      checks.push({ name: t.chkSample, status: 'skip', text: t.chkSkip });
    } else {
      var minV = r.controlVisitors;
      r.arms.forEach(function (arm) { if (arm.visitors < minV) minV = arm.visitors; });
      var pct = minV / planned;
      if (pct >= 1) {
        checks.push({ name: t.chkSample, status: 'pass', text: t.chkSamplePass.replace('{planned}', fmtInt(planned)) });
      } else {
        sampleIncomplete = true;
        checks.push({ name: t.chkSample, status: 'warn', text: t.chkSampleWarn.replace('{pct}', (pct * 100).toFixed(0)).replace('{planned}', fmtInt(planned)) });
      }
    }

    if (days === null) {
      checks.push({ name: t.chkDuration, status: 'skip', text: t.chkSkip });
    } else if (days < 7) {
      durationShort = true;
      checks.push({ name: t.chkDuration, status: 'warn', text: t.chkDurationWarn.replace('{days}', fmtCount(days)) });
    } else {
      checks.push({ name: t.chkDuration, status: 'pass', text: t.chkDurationPass.replace('{days}', fmtCount(days)) });
    }

    if (r.sparse) {
      checks.push({ name: t.chkSparse, status: 'warn', text: t.chkSparseWarn });
    } else {
      checks.push({ name: t.chkSparse, status: 'pass', text: t.chkSparsePass });
    }

    if (looks === null || looks <= 1) {
      checks.push({ name: t.chkPeeking, status: 'pass', text: t.chkPeekingPass });
    } else {
      inflated = peekingFp(looks, r.alpha);
      var nominalPct = (r.alpha * 100).toFixed(0);
      var inflatedPct = (inflated * 100).toFixed(1);
      if (inflated >= 3 * r.alpha) {
        severePeeking = true;
        checks.push({ name: t.chkPeeking, status: 'fail', text: t.chkPeekingFail.replace('{looks}', looks).replace('{nominal}', nominalPct).replace('{inflated}', inflatedPct) });
      } else {
        checks.push({ name: t.chkPeeking, status: 'warn', text: t.chkPeekingWarn.replace('{looks}', looks).replace('{nominal}', nominalPct).replace('{inflated}', inflatedPct) });
      }
    }

    if (changesYes) {
      checks.push({ name: t.chkChanges, status: 'fail', text: t.chkChangesFail });
    } else {
      checks.push({ name: t.chkChanges, status: 'pass', text: t.chkChangesPass });
    }

    if (eventsYes) {
      checks.push({ name: t.chkEvents, status: 'warn', text: t.chkEventsWarn });
    } else {
      checks.push({ name: t.chkEvents, status: 'pass', text: t.chkEventsPass });
    }

    if (minEffect === null) {
      checks.push({ name: t.chkPractical, status: 'skip', text: t.chkSkip });
    } else {
      var thresholdAbs = (minEffect / 100) * first.p1;
      if (r.significant && first.diff > 0 && !r.niMode) {
        if (first.relative !== null && first.relative * 100 >= minEffect) {
          checks.push({ name: t.chkPractical, status: 'pass', text: t.chkPracticalPass.replace('{mde}', minEffect) });
        } else {
          checks.push({ name: t.chkPractical, status: 'warn', text: t.chkPracticalWarn.replace('{mde}', minEffect) });
        }
      } else if (!r.significant) {
        if (first.ciHigh < thresholdAbs && first.ciLow > -thresholdAbs) {
          ciRulesOutMeaningful = true;
          checks.push({ name: t.chkPractical, status: 'pass', text: t.chkPracticalRuleOut.replace('{mde}', minEffect) });
        } else {
          checks.push({ name: t.chkPractical, status: 'warn', text: t.chkPracticalOpen.replace('{mde}', minEffect) });
        }
      } else {
        checks.push({ name: t.chkPractical, status: 'skip', text: t.chkSkip });
      }
    }

    var positiveOutcome = r.niMode ? r.significant : (r.significant && first.diff > 0);
    if (days === null || !positiveOutcome) {
      checks.push({ name: t.chkNovelty, status: 'skip', text: t.chkSkip });
    } else if (days < 14) {
      checks.push({ name: t.chkNovelty, status: 'warn', text: t.chkNoveltyWarn.replace('{days}', fmtCount(days)) });
    } else {
      checks.push({ name: t.chkNovelty, status: 'pass', text: t.chkNoveltyPass });
    }

    checks.forEach(function (check) {
      el.auditChecks.appendChild(renderCheck(check));
    });

    var negativeOutcome = !r.niMode && r.significant && first.diff < 0;
    var verdict;
    var why;
    if (changesYes || srmFail) {
      verdict = 'dnt';
      why = t.vDntWhy;
    } else if (positiveOutcome && severePeeking) {
      verdict = 'inconclusive';
      why = t.vPeekWhy.replace('{looks}', looks).replace('{inflated}', (inflated * 100).toFixed(1));
    } else if (positiveOutcome) {
      if (sampleIncomplete || durationShort) {
        verdict = 'keep';
        why = t.vKeepWhy;
      } else {
        verdict = 'ship';
        why = t.vShipWhy;
      }
    } else if (negativeOutcome) {
      verdict = 'control';
      why = t.vControlWhy;
    } else if (sampleIncomplete || durationShort) {
      verdict = 'keep';
      why = t.vKeepWhy;
    } else if (ciRulesOutMeaningful) {
      verdict = 'noEffect';
      why = t.vNoEffectWhy;
    } else {
      verdict = 'inconclusive';
      why = t.vInconclusiveWhy;
    }

    var verdictKeys = {
      ship: t.vShip,
      control: t.vControl,
      noEffect: t.vNoEffect,
      keep: t.vKeep,
      inconclusive: t.vInconclusive,
      dnt: t.vDnt,
    };
    var verdictStyles = {
      ship: ['rounded-lg border border-emerald-200 bg-emerald-50 p-4', 'text-xl font-bold text-emerald-700'],
      control: ['rounded-lg border border-sky-200 bg-sky-50 p-4', 'text-xl font-bold text-sky-700'],
      noEffect: ['rounded-lg border border-sky-200 bg-sky-50 p-4', 'text-xl font-bold text-sky-700'],
      keep: ['rounded-lg border border-amber-200 bg-amber-50 p-4', 'text-xl font-bold text-amber-700'],
      inconclusive: ['rounded-lg border border-slate-200 bg-slate-50 p-4', 'text-xl font-bold text-slate-700'],
      dnt: ['rounded-lg border border-red-200 bg-red-50 p-4', 'text-xl font-bold text-red-700'],
    };
    setText(el.auditVerdict, verdictKeys[verdict]);
    setText(el.auditVerdictWhy, why);
    el.auditVerdictBox.className = verdictStyles[verdict][0];
    el.auditVerdict.className = verdictStyles[verdict][1];

    return {
      verdict: verdict,
      verdictLabel: verdictKeys[verdict],
      verdictWhy: why,
      checks: checks,
      planned: planned,
      days: days,
      looks: looks,
      changesYes: changesYes,
      eventsYes: eventsYes,
      minEffect: minEffect,
    };
  }

  function fieldValues() {
    var s = {
      mode: activeMode,
      cv: el.sigControlVisitors.value,
      cc: el.sigControlConversions.value,
      vv: el.sigVariantVisitors.value,
      vc: el.sigVariantConversions.value,
      conf: el.sigConfidence.value,
      tails: el.sigTails.value,
      tt: el.sigTestType.value,
      nim: el.sigNiMargin.value,
      share: el.sigControlShare.value,
      arms: String(extraArms.length + 1),
      apl: el.auditPlanned.value,
      aday: el.auditDays.value,
      alook: el.auditLooks.value,
      achg: el.auditChanges.value,
      aev: el.auditEvents.value,
      amde: el.auditMinEffect.value,
      base: el.ssBaseline.value,
      mde: el.ssMde.value,
      power: el.ssPower.value,
      sig: el.ssSignificance.value,
      db: el.detBaseline.value,
      dpwr: el.detPower.value,
      dsig: el.detSignificance.value,
      dtraf: el.detTraffic.value,
      dalloc: el.detAllocation.value,
      n: el.durSample.value,
      traffic: el.durTraffic.value,
      alloc: el.durAllocation.value,
      elapsed: el.durElapsed.value,
      coll: el.durCollected.value,
    };
    extraArms.forEach(function (arm) {
      s[arm.key + 'n'] = arm.visitors.value;
      s[arm.key + 'c'] = arm.conversions.value;
    });
    return s;
  }

  function writeHash() {
    var s = fieldValues();
    var keys = ['mode', 'cv', 'cc', 'vv', 'vc', 'conf', 'tails', 'tt', 'nim', 'share', 'arms',
      'v2n', 'v2c', 'v3n', 'v3c', 'v4n', 'v4c',
      'apl', 'aday', 'alook', 'achg', 'aev', 'amde',
      'base', 'mde', 'power', 'sig', 'db', 'dpwr', 'dsig', 'dtraf', 'dalloc',
      'n', 'traffic', 'alloc', 'elapsed', 'coll'];
    var parts = [];
    keys.forEach(function (key) {
      if (s[key] !== undefined && s[key] !== '') parts.push(key + '=' + encodeURIComponent(s[key]));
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
    sanitizeSelect(el.sigTestType, 'sup');
    sanitizeSelect(el.auditChanges, 'no');
    sanitizeSelect(el.auditEvents, 'no');
    sanitizeSelect(el.ssPower, '80');
    sanitizeSelect(el.ssSignificance, '95');
    sanitizeSelect(el.detPower, '80');
    sanitizeSelect(el.detSignificance, '95');
  }

  function readHash() {
    var m = location.hash.match(/#cfg=(.*)/);
    if (!m) return;
    var values = {};
    m[1].split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var v = decodeHashValue(kv[1] || '');
      if (v !== null && values[kv[0]] === undefined) values[kv[0]] = v;
    });

    var armCount = parseInt(values.arms || '1', 10);
    if (isNaN(armCount) || armCount < 1) armCount = 1;
    if (armCount > MAX_VARIANTS) armCount = MAX_VARIANTS;
    ensureArms(armCount);

    var fields = {
      cv: el.sigControlVisitors,
      cc: el.sigControlConversions,
      vv: el.sigVariantVisitors,
      vc: el.sigVariantConversions,
      conf: el.sigConfidence,
      tails: el.sigTails,
      tt: el.sigTestType,
      nim: el.sigNiMargin,
      share: el.sigControlShare,
      apl: el.auditPlanned,
      aday: el.auditDays,
      alook: el.auditLooks,
      achg: el.auditChanges,
      aev: el.auditEvents,
      amde: el.auditMinEffect,
      base: el.ssBaseline,
      mde: el.ssMde,
      power: el.ssPower,
      sig: el.ssSignificance,
      db: el.detBaseline,
      dpwr: el.detPower,
      dsig: el.detSignificance,
      dtraf: el.detTraffic,
      dalloc: el.detAllocation,
      n: el.durSample,
      traffic: el.durTraffic,
      alloc: el.durAllocation,
      elapsed: el.durElapsed,
      coll: el.durCollected,
    };
    extraArms.forEach(function (arm) {
      fields[arm.key + 'n'] = arm.visitors;
      fields[arm.key + 'c'] = arm.conversions;
    });

    Object.keys(values).forEach(function (k) {
      if (fields[k]) fields[k].value = values[k];
      if (k === 'mode' && modes.indexOf(values[k]) !== -1) activeMode = values[k];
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
      detect: el.tabDetect,
      duration: el.tabDuration,
      audit: el.tabAudit,
    };
    var panels = {
      significance: el.panelSignificance,
      sample: el.panelSample,
      detect: el.panelDetect,
      duration: el.panelDuration,
      audit: el.panelAudit,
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
    lastResults.detect = computeDetect();
    lastResults.duration = computeDuration();
    lastResults.audit = computeAudit();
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
      '- ' + t.mdVariant + ' B: ' + fmtInt(r.variantVisitors) + ' ' + t.visitors + ', ' + fmtInt(r.variantConversions) + ' ' + t.conversions + ' (' + fmtRate(r.p2) + ')',
      '- ' + t.mdConfidence + ': ' + r.confidence + '%',
      '- ' + t.mdTails + ': ' + formatTailLabel(r.oneTailed),
      '- ' + t.mdAbsUplift + ': ' + fmtPp(r.diff),
      '- ' + t.mdRelUplift + ': ' + (r.relative === null ? '∞' : fmtSignedPercent(r.relative)),
      '- z-score: ' + r.z.toFixed(3),
      '- p-value: ' + fmtPValue(r.p),
      '- ' + r.confidence + '% ' + t.mdCi + ': ' + fmtPp(r.ciLow) + ' … ' + fmtPp(r.ciHigh),
      '- ' + t.mdVerdict + ': ' + verdict,
    ];
    if (r.arms.length > 1) {
      lines.push('', '## ' + t.mdMultiTitle, '');
      lines.push('| ' + t.mdVariant + ' | ' + t.mdRate + ' | p-value | p (Holm) | ' + t.mdSignificant + ' |');
      lines.push('| --- | --- | --- | --- | --- |');
      r.comparisons.forEach(function (cmp, idx) {
        lines.push('| ' + armLetter(idx + 1) + ' | ' + fmtRate(cmp.p2) + ' | ' + fmtPValue(cmp.p) + ' | ' +
          fmtPValue(r.holm[idx]) + ' | ' + (r.holm[idx] < r.alpha ? t.yes : t.no) + ' |');
      });
    }
    if (r.srm) {
      var srmLine = r.srm.p < 0.001 ? t.srmFail : (r.srm.p < 0.01 ? t.srmBorderline : t.srmOk);
      lines.push('', '- ' + t.mdSrm + ': ' + srmLine.replace('{p}', fmtPValue(r.srm.p)));
    }
    if (r.niMode) {
      lines.push('- ' + t.mdNiMode + ': ' + fmtPpMag(r.niMarginPp / 100));
    }
    if (r.bayes && r.bayes.length) {
      lines.push('', '## ' + t.mdBayesTitle, '');
      lines.push('| ' + t.mdVariant + ' | ' + t.mdProbWin + ' | ' + t.mdLossShip + ' | ' + t.mdLossStay + ' | ' + t.mdCredible + ' |');
      lines.push('| --- | --- | --- | --- | --- |');
      r.bayes.forEach(function (b, idx) {
        lines.push('| ' + armLetter(idx + 1) + ' | ' + (b.probWin * 100).toFixed(1) + '% | ' + fmtPpMag(b.lossShip) +
          ' | ' + fmtPpMag(b.lossStay) + ' | ' + fmtPp(b.ciLow) + ' … ' + fmtPp(b.ciHigh) + ' |');
      });
    }
    lines.push('', t.mdGeneratedBy + ': ' + location.href.split('#')[0]);
    return lines.join('\n');
  }

  function auditMarkdown(r) {
    var statusKeys = { pass: t.stPass, warn: t.stWarn, fail: t.stFail, skip: t.stSkip };
    var lines = [
      '# ' + t.mdAuditTitle,
      '',
      '- ' + t.mdVerdict + ': ' + r.verdictLabel,
      '- ' + r.verdictWhy,
    ];
    if (r.planned !== null) lines.push('- ' + t.mdPlanned + ': ' + fmtInt(r.planned));
    if (r.days !== null) lines.push('- ' + t.mdElapsed + ': ' + fmtCount(r.days) + ' ' + t.days);
    if (r.looks !== null) lines.push('- ' + t.mdLooks + ': ' + r.looks);
    lines.push('', '## ' + t.mdChecks, '');
    r.checks.forEach(function (check) {
      lines.push('- **' + check.name + '** [' + statusKeys[check.status] + ']: ' + check.text);
    });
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

  function detectMarkdown(r) {
    var lines = [
      '# ' + t.mdDetectTitle,
      '',
      '- ' + t.mdBaseline + ': ' + r.baselinePct + '%',
      '- ' + t.mdPower + ': ' + r.power + '%',
      '- ' + t.mdSignificance + ': ' + r.significance + '%',
      '- ' + t.mdTraffic + ': ' + fmtInt(r.traffic) + ' / ' + t.day,
      '- ' + t.mdAllocation + ': ' + r.allocation + '%',
      '',
      '| ' + t.mdWeeks + ' | ' + t.mdPerVariant + ' | ' + t.mdMde + ' | ' + t.mdAbsEffect + ' | ' + t.mdTargetRate + ' |',
      '| --- | --- | --- | --- | --- |',
    ];
    r.rows.forEach(function (row) {
      if (row.mde === null) {
        lines.push('| ' + row.weeks + ' | ' + fmtInt(row.perVariant) + ' | ' + t.notDetectable + ' | — | — |');
      } else {
        var p2 = r.p1 * (1 + row.mde / 100);
        lines.push('| ' + row.weeks + ' | ' + fmtInt(row.perVariant) + ' | +' + row.mde.toFixed(1) + '% | ' +
          fmtPp(p2 - r.p1) + ' | ' + fmtRate(p2) + ' |');
      }
    });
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
    if (r.progress !== null) {
      var remaining = Math.max(0, r.total - r.collected);
      lines.push('- ' + t.mdCollected + ': ' + fmtInt(r.collected) + ' (' + r.progress.toFixed(1) + '%)');
      lines.push('- ' + t.mdRemaining + ': ' + fmtInt(remaining));
      if (r.elapsed) lines.push('- ' + t.mdElapsed + ': ' + r.elapsed + ' ' + t.days);
      if (r.paceText) lines.push('- ' + r.paceText);
    }
    lines.push('', t.mdGeneratedBy + ': ' + location.href.split('#')[0]);
    return lines.join('\n');
  }

  function activeSummaryMarkdown() {
    var r = lastResults[activeMode];
    if (!r) return '';
    if (activeMode === 'significance') return significanceMarkdown(r);
    if (activeMode === 'sample') return sampleMarkdown(r);
    if (activeMode === 'detect') return detectMarkdown(r);
    if (activeMode === 'audit') return auditMarkdown(r);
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
      detect: 'ab-test-detectable-effect.md',
      duration: 'ab-test-duration.md',
      audit: 'ab-test-validity-audit.md',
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
      detect: el.tabDetect,
      duration: el.tabDuration,
      audit: el.tabAudit,
    };
    setMode(modes[next]);
    tabs[modes[next]].focus();
  }

  [el.tabSignificance, el.tabSample, el.tabDetect, el.tabDuration, el.tabAudit].forEach(function (tab, index) {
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

  el.addVariant.addEventListener('click', function () { addArm(); });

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

  el.arms.addEventListener('input', recompute);
  el.arms.addEventListener('change', recompute);

  [
    el.sigConfidence, el.sigTails, el.sigTestType, el.sigNiMargin, el.sigControlShare,
    el.ssBaseline, el.ssMde, el.ssPower, el.ssSignificance,
    el.detBaseline, el.detPower, el.detSignificance, el.detTraffic, el.detAllocation,
    el.durSample, el.durTraffic, el.durAllocation, el.durElapsed, el.durCollected,
    el.auditPlanned, el.auditDays, el.auditLooks, el.auditChanges, el.auditEvents, el.auditMinEffect,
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
