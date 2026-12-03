/* JavaScript regex tester — 100% client-side, no network calls.
   Regex execution happens in a disposable worker so catastrophic backtracking
   can be killed instead of freezing the page. */
(function () {
  'use strict';

  var DEFAULT_MAX_MATCHES = 500;
  var FLAG_ORDER = 'gimsuyd';
  var WORKER_TIMEOUT_MS = 2000;

  function normalizeFlags(flags) {
    var input = String(flags || '');
    var seen = {};
    var i;
    var ch;

    for (i = 0; i < input.length; i += 1) {
      ch = input.charAt(i);
      if (FLAG_ORDER.indexOf(ch) === -1) {
        return { valid: false, flags: '', error: 'Unsupported flag "' + ch + '". JavaScript supports: g, i, m, s, u, y, d.' };
      }
      if (seen[ch]) {
        return { valid: false, flags: '', error: 'Duplicate flag "' + ch + '".' };
      }
      seen[ch] = true;
    }

    var normalized = '';
    for (i = 0; i < FLAG_ORDER.length; i += 1) {
      ch = FLAG_ORDER.charAt(i);
      if (seen[ch]) normalized += ch;
    }
    return { valid: true, flags: normalized, error: null };
  }

  function compileRegex(pattern, flags) {
    var normalized = normalizeFlags(flags);
    if (!normalized.valid) {
      return { valid: false, regex: null, flags: '', error: normalized.error };
    }

    try {
      return {
        valid: true,
        regex: new RegExp(String(pattern || ''), normalized.flags),
        flags: normalized.flags,
        error: null,
      };
    } catch (e) {
      return {
        valid: false,
        regex: null,
        flags: normalized.flags,
        error: e && e.message ? e.message : 'Invalid regular expression.',
      };
    }
  }

  function extractCaptureGroupNames(pattern) {
    var source = String(pattern || '');
    var names = [];
    var inClass = false;
    var escaped = false;
    var i;
    var ch;

    for (i = 0; i < source.length; i += 1) {
      ch = source.charAt(i);
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
        continue;
      }
      if (ch === '[') {
        inClass = true;
        continue;
      }
      if (ch !== '(') continue;

      if (source.charAt(i + 1) !== '?') {
        names.push(null);
        continue;
      }

      if (source.charAt(i + 2) === '<' && source.charAt(i + 3) !== '=' && source.charAt(i + 3) !== '!') {
        var end = source.indexOf('>', i + 3);
        if (end !== -1) {
          names.push(source.slice(i + 3, end));
          i = end;
          continue;
        }
      }
    }

    return names;
  }

  function advanceStringIndex(text, index, unicode) {
    if (!unicode) return index + 1;
    var first = text.charCodeAt(index);
    if (first < 0xd800 || first > 0xdbff || index + 1 >= text.length) return index + 1;
    var second = text.charCodeAt(index + 1);
    if (second < 0xdc00 || second > 0xdfff) return index + 1;
    return index + 2;
  }

  function formatMatch(match, groupNames) {
    var groups = [];
    var namedGroups = {};
    var indices = match.indices || null;
    var i;
    var name;
    var value;
    var groupIndex = null;
    var groupEnd = null;
    var groupLength = null;

    for (i = 1; i < match.length; i += 1) {
      value = match[i];
      name = groupNames[i - 1] || null;
      groupIndex = null;
      groupEnd = null;
      groupLength = null;

      if (value !== undefined) {
        groupLength = value.length;
        if (indices && indices[i]) {
          groupIndex = indices[i][0];
          groupEnd = indices[i][1];
        }
      }

      groups.push({
        number: i,
        name: name,
        value: value,
        index: groupIndex,
        end: groupEnd,
        length: groupLength,
      });
      if (name) namedGroups[name] = value;
    }

    return {
      index: match.index,
      end: match.index + match[0].length,
      length: match[0].length,
      match: match[0],
      groups: groups,
      namedGroups: namedGroups,
    };
  }

  function scanRegex(options) {
    var pattern = String(options.pattern || '');
    var flags = String(options.flags || '');
    var text = String(options.text || '');
    var maxMatches = options.maxMatches || DEFAULT_MAX_MATCHES;

    if (pattern.length === 0) {
      return { valid: true, isEmpty: true, error: null, matches: [], truncated: false };
    }

    var compiled = compileRegex(pattern, flags);
    if (!compiled.valid) {
      return { valid: false, isEmpty: false, error: compiled.error, matches: [], truncated: false };
    }

    var scanRegexObject = compiled.regex;
    if (compiled.flags.indexOf('d') === -1) {
      try {
        scanRegexObject = new RegExp(pattern, compiled.flags + 'd');
      } catch (e) {
        scanRegexObject = compiled.regex;
      }
    }

    var groupNames = extractCaptureGroupNames(pattern);
    var matches = [];
    var truncated = false;
    var unicode = compiled.flags.indexOf('u') !== -1;
    var match;

    scanRegexObject.lastIndex = 0;
    if (compiled.flags.indexOf('g') === -1) {
      match = scanRegexObject.exec(text);
      if (match) matches.push(formatMatch(match, groupNames));
    } else {
      while (true) {
        match = scanRegexObject.exec(text);
        if (!match) break;
        matches.push(formatMatch(match, groupNames));

        if (scanRegexObject.lastIndex === match.index) {
          scanRegexObject.lastIndex = advanceStringIndex(text, scanRegexObject.lastIndex, unicode);
        }

        if (matches.length >= maxMatches) {
          truncated = scanRegexObject.exec(text) !== null;
          break;
        }
      }
    }

    return { valid: true, isEmpty: false, error: null, matches: matches, truncated: truncated };
  }

  function replaceRegex(options) {
    var pattern = String(options.pattern || '');
    var flags = String(options.flags || '');
    var text = String(options.text || '');
    var replacement = String(options.replacement || '');

    if (pattern.length === 0) {
      return {
        valid: true,
        isEmpty: true,
        error: null,
        result: text,
        replacementCount: 0,
        replacementCountTruncated: false,
        truncated: false,
      };
    }

    var compiled = compileRegex(pattern, flags);
    if (!compiled.valid) {
      return {
        valid: false,
        isEmpty: false,
        error: compiled.error,
        result: text,
        replacementCount: 0,
        replacementCountTruncated: false,
        truncated: false,
      };
    }

    var scanResult = scanRegex({
      pattern: pattern,
      flags: flags,
      text: text,
      maxMatches: 100000,
    });
    var result = text;
    try {
      result = text.replace(compiled.regex, replacement);
    } catch (e) {
      return {
        valid: false,
        isEmpty: false,
        error: e && e.message ? e.message : 'Replacement failed.',
        result: text,
        replacementCount: 0,
        replacementCountTruncated: false,
        truncated: false,
      };
    }

    return {
      valid: true,
      isEmpty: false,
      error: null,
      result: result,
      replacementCount: scanResult.matches.length,
      replacementCountTruncated: scanResult.truncated,
      truncated: scanResult.truncated,
    };
  }

  function tokenizePattern(pattern) {
    var source = String(pattern || '');
    var tokens = [];
    var stack = [];
    var captureCount = 0;
    var i = 0;

    function addToken(type, start, end, extra, depth) {
      var token = {
        type: type,
        raw: source.slice(start, end),
        start: start,
        end: end,
        depth: depth === undefined ? stack.length : depth,
      };
      var key;
      if (extra) {
        for (key in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, key)) token[key] = extra[key];
        }
      }
      tokens.push(token);
      return tokens.length - 1;
    }

    function isLiteralBarrier(ch) {
      return '\\[](){}*+?^$.|'.indexOf(ch) !== -1;
    }

    function quantifierTarget() {
      var previous = tokens[tokens.length - 1];
      if (!previous) return null;
      if (previous.type === 'groupClose' && previous.openIndex !== undefined) {
        return {
          start: tokens[previous.openIndex].start,
          end: previous.end,
        };
      }
      if (previous.type === 'literal' && previous.end - previous.start > 1) {
        var targetStart = previous.end - 1;
        var low = source.charCodeAt(previous.end - 1);
        var high = source.charCodeAt(previous.end - 2);
        if (low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff) targetStart -= 1;
        return { start: targetStart, end: previous.end };
      }
      return { start: previous.start, end: previous.end };
    }

    function addQuantifier(start, end, min, max) {
      var lazy = false;
      if (source.charAt(end) === '?') {
        lazy = true;
        end += 1;
      }
      var target = quantifierTarget();
      addToken('quantifier', start, end, {
        min: min,
        max: max,
        lazy: lazy,
        targetStart: target ? target.start : start,
        targetEnd: target ? target.end : start,
        targetRaw: target ? source.slice(target.start, target.end) : '',
      });
      return end;
    }

    function parseBraceQuantifier(start) {
      var match = source.slice(start).match(/^\{(\d+)(?:,(\d*))?\}/);
      var min;
      var max;
      if (!match) return 0;
      min = Number(match[1]);
      if (match[2] === undefined) {
        max = min;
      } else if (match[2] === '') {
        max = null;
      } else {
        max = Number(match[2]);
      }
      return addQuantifier(start, start + match[0].length, min, max);
    }

    function parseClass(start) {
      var end = start + 1;
      var negated = false;
      if (source.charAt(end) === '^') {
        negated = true;
        end += 1;
      }
      if (source.charAt(end) === ']') end += 1;
      while (end < source.length) {
        if (source.charAt(end) === '\\') {
          end += 2;
          continue;
        }
        if (source.charAt(end) === ']') {
          end += 1;
          break;
        }
        end += 1;
      }
      if (end > source.length) end = source.length;
      addToken('class', start, end, { negated: negated });
      return end;
    }

    function parseEscape(start) {
      var ch = source.charAt(start + 1);
      var end = start + 2;
      var escapeType = 'literal';
      var name = null;
      var close;

      if (!ch) {
        end = source.length;
      } else if (ch === 'd' || ch === 'D') {
        escapeType = ch === 'd' ? 'digit' : 'notDigit';
      } else if (ch === 'w' || ch === 'W') {
        escapeType = ch === 'w' ? 'word' : 'notWord';
      } else if (ch === 's' || ch === 'S') {
        escapeType = ch === 's' ? 'whitespace' : 'notWhitespace';
      } else if (ch === 'b' || ch === 'B') {
        escapeType = ch === 'b' ? 'wordBoundary' : 'notWordBoundary';
      } else if (/[1-9]/.test(ch)) {
        escapeType = 'backreference';
        while (end < source.length && /\d/.test(source.charAt(end))) end += 1;
      } else if ((ch === 'p' || ch === 'P') && source.charAt(start + 2) === '{') {
        escapeType = 'unicodeProperty';
        close = source.indexOf('}', start + 3);
        if (close !== -1) end = close + 1;
      } else if (ch === 'k' && source.charAt(start + 2) === '<') {
        escapeType = 'namedBackreference';
        close = source.indexOf('>', start + 3);
        if (close !== -1) {
          name = source.slice(start + 3, close);
          end = close + 1;
        }
      } else if (ch === 'x') {
        escapeType = 'escapedCharacter';
        while (end < source.length && end < start + 4 && /[0-9A-Fa-f]/.test(source.charAt(end))) end += 1;
      } else if (ch === 'u') {
        escapeType = 'escapedCharacter';
        if (source.charAt(start + 2) === '{') {
          close = source.indexOf('}', start + 3);
          if (close !== -1) end = close + 1;
        } else {
          while (end < source.length && end < start + 6 && /[0-9A-Fa-f]/.test(source.charAt(end))) end += 1;
        }
      } else if ('nrtfv0'.indexOf(ch) !== -1) {
        escapeType = 'escapedCharacter';
      }

      addToken('escape', start, end, { escapeType: escapeType, name: name });
      return end;
    }

    function parseGroup(start) {
      var end = start + 1;
      var groupType = 'capture';
      var name = null;
      var close;
      var captures = true;

      if (source.charAt(start + 1) === '?') {
        if (source.charAt(start + 2) === ':') {
          groupType = 'nonCapture';
          end = start + 3;
          captures = false;
        } else if (source.charAt(start + 2) === '=') {
          groupType = 'lookahead';
          end = start + 3;
          captures = false;
        } else if (source.charAt(start + 2) === '!') {
          groupType = 'negativeLookahead';
          end = start + 3;
          captures = false;
        } else if (source.charAt(start + 2) === '<' && source.charAt(start + 3) === '=') {
          groupType = 'lookbehind';
          end = start + 4;
          captures = false;
        } else if (source.charAt(start + 2) === '<' && source.charAt(start + 3) === '!') {
          groupType = 'negativeLookbehind';
          end = start + 4;
          captures = false;
        } else if (source.charAt(start + 2) === '<') {
          close = source.indexOf('>', start + 3);
          if (close !== -1) {
            groupType = 'namedCapture';
            name = source.slice(start + 3, close);
            end = close + 1;
          } else {
            groupType = 'unknown';
            end = start + 2;
            captures = false;
          }
        } else {
          groupType = 'unknown';
          end = start + 2;
          captures = false;
        }
      }

      if (captures) captureCount += 1;
      var tokenIndex = addToken('groupOpen', start, end, {
        groupType: groupType,
        name: name,
        number: captures ? captureCount : null,
      });
      stack.push({ tokenIndex: tokenIndex, depth: tokens[tokenIndex].depth });
      return end;
    }

    while (i < source.length) {
      var ch = source.charAt(i);
      if (ch === '\\') {
        i = parseEscape(i);
        continue;
      }
      if (ch === '[') {
        i = parseClass(i);
        continue;
      }
      if (ch === '(') {
        i = parseGroup(i);
        continue;
      }
      if (ch === ')') {
        var open = stack.pop();
        var closeIndex = addToken('groupClose', i, i + 1, {}, open ? open.depth : stack.length);
        if (open) {
          tokens[closeIndex].openIndex = open.tokenIndex;
          tokens[open.tokenIndex].closeIndex = closeIndex;
        }
        i += 1;
        continue;
      }
      if (ch === '*') {
        i = addQuantifier(i, i + 1, 0, null);
        continue;
      }
      if (ch === '+') {
        i = addQuantifier(i, i + 1, 1, null);
        continue;
      }
      if (ch === '?') {
        i = addQuantifier(i, i + 1, 0, 1);
        continue;
      }
      if (ch === '{') {
        var braceEnd = parseBraceQuantifier(i);
        if (braceEnd) {
          i = braceEnd;
          continue;
        }
      }
      if (ch === '|') {
        addToken('alternation', i, i + 1);
        i += 1;
        continue;
      }
      if (ch === '^' || ch === '$') {
        addToken('anchor', i, i + 1, { anchor: ch });
        i += 1;
        continue;
      }
      if (ch === '.') {
        addToken('dot', i, i + 1);
        i += 1;
        continue;
      }

      var literalEnd = i + 1;
      while (literalEnd < source.length && !isLiteralBarrier(source.charAt(literalEnd))) literalEnd += 1;
      addToken('literal', i, literalEnd);
      i = literalEnd;
    }

    return tokens;
  }

  function quantifierIsRepeated(token) {
    return token.max === null || token.max > 1;
  }

  function quantifierIsAmbiguous(token) {
    return token.max === null || token.max > token.min;
  }

  function literalAlternativeText(tokensInAlternative) {
    if (!tokensInAlternative.length) return null;
    var text = '';
    for (var i = 0; i < tokensInAlternative.length; i += 1) {
      var token = tokensInAlternative[i];
      if (token.type === 'literal') {
        text += token.raw;
      } else if (token.type === 'escape' && token.escapeType === 'literal' && token.raw.length === 2) {
        text += token.raw.charAt(1);
      } else {
        return null;
      }
    }
    return text;
  }

  function analyzePatternSafety(pattern) {
    var tokens = tokenizePattern(pattern);
    var warnings = [];
    var seen = {};
    // Static analysis must stay cheaper than the worker-based execution it protects.
    var scanBudget = 20000;

    function addWarning(code, start, end) {
      var key = code + ':' + start + ':' + end;
      if (seen[key]) return;
      seen[key] = true;
      warnings.push({ code: code, severity: 'warning', start: start, end: end });
    }

    tokens.forEach(function (openToken, openIndex) {
      if (openToken.type !== 'groupOpen' || openToken.closeIndex === undefined) return;
      var quantifier = tokens[openToken.closeIndex + 1];
      if (!quantifier || quantifier.type !== 'quantifier' || quantifier.targetStart !== openToken.start) return;
      if (!quantifierIsRepeated(quantifier)) return;
      var innerTokenCount = openToken.closeIndex - openIndex - 1;
      if (innerTokenCount > scanBudget) return;
      scanBudget -= innerTokenCount;

      var warningStart = openToken.start;
      var warningEnd = quantifier.end;
      var hasNestedAmbiguity = false;
      var alternatives = [[]];
      var i;
      var token;

      for (i = openIndex + 1; i < openToken.closeIndex; i += 1) {
        token = tokens[i];
        if (token.type === 'alternation' && token.depth === openToken.depth + 1) {
          alternatives.push([]);
          continue;
        }
        alternatives[alternatives.length - 1].push(token);
        if (token.type === 'quantifier' && quantifierIsAmbiguous(token)) hasNestedAmbiguity = true;
      }

      if (hasNestedAmbiguity) addWarning('nested-quantifier', warningStart, warningEnd);

      var literalAlternatives = alternatives.map(literalAlternativeText);
      for (var a = 0; a < literalAlternatives.length; a += 1) {
        if (literalAlternatives[a] === null) continue;
        for (var b = a + 1; b < literalAlternatives.length; b += 1) {
          if (literalAlternatives[b] === null) continue;
          var first = literalAlternatives[a];
          var second = literalAlternatives[b];
          if (first === second || (first.length < second.length && second.indexOf(first) === 0) || (second.length < first.length && first.indexOf(second) === 0)) {
            addWarning('overlapping-alternation', warningStart, warningEnd);
          }
        }
      }
    });

    return { valid: true, tokens: tokens, warnings: warnings };
  }

  function parseTestCaseLines(input) {
    return String(input || '').split(/\r?\n/).map(function (line, index) {
      var text = line;
      var expected = 'match';
      if (!text) return null;
      if (text.charAt(0) === '+') {
        text = text.slice(1);
      } else if (text.charAt(0) === '-') {
        expected = 'no-match';
        text = text.slice(1);
      } else if (/^\s*$/.test(text)) {
        return null;
      }
      if ((line.charAt(0) === '+' || line.charAt(0) === '-') && text.charAt(0) === ' ') text = text.slice(1);
      if (!text) return null;
      return { text: text, expected: expected, line: index + 1 };
    }).filter(Boolean);
  }

  function evaluateTestCases(options) {
    var pattern = String(options.pattern || '');
    var flags = String(options.flags || '');
    var cases = options.cases || [];
    var compiled;
    var results;
    var passed = 0;

    if (pattern.length === 0) {
      return { valid: true, isEmpty: true, error: null, results: [], passed: 0, failed: 0 };
    }

    compiled = compileRegex(pattern, flags);
    if (!compiled.valid) {
      return { valid: false, isEmpty: false, error: compiled.error, results: [], passed: 0, failed: 0 };
    }

    results = cases.map(function (testCase) {
      var scanResult = scanRegex({
        pattern: pattern,
        flags: flags,
        text: testCase.text,
        maxMatches: 1,
      });
      var actual = scanResult.matches.length > 0 ? 'match' : 'no-match';
      var expected = testCase.expected === 'no-match' ? 'no-match' : 'match';
      var testPassed = actual === expected;
      if (testPassed) passed += 1;
      return {
        text: testCase.text,
        expected: expected,
        line: testCase.line || null,
        actual: actual,
        passed: testPassed,
        matchCount: scanResult.matches.length,
      };
    });

    return {
      valid: true,
      isEmpty: false,
      error: null,
      results: results,
      passed: passed,
      failed: results.length - passed,
    };
  }

  function csvCell(value) {
    if (value === undefined || value === null) return '';
    return '"' + String(value).replace(/"/g, '""') + '"';
  }

  function serializableMatch(match) {
    var groups = match.groups.map(function (group) {
      return {
        number: group.number,
        name: group.name,
        value: group.value === undefined ? null : group.value,
        index: group.index,
        end: group.end,
        length: group.length,
      };
    });
    var namedGroups = {};
    Object.keys(match.namedGroups || {}).forEach(function (name) {
      namedGroups[name] = match.namedGroups[name] === undefined ? null : match.namedGroups[name];
    });
    return {
      index: match.index,
      end: match.end,
      length: match.length,
      match: match.match,
      groups: groups,
      namedGroups: namedGroups,
    };
  }

  function serializeMatches(matches, format) {
    var list = (matches || []).map(serializableMatch);
    if (format === 'json') return JSON.stringify(list, null, 2);
    if (format === 'csv') {
      return ['index,end,length,match,groups'].concat(list.map(function (match) {
        return [
          csvCell(match.index),
          csvCell(match.end),
          csvCell(match.length),
          csvCell(match.match),
          csvCell(JSON.stringify(match.groups)),
        ].join(',');
      })).join('\n');
    }
    return list.map(function (match) { return match.match; }).join('\n');
  }

  function sanitizeStateFlags(flags) {
    var input = String(flags || '');
    var seen = {};
    var output = '';
    var i;
    var ch;
    for (i = 0; i < input.length; i += 1) {
      ch = input.charAt(i);
      if (FLAG_ORDER.indexOf(ch) !== -1) seen[ch] = true;
    }
    for (i = 0; i < FLAG_ORDER.length; i += 1) {
      ch = FLAG_ORDER.charAt(i);
      if (seen[ch]) output += ch;
    }
    return output;
  }

  function normalizeStateMode(mode) {
    return mode === 'replace' || mode === 'tests' ? mode : 'match';
  }

  function encodeState(state) {
    var flags = sanitizeStateFlags(state.flags);
    var mode = normalizeStateMode(state.mode);
    var pairs = [
      'p=' + encodeURIComponent(String(state.pattern || '')),
      'f=' + encodeURIComponent(flags),
      't=' + encodeURIComponent(String(state.text || '')),
      'm=' + encodeURIComponent(mode),
      'r=' + encodeURIComponent(String(state.replacement || '')),
      'c=' + encodeURIComponent(String(state.cases || '')),
    ];
    return '#cfg=' + pairs.join('&');
  }

  function decodeState(hash) {
    var state = {
      pattern: '',
      flags: '',
      text: '',
      mode: 'match',
      replacement: '',
      cases: '',
    };
    var match = String(hash || '').match(/#cfg=(.*)/);
    if (!match) return state;

    // State is plain key/value data rather than JSON so multiline test strings
    // stay readable in the URL and old links remain forward-compatible.
    match[1].split('&').forEach(function (pair) {
      var separator = pair.indexOf('=');
      if (separator === -1) return;
      var key = pair.slice(0, separator);
      var value;
      try {
        value = decodeURIComponent(pair.slice(separator + 1).replace(/\+/g, '%20'));
      } catch (e) {
        return;
      }
      if (key === 'p') state.pattern = value;
      if (key === 'f') state.flags = sanitizeStateFlags(value);
      if (key === 't') state.text = value;
      if (key === 'm') state.mode = normalizeStateMode(value);
      if (key === 'r') state.replacement = value;
      if (key === 'c') state.cases = value;
    });
    return state;
  }

  var core = {
    compile: compileRegex,
    scan: scanRegex,
    replace: replaceRegex,
    tokenizePattern: tokenizePattern,
    analyzePatternSafety: analyzePatternSafety,
    evaluateTestCases: evaluateTestCases,
    serializeMatches: serializeMatches,
    parseTestCaseLines: parseTestCaseLines,
    encodeState: encodeState,
    decodeState: decodeState,
  };

  if (typeof globalThis !== 'undefined') globalThis.StackPracticesRegex = core;
  if (typeof document === 'undefined') return;

  var root = document.getElementById('rt-root');
  if (!root) return;

  var i18nEl = document.getElementById('rt-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var el = {
    pattern: document.getElementById('rt-pattern'),
    patternFlags: document.getElementById('rt-pattern-flags'),
    testInput: document.getElementById('rt-test-input'),
    highlight: document.getElementById('rt-highlight'),
    highlightNote: document.getElementById('rt-highlight-note'),
    status: document.getElementById('rt-status'),
    matchCount: document.getElementById('rt-match-count'),
    matchesWrap: document.getElementById('rt-matches-wrap'),
    matchesBody: document.getElementById('rt-matches-body'),
    matchesEmpty: document.getElementById('rt-matches-empty'),
    replacementRow: document.getElementById('rt-replacement-row'),
    replacement: document.getElementById('rt-replacement-input'),
    replacePanel: document.getElementById('rt-replace-panel'),
    replaceOutput: document.getElementById('rt-replace-output'),
    copyLink: document.getElementById('rt-copy-link'),
    copyOutput: document.getElementById('rt-copy-output'),
    copyJson: document.getElementById('rt-copy-json'),
    copyCsv: document.getElementById('rt-copy-csv'),
    copyText: document.getElementById('rt-copy-text'),
    feedback: document.getElementById('rt-feedback'),
    fileInput: document.getElementById('rt-file-input'),
    fileNote: document.getElementById('rt-file-note'),
    sampleInputWrap: document.getElementById('rt-sample-input-wrap'),
    testcasesWrap: document.getElementById('rt-testcases-wrap'),
    testcasesInput: document.getElementById('rt-testcases-input'),
    matchesSection: document.getElementById('rt-matches-section'),
    testsPanel: document.getElementById('rt-tests-panel'),
    testsSummary: document.getElementById('rt-tests-summary'),
    testsBody: document.getElementById('rt-tests-body'),
    patternWarnings: document.getElementById('rt-pattern-warnings'),
    patternWarningsList: document.getElementById('rt-pattern-warnings-list'),
    explanationList: document.getElementById('rt-explanation-list'),
    explanationNote: document.getElementById('rt-explanation-note'),
    executionMeta: document.getElementById('rt-execution-meta'),
  };

  var flagInputs = root.querySelectorAll('[data-flag]');
  var modeInputs = root.querySelectorAll('input[name="rt-mode"]');
  var runSequence = 0;
  var debounceTimer = null;
  var activeWorker = null;
  var activeTimer = null;
  var activeGeneration = 0;
  var activeTimedOut = false;
  var workerObjectUrl = null;
  var latestMatches = [];
  var FILE_INPUT_LIMIT = 50000;

  function regexWorkerSource() {
    return [
      'var DEFAULT_MAX_MATCHES = 500;',
      'var FLAG_ORDER = "gimsuyd";',
      normalizeFlags.toString(),
      compileRegex.toString(),
      extractCaptureGroupNames.toString(),
      advanceStringIndex.toString(),
      formatMatch.toString(),
      scanRegex.toString(),
      replaceRegex.toString(),
      evaluateTestCases.toString(),
      'self.onmessage = function (event) {',
      '  var payload = event.data;',
      '  try {',
      '    var started = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();',
      '    var result = payload.mode === "replace" ? replaceRegex(payload) : payload.mode === "tests" ? evaluateTestCases(payload) : scanRegex(payload);',
      '    var finished = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();',
      '    result.durationMs = Math.max(0, Math.round((finished - started) * 10) / 10);',
      '    self.postMessage({ id: payload.id, result: result });',
      '  } catch (e) {',
      '    self.postMessage({ id: payload.id, result: { valid: false, error: e && e.message ? e.message : "Regex execution failed.", matches: [] } });',
      '  }',
      '};',
    ].join('\n');
  }

  function getWorkerObjectUrl() {
    if (workerObjectUrl) return workerObjectUrl;
    var blob = new Blob([regexWorkerSource()], { type: 'application/javascript' });
    workerObjectUrl = URL.createObjectURL(blob);
    return workerObjectUrl;
  }

  function stopActiveWorker() {
    if (activeTimer) clearTimeout(activeTimer);
    activeTimer = null;
    if (activeWorker) activeWorker.terminate();
    activeWorker = null;
    activeTimedOut = false;
  }

  function flash(msg) {
    el.feedback.textContent = msg;
    clearTimeout(el.feedback._timer);
    el.feedback._timer = setTimeout(function () { el.feedback.textContent = ''; }, 2400);
  }

  function legacyCopy(text, doneMsg) {
    var copied = false;
    var ta = document.createElement('textarea');
    ta.value = text;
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
        function () { legacyCopy(text, doneMsg); }
      );
    } else {
      legacyCopy(text, doneMsg);
    }
  }

  function selectedFlags() {
    var flags = '';
    for (var i = 0; i < flagInputs.length; i += 1) {
      if (flagInputs[i].checked) flags += flagInputs[i].getAttribute('data-flag');
    }
    return sanitizeStateFlags(flags);
  }

  function selectedMode() {
    for (var i = 0; i < modeInputs.length; i += 1) {
      if (modeInputs[i].checked) return normalizeStateMode(modeInputs[i].value);
    }
    return 'match';
  }

  function currentState() {
    return {
      pattern: el.pattern.value,
      flags: selectedFlags(),
      text: el.testInput.value,
      mode: selectedMode(),
      replacement: el.replacement.value,
      cases: el.testcasesInput ? el.testcasesInput.value : '',
    };
  }

  function writeHash() {
    var hash = encodeState(currentState());
    try {
      if (location.hash !== hash) history.replaceState(null, '', hash);
    } catch (e) {
      // Sharing state is useful, but regex evaluation must still work if the
      // browser refuses an unusually long URL.
    }
  }

  function setFlags(flags) {
    for (var i = 0; i < flagInputs.length; i += 1) {
      flagInputs[i].checked = flags.indexOf(flagInputs[i].getAttribute('data-flag')) !== -1;
    }
  }

  function setMode(mode) {
    for (var i = 0; i < modeInputs.length; i += 1) {
      modeInputs[i].checked = modeInputs[i].value === mode;
    }
  }

  function applyHashState() {
    if (location.hash.indexOf('#cfg=') === 0) {
      var state = decodeState(location.hash);
      el.pattern.value = state.pattern;
      setFlags(state.flags);
      el.testInput.value = state.text;
      setMode(state.mode);
      el.replacement.value = state.replacement;
      if (el.testcasesInput) el.testcasesInput.value = state.cases || '';
    }
    scheduleRun(0);
  }

  function setStatus(kind, message) {
    el.status.hidden = !message;
    el.status.textContent = message || '';
    el.status.className = 'mt-3 rounded-lg border px-3 py-2 text-sm';
    if (!message) return;
    if (kind === 'error') {
      el.status.className += ' border-red-200 bg-red-50 text-red-800';
    } else if (kind === 'warning') {
      el.status.className += ' border-amber-200 bg-amber-50 text-amber-900';
    } else {
      el.status.className += ' border-emerald-200 bg-emerald-50 text-emerald-800';
    }
  }

  function clearOutput() {
    el.highlight.textContent = '';
    el.highlightNote.textContent = '';
    el.matchesBody.textContent = '';
    el.matchesEmpty.hidden = false;
    el.matchesWrap.hidden = true;
    el.matchCount.textContent = '0';
    el.replaceOutput.textContent = '';
    if (el.testsBody) el.testsBody.textContent = '';
    if (el.testsSummary) el.testsSummary.textContent = '';
    if (el.executionMeta) el.executionMeta.textContent = '';
    latestMatches = [];
  }

  function collectPositions(text, matches) {
    var positions = { 0: true };
    positions[text.length] = true;
    matches.forEach(function (match) {
      positions[match.index] = true;
      positions[match.end] = true;
      match.groups.forEach(function (group) {
        if (group.index !== null && group.end !== null && group.index !== group.end) {
          positions[group.index] = true;
          positions[group.end] = true;
        }
      });
    });
    return Object.keys(positions).map(function (value) { return Number(value); }).sort(function (a, b) { return a - b; });
  }

  function matchAtPosition(matches, position) {
    for (var i = 0; i < matches.length; i += 1) {
      if (matches[i].index <= position && position < matches[i].end) return matches[i];
    }
    return null;
  }

  function innermostGroupAtPosition(match, position) {
    if (!match) return null;
    var best = null;
    match.groups.forEach(function (group) {
      if (group.index === null || group.end === null) return;
      if (group.index <= position && position < group.end) {
        if (!best || (group.end - group.index) < (best.end - best.index)) best = group;
      }
    });
    return best;
  }

  function renderHighlight(text, matches) {
    var maxChars = 20000;
    var visibleText = text.length > maxChars ? text.slice(0, maxChars) : text;
    var positions = collectPositions(visibleText, matches);
    var i;
    var start;
    var end;
    var chunk;
    var match;
    var group;
    var span;

    el.highlight.textContent = '';
    if (!visibleText) {
      el.highlightNote.textContent = '';
      return;
    }

    for (i = 0; i < positions.length - 1; i += 1) {
      start = positions[i];
      end = positions[i + 1];
      if (start >= visibleText.length) break;
      end = Math.min(end, visibleText.length);
      if (end <= start) continue;
      chunk = visibleText.slice(start, end);
      match = matchAtPosition(matches, start);
      group = innermostGroupAtPosition(match, start);
      span = document.createElement('span');
      span.textContent = chunk;
      if (group) {
        span.className = 'rounded-sm bg-sky-200 px-0.5 text-slate-950';
        span.title = (group.name ? group.name : 'Group ' + group.number);
      } else if (match) {
        span.className = 'rounded-sm bg-amber-200 px-0.5 text-slate-950';
        span.title = 'Match';
      }
      el.highlight.appendChild(span);
    }

    el.highlightNote.textContent = text.length > maxChars ? t.highlightTruncated : '';
  }

  function groupSummary(groups) {
    if (!groups.length) return '—';
    return groups.map(function (group) {
      var label = group.name ? group.name + ' (' + group.number + ')' : String(group.number);
      var value = group.value === undefined ? 'undefined' : '"' + group.value + '"';
      var position = group.index === null ? '' : ' @' + group.index + '–' + group.end;
      return label + '=' + value + position;
    }).join('\n');
  }

  function renderMatches(matches, truncated) {
    el.matchesBody.textContent = '';
    el.matchCount.textContent = String(matches.length) + (truncated ? '+' : '');
    el.matchesEmpty.hidden = matches.length > 0;
    el.matchesWrap.hidden = matches.length === 0;

    matches.forEach(function (match, index) {
      var row = document.createElement('tr');
      row.className = index % 2 === 0 ? 'bg-white' : 'bg-slate-50';

      var number = document.createElement('td');
      number.className = 'px-3 py-2 text-slate-500';
      number.textContent = String(index + 1);

      var value = document.createElement('td');
      value.className = 'max-w-64 break-all px-3 py-2 font-mono text-slate-950';
      value.textContent = match.match === '' ? '(empty string)' : match.match;

      var position = document.createElement('td');
      position.className = 'whitespace-nowrap px-3 py-2 font-mono text-slate-700';
      position.textContent = match.index + '–' + match.end;

      var length = document.createElement('td');
      length.className = 'px-3 py-2 font-mono text-slate-700';
      length.textContent = String(match.length);

      var groups = document.createElement('td');
      groups.className = 'max-w-96 whitespace-pre-line break-all px-3 py-2 font-mono text-xs text-slate-700';
      groups.textContent = groupSummary(match.groups);

      row.appendChild(number);
      row.appendChild(value);
      row.appendChild(position);
      row.appendChild(length);
      row.appendChild(groups);
      el.matchesBody.appendChild(row);
    });
  }

  function fillTemplate(template, values) {
    var output = String(template || '');
    Object.keys(values).forEach(function (key) {
      output = output.replace('{' + key + '}', String(values[key]));
    });
    return output;
  }

  function quantifierDescription(token) {
    var text;
    if (token.min === 0 && token.max === 1) {
      text = t.quantifierOptional;
    } else if (token.max === token.min) {
      text = fillTemplate(t.quantifierExact, { n: token.min });
    } else if (token.max === null) {
      text = fillTemplate(t.quantifierAtLeast, { n: token.min });
    } else {
      text = fillTemplate(t.quantifierBetween, { min: token.min, max: token.max });
    }
    if (token.targetRaw) {
      var target = token.targetRaw.length > 48 ? token.targetRaw.slice(0, 47) + '…' : token.targetRaw;
      text += ' ' + fillTemplate(t.quantifierAppliedTo, { target: target });
    }
    return text + (token.lazy ? ' ' + t.lazySuffix : '');
  }

  function describeToken(token) {
    if (token.type === 'literal') return t.tokenLiteral;
    if (token.type === 'dot') return t.tokenDot;
    if (token.type === 'class') return token.negated ? t.tokenClassNegated : t.tokenClass;
    if (token.type === 'anchor') return token.anchor === '^' ? t.tokenAnchorStart : t.tokenAnchorEnd;
    if (token.type === 'alternation') return t.tokenAlternation;
    if (token.type === 'quantifier') return quantifierDescription(token);
    if (token.type === 'groupClose') return t.tokenGroupClose;
    if (token.type === 'groupOpen') {
      if (token.groupType === 'capture') return fillTemplate(t.tokenGroupCapture, { n: token.number });
      if (token.groupType === 'namedCapture') return fillTemplate(t.tokenGroupNamedCapture, { n: token.number, name: token.name });
      if (token.groupType === 'nonCapture') return t.tokenGroupNonCapture;
      if (token.groupType === 'lookahead') return t.tokenGroupLookahead;
      if (token.groupType === 'negativeLookahead') return t.tokenGroupNegativeLookahead;
      if (token.groupType === 'lookbehind') return t.tokenGroupLookbehind;
      if (token.groupType === 'negativeLookbehind') return t.tokenGroupNegativeLookbehind;
      return t.tokenGroupUnknown;
    }
    if (token.type === 'escape') {
      if (token.escapeType === 'digit') return t.tokenEscapeDigit;
      if (token.escapeType === 'notDigit') return t.tokenEscapeNotDigit;
      if (token.escapeType === 'word') return t.tokenEscapeWord;
      if (token.escapeType === 'notWord') return t.tokenEscapeNotWord;
      if (token.escapeType === 'whitespace') return t.tokenEscapeWhitespace;
      if (token.escapeType === 'notWhitespace') return t.tokenEscapeNotWhitespace;
      if (token.escapeType === 'wordBoundary') return t.tokenWordBoundary;
      if (token.escapeType === 'notWordBoundary') return t.tokenNotWordBoundary;
      if (token.escapeType === 'backreference') return t.tokenBackreference;
      if (token.escapeType === 'namedBackreference') return fillTemplate(t.tokenNamedBackreference, { name: token.name || '' });
      if (token.escapeType === 'unicodeProperty') return t.tokenUnicodeProperty;
      if (token.escapeType === 'escapedCharacter') return t.tokenEscapedCharacter;
      return t.tokenEscapedLiteral;
    }
    return t.tokenUnknown;
  }

  function renderPatternWarnings(pattern, warnings) {
    if (!el.patternWarnings || !el.patternWarningsList) return;
    el.patternWarningsList.textContent = '';
    el.patternWarnings.hidden = warnings.length === 0;
    warnings.forEach(function (warning) {
      var item = document.createElement('li');
      var message = warning.code === 'nested-quantifier' ? t.redosNested : t.redosOverlap;
      var code = document.createElement('code');
      code.className = 'rounded bg-amber-100 px-1 font-mono text-xs';
      code.textContent = pattern.slice(warning.start, warning.end);
      item.appendChild(document.createTextNode(message + ' '));
      item.appendChild(code);
      el.patternWarningsList.appendChild(item);
    });
  }

  function renderExplanation(tokens) {
    if (!el.explanationList) return;
    var maxTokens = 80;
    el.explanationList.textContent = '';
    if (!tokens.length) {
      if (el.explanationNote) el.explanationNote.textContent = t.explanationEmpty;
      return;
    }

    tokens.slice(0, maxTokens).forEach(function (token) {
      var item = document.createElement('li');
      var code = document.createElement('code');
      var description = document.createElement('span');
      item.className = 'flex items-start gap-3 rounded-lg px-2 py-1.5 odd:bg-slate-50';
      item.style.paddingLeft = (8 + token.depth * 14) + 'px';
      code.className = 'shrink-0 rounded bg-slate-950 px-1.5 py-0.5 font-mono text-xs text-slate-50';
      code.textContent = token.raw;
      description.className = 'min-w-0 text-sm leading-5 text-slate-600';
      description.textContent = describeToken(token);
      item.appendChild(code);
      item.appendChild(description);
      el.explanationList.appendChild(item);
    });

    if (el.explanationNote) {
      el.explanationNote.textContent = tokens.length > maxTokens ? fillTemplate(t.explanationTruncated, { n: maxTokens }) : '';
    }
  }

  function renderPatternAnalysis(pattern) {
    if (!pattern) {
      renderPatternWarnings(pattern, []);
      renderExplanation([]);
      return;
    }
    var analysis = analyzePatternSafety(pattern);
    renderPatternWarnings(pattern, analysis.warnings);
    renderExplanation(analysis.tokens);
  }

  function renderExecutionMeta(result) {
    if (!el.executionMeta) return;
    if (typeof result.durationMs !== 'number') {
      el.executionMeta.textContent = '';
      return;
    }
    el.executionMeta.textContent = fillTemplate(t.executionTime, { ms: result.durationMs });
  }

  function localizedExpectation(value) {
    return value === 'no-match' ? t.expectNoMatch : t.expectMatch;
  }

  function renderTests(results) {
    if (!el.testsBody || !el.testsSummary) return;
    el.testsBody.textContent = '';
    results.forEach(function (testCase, index) {
      var row = document.createElement('tr');
      row.className = index % 2 === 0 ? 'bg-white' : 'bg-slate-50';
      [
        String(index + 1),
        testCase.text,
        localizedExpectation(testCase.expected),
        localizedExpectation(testCase.actual),
        testCase.passed ? t.testPass : t.testFail,
      ].forEach(function (value, cellIndex) {
        var cell = document.createElement('td');
        cell.className = cellIndex === 1 ? 'max-w-96 break-all px-3 py-2 font-mono text-slate-950' : 'whitespace-nowrap px-3 py-2 text-sm text-slate-700';
        if (cellIndex === 4) cell.className += testCase.passed ? ' font-semibold text-emerald-700' : ' font-semibold text-red-700';
        cell.textContent = value;
        row.appendChild(cell);
      });
      el.testsBody.appendChild(row);
    });
  }

  function updateModeVisibility() {
    var mode = selectedMode();
    var replace = mode === 'replace';
    var tests = mode === 'tests';
    el.replacementRow.hidden = !replace;
    el.replacePanel.hidden = !replace;
    if (el.sampleInputWrap) el.sampleInputWrap.hidden = tests;
    if (el.testcasesWrap) el.testcasesWrap.hidden = !tests;
    if (el.matchesSection) el.matchesSection.hidden = mode !== 'match';
    if (el.testsPanel) el.testsPanel.hidden = !tests;
    if (el.patternFlags) el.patternFlags.textContent = '/' + selectedFlags();
  }

  function renderResult(result, mode) {
    clearOutput();
    updateModeVisibility();

    if (!result.valid) {
      setStatus('error', result.error);
      return;
    }

    if (result.isEmpty) {
      setStatus('warning', t.emptyPattern);
      renderExecutionMeta(result);
      return;
    }

    renderExecutionMeta(result);

    if (mode === 'replace') {
      var replacementCount = String(result.replacementCount) + (result.replacementCountTruncated ? '+' : '');
      setStatus('success', t.replaceDone.replace('{n}', replacementCount));
      el.replaceOutput.textContent = result.result;
      return;
    }

    if (mode === 'tests') {
      if (!result.results.length) {
        setStatus('warning', t.testCasesEmpty);
        return;
      }
      var testMessage = fillTemplate(t.testsDone, { passed: result.passed, failed: result.failed });
      setStatus(result.failed ? 'warning' : 'success', testMessage);
      el.testsSummary.textContent = testMessage;
      renderTests(result.results);
      return;
    }

    latestMatches = result.matches;
    if (result.matches.length === 0) {
      setStatus('warning', t.noMatches);
      renderHighlight(el.testInput.value, []);
      return;
    }

    setStatus('success', t.matchesFound.replace('{n}', String(result.matches.length)) + (result.truncated ? ' ' + t.moreMatches : ''));
    renderHighlight(el.testInput.value, result.matches);
    renderMatches(result.matches, result.truncated);
  }

  function renderError(message) {
    clearOutput();
    setStatus('error', message);
  }

  function runWithWorker(payload, done) {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      done({ valid: false, error: t.workerUnsupported, matches: [] });
      return;
    }

    var worker;
    try {
      worker = new Worker(getWorkerObjectUrl());
    } catch (e) {
      done({ valid: false, error: t.workerUnsupported, matches: [] });
      return;
    }

    activeGeneration += 1;
    activeTimedOut = false;
    var generation = activeGeneration;
    activeWorker = worker;
    activeTimer = setTimeout(function () {
      // The regex engine cannot be interrupted once it is inside a catastrophic
      // backtracking loop. Terminating the whole worker is the only reliable
      // browser-level timeout, and it keeps the page responsive.
      activeTimedOut = true;
      if (activeWorker) activeWorker.terminate();
      activeWorker = null;
      if (activeTimer) clearTimeout(activeTimer);
      activeTimer = null;
      done({ timeout: true });
    }, WORKER_TIMEOUT_MS);

    worker.onmessage = function (event) {
      if (!event.data || event.data.id !== payload.id) return;
      if (generation !== activeGeneration) return;
      var timedOut = activeTimedOut;
      stopActiveWorker();
      if (timedOut) return;
      done(event.data.result);
    };
    worker.onerror = function () {
      if (generation !== activeGeneration) return;
      var timedOut = activeTimedOut;
      stopActiveWorker();
      if (timedOut) return;
      done({ valid: false, error: t.workerUnsupported, matches: [] });
    };
    worker.postMessage(payload);
  }

  function runNow() {
    var state = currentState();
    var id = ++runSequence;
    writeHash();
    updateModeVisibility();
    setStatus(null, '');
    el.matchCount.textContent = '…';
    renderPatternAnalysis(state.pattern);

    stopActiveWorker();
    runWithWorker({
      id: id,
      pattern: state.pattern,
      flags: state.flags,
      text: state.text,
      replacement: state.replacement,
      cases: parseTestCaseLines(state.cases),
      mode: state.mode,
      maxMatches: DEFAULT_MAX_MATCHES,
    }, function (result) {
      if (id !== runSequence) return;
      if (result && result.timeout) {
        renderError(t.timeoutMessage);
        return;
      }
      renderResult(result, state.mode);
    });
  }

  function scheduleRun(delay) {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runNow, delay === undefined ? 180 : delay);
  }

  function decodeAndRun() {
    applyHashState();
  }

  el.pattern.addEventListener('input', function () { scheduleRun(); });
  el.testInput.addEventListener('input', function () { scheduleRun(); });
  el.replacement.addEventListener('input', function () { scheduleRun(); });
  if (el.testcasesInput) el.testcasesInput.addEventListener('input', function () { scheduleRun(); });

  for (var i = 0; i < flagInputs.length; i += 1) {
    flagInputs[i].addEventListener('change', function () { scheduleRun(0); });
  }
  for (i = 0; i < modeInputs.length; i += 1) {
    modeInputs[i].addEventListener('change', function () { scheduleRun(0); });
  }

  el.copyLink.addEventListener('click', function () {
    copyText(location.href, t.copied);
  });
  el.copyOutput.addEventListener('click', function () {
    if (el.replaceOutput.textContent) copyText(el.replaceOutput.textContent, t.copied);
  });

  function copySerializedMatches(format) {
    if (!latestMatches.length) {
      flash(t.noMatchesToCopy);
      return;
    }
    copyText(serializeMatches(latestMatches, format), t.copied);
  }
  if (el.copyJson) el.copyJson.addEventListener('click', function () { copySerializedMatches('json'); });
  if (el.copyCsv) el.copyCsv.addEventListener('click', function () { copySerializedMatches('csv'); });
  if (el.copyText) el.copyText.addEventListener('click', function () { copySerializedMatches('text'); });

  if (el.fileInput) {
    el.fileInput.addEventListener('change', function () {
      var file = el.fileInput.files && el.fileInput.files[0];
      if (!file) return;
      var truncated = file.size > FILE_INPUT_LIMIT;
      var reader = new FileReader();
      reader.onload = function () {
        el.testInput.value = String(reader.result || '');
        if (el.fileNote) {
          var numberLocale = document.documentElement.lang === 'es' ? 'es-ES' : 'en-US';
          el.fileNote.textContent = truncated ? fillTemplate(t.fileTruncated, { n: FILE_INPUT_LIMIT.toLocaleString(numberLocale) }) : t.fileLoaded;
        }
        scheduleRun(0);
      };
      reader.onerror = function () {
        if (el.fileNote) el.fileNote.textContent = t.fileError;
      };
      reader.readAsText(file.slice(0, FILE_INPUT_LIMIT));
      el.fileInput.value = '';
    });
  }

  var patternButtons = document.querySelectorAll('[data-load-pattern]');
  for (i = 0; i < patternButtons.length; i += 1) {
    patternButtons[i].addEventListener('click', function () {
      var button = this;
      el.pattern.value = button.getAttribute('data-pattern') || '';
      setFlags(button.getAttribute('data-flags') || 'g');
      el.testInput.value = button.getAttribute('data-sample') || '';
      setMode('match');
      el.replacement.value = '';
      scheduleRun(0);
      el.pattern.focus();
    });
  }

  window.addEventListener('hashchange', decodeAndRun);
  applyHashState();
})();
