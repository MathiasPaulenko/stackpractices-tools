/* Visitor vs pattern matching decision tool — 100% client-side.
   The decision and cost-model logic is exported before any DOM access so the
   same file can be tested in Node. */
(function () {
  'use strict';

  var APPROACHES = ['classic', 'union', 'visitor-like', 'polymorphic'];
  var FREQUENCY_RANK = { stable: 0, occasional: 1, frequent: 2 };
  var TYPE_CHANGE_AMPLIFICATION = 4;
  var TIE_MARGIN = 1;
  var COST_TIE_RATIO = 0.1;

  function oneOf(value, allowed, fallback) {
    return allowed.indexOf(value) !== -1 ? value : fallback;
  }

  function nonNegativeNumber(value) {
    var number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function clampHorizon(value) {
    var number = Number(value);
    if (!Number.isFinite(number)) return 1;
    return Math.min(5, Math.max(1, Math.round(number)));
  }

  function frequencyRank(value) {
    return FREQUENCY_RANK[value] === undefined ? FREQUENCY_RANK.occasional : FREQUENCY_RANK[value];
  }

  function normalizeDecisionInput(input) {
    var source = input || {};
    return {
      language: oneOf(source.language, ['java', 'typescript', 'python', 'javascript', 'other'], 'typescript'),
      traversalOwner: oneOf(source.traversalOwner, ['own', 'framework'], 'own'),
      operationOwner: oneOf(source.operationOwner, ['same-team', 'public-api'], 'same-team'),
      elementChange: oneOf(source.elementChange, ['stable', 'occasional', 'frequent'], 'occasional'),
      operationChange: oneOf(source.operationChange, ['stable', 'occasional', 'frequent'], 'occasional'),
      statefulOperations: source.statefulOperations === true || source.statefulOperations === 'yes',
    };
  }

  function languageUnionScore(language) {
    if (language === 'java' || language === 'typescript') return 2;
    if (language === 'python') return 1;
    if (language === 'javascript') return -4;
    return -1;
  }

  function sortedApproaches(scores) {
    return APPROACHES.slice().sort(function (a, b) {
      if (scores[b] !== scores[a]) return scores[b] - scores[a];
      return APPROACHES.indexOf(a) - APPROACHES.indexOf(b);
    });
  }

  function decidingFactorFor(first, second) {
    var pair = [first, second].sort().join('|');
    if (pair === 'polymorphic|union') return 'operation-intrinsicness';
    if (pair === 'classic|union') return 'operation-cohesion';
    if (pair === 'classic|visitor-like') return 'traversal-ownership';
    if (pair === 'union|visitor-like') return 'handler-exhaustiveness';
    return 'relative-change-rate';
  }

  function decisionReasons(input) {
    var reasons = [];
    var elementRank = frequencyRank(input.elementChange);
    var operationRank = frequencyRank(input.operationChange);

    if (input.traversalOwner === 'framework') reasons.push('framework-traversal');
    if (input.operationOwner === 'public-api') reasons.push('public-extension-point');
    if (input.statefulOperations) reasons.push('stateful-operations');
    if (input.elementChange === 'stable') reasons.push('stable-hierarchy');
    if (input.elementChange === 'frequent') reasons.push('changing-hierarchy');
    if (input.language === 'java' || input.language === 'typescript') reasons.push('language-exhaustiveness');
    if (input.language === 'python') reasons.push('python-match-with-runtime-caveat');
    if (input.language === 'javascript') reasons.push('javascript-untyped-dispatch');
    if (input.language === 'other') reasons.push('other-language-conservative');
    if (operationRank > elementRank) reasons.push('operations-change-more-than-types');
    if (elementRank > operationRank) reasons.push('elements-change-more-than-operations');
    if (input.operationChange === 'stable' && !input.statefulOperations) reasons.push('few-stable-operations');
    if (input.operationOwner === 'same-team') reasons.push('same-team-ownership');

    return reasons.slice(0, 4);
  }

  function decisionCaveats(input, primary, tiedWith) {
    var caveats = [];
    if (input.language === 'python') caveats.push('python-runtime-exhaustiveness');
    if (input.language === 'javascript') caveats.push('javascript-no-static-exhaustiveness');
    if (primary === 'visitor-like' || tiedWith === 'visitor-like') caveats.push('visitor-like-missing-handlers');
    if (input.operationOwner === 'public-api' && input.elementChange === 'frequent') caveats.push('public-api-changing-hierarchy');
    if ((primary === 'polymorphic' || tiedWith === 'polymorphic') && input.operationChange !== 'stable') {
      caveats.push('polymorphic-operation-count');
    }
    return caveats;
  }

  function decide(input) {
    var normalized = normalizeDecisionInput(input);

    if (normalized.traversalOwner === 'framework') {
      return {
        primary: 'visitor-like',
        tiedWith: null,
        tie: false,
        confidence: 'high',
        reasons: decisionReasons(normalized),
        caveats: decisionCaveats(normalized, 'visitor-like', null),
        decidingFactor: 'framework-traversal-ownership',
      };
    }

    var scores = {
      classic: 0,
      union: 0,
      'visitor-like': 0,
      polymorphic: 0,
    };

    if (normalized.operationOwner === 'public-api') {
      scores.classic += 5;
      scores.union -= 1;
      scores.polymorphic -= 2;
    } else {
      scores.union += 1;
      scores.polymorphic += 1;
    }

    if (normalized.statefulOperations) {
      scores.classic += 3;
      scores.polymorphic -= 3;
      scores.union += 0.25;
    } else {
      scores.polymorphic += 1;
      scores.union += 0.5;
    }

    if (normalized.elementChange === 'stable') {
      scores.classic += 1.5;
      scores.union -= 0.5;
    } else if (normalized.elementChange === 'occasional') {
      scores.union += 1;
      scores.polymorphic += 0.5;
    } else {
      scores.union += 2.5;
      scores.polymorphic += 1.5;
      scores.classic -= 2;
    }

    if (normalized.operationChange === 'frequent') {
      scores.classic += 1;
      scores.polymorphic -= 2;
      if (normalized.language === 'javascript') scores['visitor-like'] += 1;
    } else if (normalized.operationChange === 'occasional') {
      scores.union += 0.5;
      scores.polymorphic += 0.25;
    } else {
      scores.polymorphic += 2;
      scores.union += 0.5;
      scores.classic -= 0.5;
    }

    scores.union += languageUnionScore(normalized.language);
    if (normalized.language === 'javascript') scores['visitor-like'] += 2;
    if (normalized.language === 'other') scores['visitor-like'] += 0.5;

    var elementRank = frequencyRank(normalized.elementChange);
    var operationRank = frequencyRank(normalized.operationChange);
    if (operationRank > elementRank) {
      scores.classic += 0.5;
      scores.union -= 0.25;
    } else if (elementRank > operationRank) {
      scores.union += 1;
      scores.polymorphic += 1;
      scores.classic -= 0.5;
    }

    var ordered = sortedApproaches(scores);
    var primary = ordered[0];
    var second = ordered[1];
    var margin = scores[primary] - scores[second];
    var tie = margin <= TIE_MARGIN;
    var tiedWith = tie ? second : null;
    var confidence = margin >= 4 ? 'high' : margin >= 2 ? 'medium' : 'low';

    return {
      primary: primary,
      tiedWith: tiedWith,
      tie: tie,
      confidence: tie ? 'low' : confidence,
      reasons: decisionReasons(normalized),
      caveats: decisionCaveats(normalized, primary, tiedWith),
      decidingFactor: decidingFactorFor(primary, second),
    };
  }

  function normalizeCostInput(input) {
    var source = input || {};
    return {
      initialTypes: nonNegativeNumber(source.initialTypes),
      initialOperations: nonNegativeNumber(source.initialOperations),
      newTypesPerYear: nonNegativeNumber(source.newTypesPerYear),
      newOperationsPerYear: nonNegativeNumber(source.newOperationsPerYear),
      years: clampHorizon(source.years),
      amplificationFactor: source.amplificationFactor === undefined
        ? TYPE_CHANGE_AMPLIFICATION
        : nonNegativeNumber(source.amplificationFactor),
    };
  }

  function boundedCost(value) {
    if (Number.isNaN(value)) return 0;
    if (!Number.isFinite(value)) return Number.MAX_VALUE;
    return Math.max(0, value);
  }

  function addCosts(left, right) {
    return boundedCost(left + right);
  }

  function multiplyCosts(values) {
    if (values.some(function (value) { return value === 0; })) return 0;
    return boundedCost(values.reduce(function (product, value) {
      return product * value;
    }, 1));
  }

  function segmentCost(input, start, end) {
    var duration = end - start;
    var midpoint = (start + end) / 2;
    var averageTypes = input.initialTypes + input.newTypesPerYear * midpoint;
    var averageOperations = input.initialOperations + input.newOperationsPerYear * midpoint;

    var operationCost = multiplyCosts([input.newOperationsPerYear, averageTypes, duration]);
    var unionTypeCost = multiplyCosts([input.newTypesPerYear, averageOperations, duration]);
    var acceptCost = multiplyCosts([input.newTypesPerYear, duration]);
    var classicTypeCost = addCosts(acceptCost, multiplyCosts([input.amplificationFactor, unionTypeCost]));

    return {
      operationCost: operationCost,
      unionTypeCost: unionTypeCost,
      classicTypeCost: classicTypeCost,
    };
  }

  function costWinner(classicTotal, unionTotal) {
    var maximum = Math.max(classicTotal, unionTotal);
    if (maximum === 0) return 'tie';
    var marginRatio = Math.abs(classicTotal - unionTotal) / maximum;
    if (marginRatio <= COST_TIE_RATIO) return 'tie';
    return unionTotal < classicTotal ? 'union' : 'classic';
  }

  function calculateCostModel(input) {
    var normalized = normalizeCostInput(input);
    var series = [];
    var classicCumulativeOperation = 0;
    var classicCumulativeType = 0;
    var unionCumulativeOperation = 0;
    var unionCumulativeType = 0;
    var year;

    for (year = 1; year <= normalized.years; year += 1) {
      var segment = segmentCost(normalized, year - 1, year);
      classicCumulativeOperation = addCosts(classicCumulativeOperation, segment.operationCost);
      classicCumulativeType = addCosts(classicCumulativeType, segment.classicTypeCost);
      unionCumulativeOperation = addCosts(unionCumulativeOperation, segment.operationCost);
      unionCumulativeType = addCosts(unionCumulativeType, segment.unionTypeCost);

      series.push({
        year: year,
        classic: {
          operationCost: segment.operationCost,
          typeCost: segment.classicTypeCost,
          totalCost: addCosts(segment.operationCost, segment.classicTypeCost),
          cumulativeOperationCost: classicCumulativeOperation,
          cumulativeTypeCost: classicCumulativeType,
          cumulativeTotalCost: addCosts(classicCumulativeOperation, classicCumulativeType),
        },
        union: {
          operationCost: segment.operationCost,
          typeCost: segment.unionTypeCost,
          totalCost: addCosts(segment.operationCost, segment.unionTypeCost),
          cumulativeOperationCost: unionCumulativeOperation,
          cumulativeTypeCost: unionCumulativeType,
          cumulativeTotalCost: addCosts(unionCumulativeOperation, unionCumulativeType),
        },
      });
    }

    var totals = {
      classic: {
        operationCost: classicCumulativeOperation,
        typeCost: classicCumulativeType,
        totalCost: addCosts(classicCumulativeOperation, classicCumulativeType),
      },
      union: {
        operationCost: unionCumulativeOperation,
        typeCost: unionCumulativeType,
        totalCost: addCosts(unionCumulativeOperation, unionCumulativeType),
      },
    };

    return {
      initialTypes: normalized.initialTypes,
      initialOperations: normalized.initialOperations,
      newTypesPerYear: normalized.newTypesPerYear,
      newOperationsPerYear: normalized.newOperationsPerYear,
      years: normalized.years,
      amplificationFactor: normalized.amplificationFactor,
      totals: totals,
      winner: costWinner(totals.classic.totalCost, totals.union.totalCost),
      series: series,
    };
  }

  var core = {
    decide: decide,
    calculateCostModel: calculateCostModel,
    TYPE_CHANGE_AMPLIFICATION: TYPE_CHANGE_AMPLIFICATION,
  };

  if (typeof globalThis !== 'undefined') globalThis.StackPracticesVisitorDecision = core;
  if (typeof document === 'undefined') return;

  var root = document.getElementById('vpd-root');
  if (!root) return;

  var i18nEl = document.getElementById('vpd-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  function text(key) {
    return t[key] || key;
  }

  function fill(template, values) {
    return String(template || '').replace(/\{(\w+)\}/g, function (_, key) {
      return values && values[key] !== undefined ? values[key] : '';
    });
  }

  function radioValue(name) {
    var selected = document.querySelector('input[name="' + name + '"]:checked');
    return selected ? selected.value : '';
  }

  function numberValue(id) {
    var input = document.getElementById(id);
    return input ? Number(input.value) : 0;
  }

  function numberFormatter() {
    var locale = document.documentElement.lang === 'es' ? 'es-ES' : 'en-US';
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function appendListItems(list, items, className) {
    clearChildren(list);
    items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = className || '';
      li.textContent = item;
      list.appendChild(li);
    });
  }

  function wizardInput() {
    return {
      language: radioValue('vpd-language'),
      traversalOwner: radioValue('vpd-traversal'),
      operationOwner: radioValue('vpd-operation-owner'),
      elementChange: radioValue('vpd-element-change'),
      operationChange: radioValue('vpd-operation-change'),
      statefulOperations: radioValue('vpd-stateful') === 'yes',
    };
  }

  function languageLabel(value) {
    var labels = t.languages || {};
    return labels[value] || value;
  }

  function localizedReasons(result, input) {
    var reasonText = t.reasons || {};
    return result.reasons.map(function (reason) {
      return fill(reasonText[reason] || reason, { language: languageLabel(input.language) });
    });
  }

  function localizedCaveats(result) {
    var caveatText = t.caveats || {};
    return result.caveats.map(function (caveat) {
      return caveatText[caveat] || caveat;
    });
  }

  function renderDecision() {
    var result = core.decide(wizardInput());
    var input = wizardInput();
    var approaches = t.approaches || {};
    var titleEl = document.getElementById('vpd-rec-title');
    var eyebrowEl = document.getElementById('vpd-rec-eyebrow');
    var summaryEl = document.getElementById('vpd-rec-summary');
    var reasonsEl = document.getElementById('vpd-rec-reasons');
    var caveatsEl = document.getElementById('vpd-rec-caveats');
    var caveatsWrap = document.getElementById('vpd-rec-caveats-wrap');
    if (!titleEl || !summaryEl || !reasonsEl) return;

    var primaryName = approaches[result.primary] || result.primary;
    if (result.tie && result.tiedWith) {
      var secondName = approaches[result.tiedWith] || result.tiedWith;
      titleEl.textContent = fill(text('tieTitle'), { first: primaryName, second: secondName });
      summaryEl.textContent = fill(text('tieSummary'), { factor: (t.decidingFactors || {})[result.decidingFactor] || result.decidingFactor });
    } else {
      titleEl.textContent = primaryName;
      summaryEl.textContent = fill(text('recommendationSummary'), { approach: primaryName });
    }

    if (eyebrowEl) {
      eyebrowEl.textContent = fill(text('confidenceLabel'), { confidence: (t.confidence || {})[result.confidence] || result.confidence });
    }

    appendListItems(reasonsEl, localizedReasons(result, input), 'flex gap-2 text-sm leading-6 text-slate-700');
    if (caveatsEl && caveatsWrap) {
      var caveats = localizedCaveats(result);
      caveatsWrap.hidden = caveats.length === 0;
      appendListItems(caveatsEl, caveats, 'list-disc pl-5 text-sm leading-6 text-amber-900');
    }
  }

  function costInput() {
    return {
      initialTypes: numberValue('vpd-initial-types'),
      initialOperations: numberValue('vpd-initial-operations'),
      newTypesPerYear: numberValue('vpd-new-types'),
      newOperationsPerYear: numberValue('vpd-new-operations'),
      years: numberValue('vpd-years'),
    };
  }

  function formatUnits(value) {
    if (!Number.isFinite(value)) return '0';
    var absolute = Math.abs(value);
    if (absolute >= Number.MAX_VALUE) return '≥' + value.toExponential(2);
    if (absolute >= 1e12) return value.toExponential(2);
    if (absolute > 0 && absolute < 0.1) return value.toPrecision(2);
    return numberFormatter().format(value);
  }

  function formatAxisUnits(value) {
    if (!Number.isFinite(value)) return '0';
    var absolute = Math.abs(value);
    var locale = document.documentElement.lang === 'es' ? 'es-ES' : 'en-US';
    if (absolute >= Number.MAX_VALUE) return '≥1e308';
    if (absolute >= 1e12) return value.toExponential(1);
    if (absolute >= 1e6) return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
    return formatUnits(value);
  }

  function chartSvg(result, width) {
    var height = 240;
    var maxCost = 1;
    result.series.forEach(function (row) {
      maxCost = Math.max(maxCost, row.classic.cumulativeTotalCost, row.union.cumulativeTotalCost);
    });
    var axisMaxLabel = formatAxisUnits(maxCost);
    var padLeft = Math.max(54, axisMaxLabel.length * 7 + 16);
    var padRight = 20;
    var padTop = 20;
    var padBottom = 42;
    var innerWidth = width - padLeft - padRight;
    var innerHeight = height - padTop - padBottom;

    function x(index) {
      if (result.series.length === 1) return padLeft + innerWidth / 2;
      return padLeft + (index / (result.series.length - 1)) * innerWidth;
    }

    function y(value) {
      return padTop + innerHeight - (value / maxCost) * innerHeight;
    }

    function points(key) {
      return result.series.map(function (row, index) {
        return x(index).toFixed(1) + ',' + y(row[key].cumulativeTotalCost).toFixed(1);
      }).join(' ');
    }

    var circles = result.series.map(function (row, index) {
      return '<circle cx="' + x(index).toFixed(1) + '" cy="' + y(row.classic.cumulativeTotalCost).toFixed(1) + '" r="4" fill="#7c3aed" />' +
        '<circle cx="' + x(index).toFixed(1) + '" cy="' + y(row.union.cumulativeTotalCost).toFixed(1) + '" r="4" fill="#0f766e" />';
    }).join('');

    var yearLabels = result.series.map(function (row, index) {
      return '<text x="' + x(index).toFixed(1) + '" y="' + (height - 14) + '" text-anchor="middle" class="vpd-chart-label">' + row.year + '</text>';
    }).join('');

    return '<svg viewBox="0 0 ' + width + ' ' + height + '" class="h-auto w-full" role="img" aria-labelledby="vpd-chart-title vpd-chart-desc">' +
      '<title id="vpd-chart-title">' + text('chartTitle') + '</title>' +
      '<desc id="vpd-chart-desc">' + text('chartDescription') + '</desc>' +
      '<line x1="' + padLeft + '" y1="' + (padTop + innerHeight) + '" x2="' + (width - padRight) + '" y2="' + (padTop + innerHeight) + '" stroke="#cbd5e1" />' +
      '<line x1="' + padLeft + '" y1="' + padTop + '" x2="' + padLeft + '" y2="' + (padTop + innerHeight) + '" stroke="#cbd5e1" />' +
      '<text x="8" y="' + (padTop + 5) + '" class="vpd-chart-label">' + axisMaxLabel + '</text>' +
      '<text x="8" y="' + (padTop + innerHeight) + '" class="vpd-chart-label">0</text>' +
      '<polyline points="' + points('classic') + '" fill="none" stroke="#7c3aed" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />' +
      '<polyline points="' + points('union') + '" fill="none" stroke="#0f766e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />' +
      circles + yearLabels +
      '</svg>';
  }

  function renderCostTable(result) {
    var body = document.getElementById('vpd-cost-table-body');
    if (!body) return;
    clearChildren(body);
    result.series.forEach(function (row) {
      var tr = document.createElement('tr');
      [
        String(row.year),
        formatUnits(row.classic.cumulativeTotalCost),
        formatUnits(row.union.cumulativeTotalCost),
        formatUnits(row.classic.cumulativeTotalCost - row.union.cumulativeTotalCost),
      ].forEach(function (value, index) {
        var cell = document.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) cell.scope = 'row';
        cell.className = index === 0 ? 'px-4 py-2 text-left font-medium text-slate-800' : 'px-4 py-2 text-right text-slate-700';
        cell.textContent = value;
        tr.appendChild(cell);
      });
      body.appendChild(tr);
    });
  }

  function interpretationFor(result) {
    if (result.winner === 'tie') {
      if (result.newTypesPerYear === 0) {
        return text('interpretationTieZeroTypes');
      }
      var doubled = core.calculateCostModel({
        initialTypes: result.initialTypes,
        initialOperations: result.initialOperations,
        newTypesPerYear: result.newTypesPerYear * 2,
        newOperationsPerYear: result.newOperationsPerYear,
        years: result.years,
      });
      if (doubled.winner === 'union') return text('interpretationTieDoublingFlips');
      return text('interpretationTie');
    }
    if (result.winner === 'union') {
      return text('interpretationUnion');
    }
    return text('interpretationClassic');
  }

  function syncScrollableRegions() {
    var regions = root.querySelectorAll('.overflow-x-auto');
    for (var index = 0; index < regions.length; index += 1) {
      var region = regions[index];
      if (region.scrollWidth > region.clientWidth + 1) {
        region.setAttribute('tabindex', '0');
      } else if (region.getAttribute('tabindex') === '0') {
        region.removeAttribute('tabindex');
      }
    }
  }

  function renderCosts() {
    var result = core.calculateCostModel(costInput());
    var classicTotal = document.getElementById('vpd-total-classic');
    var unionTotal = document.getElementById('vpd-total-union');
    var chart = document.getElementById('vpd-cost-chart');
    var interpretation = document.getElementById('vpd-cost-interpretation');
    var status = document.getElementById('vpd-cost-status');

    if (classicTotal) classicTotal.textContent = formatUnits(result.totals.classic.totalCost);
    if (unionTotal) unionTotal.textContent = formatUnits(result.totals.union.totalCost);
    if (chart) {
      var chartWidth = Math.round(chart.getBoundingClientRect().width) || 640;
      chartWidth = Math.max(220, Math.min(720, chartWidth));
      chart.innerHTML = chartSvg(result, chartWidth);
    }
    renderCostTable(result);
    syncScrollableRegions();
    if (interpretation) interpretation.textContent = interpretationFor(result);
    if (status) {
      var winnerText = result.winner === 'tie'
        ? text('winnerTie')
        : fill(text('winnerApproach'), { approach: (t.costApproaches || {})[result.winner] || result.winner });
      status.textContent = fill(text('costStatus'), {
        winner: winnerText,
        classic: formatUnits(result.totals.classic.totalCost),
        union: formatUnits(result.totals.union.totalCost),
      });
    }
  }

  var wizardInputs = root.querySelectorAll('[data-vpd-wizard-input]');
  for (var i = 0; i < wizardInputs.length; i += 1) {
    wizardInputs[i].addEventListener('change', renderDecision);
  }

  var costInputs = root.querySelectorAll('[data-vpd-cost-input]');
  for (i = 0; i < costInputs.length; i += 1) {
    costInputs[i].addEventListener('input', renderCosts);
    costInputs[i].addEventListener('change', renderCosts);
  }

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderCosts, 120);
  });

  renderDecision();
  renderCosts();
  syncScrollableRegions();
})();
