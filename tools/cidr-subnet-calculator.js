/* CIDR/Subnet Calculator — network analysis, splitting, VLSM planning and CIDR list optimization. */
(function () {
  'use strict';

  var root = document.getElementById('cidr-root');
  if (!root) return;
  var i18nEl = document.getElementById('cidr-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }
  function tr(key, vars) {
    var s = t[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  var els = {
    input: document.getElementById('cidr-input'),
    error: document.getElementById('cidr-error'),
    outCidr: document.getElementById('cidr-out-cidr'),
    outNetwork: document.getElementById('cidr-out-network'),
    outNetmask: document.getElementById('cidr-out-netmask'),
    outWildcard: document.getElementById('cidr-out-wildcard'),
    outBroadcast: document.getElementById('cidr-out-broadcast'),
    outFirst: document.getElementById('cidr-out-first'),
    outLast: document.getElementById('cidr-out-last'),
    outTotal: document.getElementById('cidr-out-total'),
    outUsable: document.getElementById('cidr-out-usable'),
    outScope: document.getElementById('cidr-out-scope'),
    warnings: document.getElementById('cidr-warnings'),
    binary: document.getElementById('cidr-binary'),
    rangeResults: document.getElementById('cidr-range-results'),
    examples: document.getElementById('cidr-examples'),
    splitMode: document.getElementById('cidr-split-mode'),
    splitCount: document.getElementById('cidr-split-count'),
    splitHosts: document.getElementById('cidr-split-hosts'),
    splitCountField: document.getElementById('cidr-split-count-field'),
    splitHostsField: document.getElementById('cidr-split-hosts-field'),
    splitResults: document.getElementById('cidr-split-results'),
    vlsmBase: document.getElementById('cidr-vlsm-base'),
    vlsmRequirements: document.getElementById('cidr-vlsm-requirements'),
    useCurrent: document.getElementById('cidr-use-current'),
    vlsmResults: document.getElementById('cidr-vlsm-results'),
    listInput: document.getElementById('cidr-list-input'),
    listResults: document.getElementById('cidr-list-results'),
    copyCidr: document.getElementById('cidr-copy-cidr'),
    copyExamples: document.getElementById('cidr-copy-examples'),
    copyOptimized: document.getElementById('cidr-copy-optimized'),
    share: document.getElementById('cidr-share'),
    feedback: document.getElementById('cidr-feedback'),
  };
  if (!els.input) return;

  var state = {
    input: '192.168.1.10/24',
    splitMode: 'count',
    splitCount: '4',
    splitHosts: '50',
    vlsmBase: '10.0.0.0/16',
    vlsmRequirements: '500, 200, 50, 25, 2',
    listInput: '10.0.0.0/24\n10.0.1.0/24\n10.0.0.0/25\n10.0.2.0/24',
  };
  var updating = false;
  var lastExamplesText = '';
  var lastOptimizedText = '';
  var lastCidrCopyText = '';

  function bitsFor(version) { return version === 4 ? 32 : 128; }
  function pow2(exp) { return 1n << BigInt(exp); }
  function maxValue(bits) { return pow2(bits) - 1n; }
  function maskFor(prefix, bits) { return maxValue(bits) ^ (pow2(bits - prefix) - 1n); }
  function formatBigInt(value) {
    return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function floorLog2(value) {
    var out = 0;
    while (pow2(out + 1) <= value) out++;
    return out;
  }
  function ceilLog2(value) {
    var floor = floorLog2(value);
    return pow2(floor) === value ? floor : floor + 1;
  }
  function nextPow2(value) { return pow2(ceilLog2(value)); }
  function trailingZeros(value, bits) {
    if (value === 0n) return bits;
    var count = 0;
    while (count < bits && ((value >> BigInt(count)) & 1n) === 0n) count++;
    return count;
  }

  function parseIPv4(raw) {
    var s = String(raw || '').trim();
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(s)) return null;
    var parts = s.split('.');
    var value = 0n;
    for (var i = 0; i < 4; i++) {
      if (parts[i].length > 1 && parts[i][0] === '0') return null;
      var n = Number(parts[i]);
      if (n > 255) return null;
      value = (value << 8n) | BigInt(n);
    }
    return { version: 4, value: value };
  }

  function parseIpv6Side(part) {
    if (!part) return [];
    var pieces = part.split(':');
    var out = [];
    for (var i = 0; i < pieces.length; i++) {
      var piece = pieces[i];
      if (!piece) return null;
      if (piece.indexOf('.') !== -1) {
        if (i !== pieces.length - 1) return null;
        var v4 = parseIPv4(piece);
        if (!v4) return null;
        out.push(Number((v4.value >> 16n) & 0xffffn));
        out.push(Number(v4.value & 0xffffn));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) return null;
        out.push(parseInt(piece, 16));
      }
    }
    return out;
  }

  function parseIPv6(raw) {
    var s = String(raw || '').trim().toLowerCase();
    if (!s || s.indexOf('%') !== -1 || (s.match(/::/g) || []).length > 1) return null;
    var groups;
    if (s.indexOf('::') !== -1) {
      var halves = s.split('::');
      var left = parseIpv6Side(halves[0]);
      var right = parseIpv6Side(halves[1]);
      if (left === null || right === null) return null;
      var missing = 8 - left.length - right.length;
      if (missing < 1) return null;
      groups = left.concat(new Array(missing).fill(0), right);
    } else {
      groups = parseIpv6Side(s);
      if (groups === null || groups.length !== 8) return null;
    }
    var value = 0n;
    for (var i = 0; i < 8; i++) value = (value << 16n) | BigInt(groups[i]);
    return { version: 6, value: value };
  }

  function parseIp(raw) {
    var s = String(raw || '').trim();
    if (!s) return null;
    return s.indexOf(':') !== -1 ? parseIPv6(s) : parseIPv4(s);
  }

  function formatIPv4(value) {
    var out = [];
    for (var shift = 24; shift >= 0; shift -= 8) out.push(String((value >> BigInt(shift)) & 0xffn));
    return out.join('.');
  }

  function formatIPv6(value) {
    var groups = [];
    for (var i = 7; i >= 0; i--) groups.push(((value >> BigInt(i * 16)) & 0xffffn).toString(16));
    var bestStart = -1;
    var bestLen = 0;
    var curStart = -1;
    var curLen = 0;
    for (var g = 0; g < 8; g++) {
      if (groups[g] === '0') {
        if (curStart === -1) { curStart = g; curLen = 1; } else curLen++;
      } else {
        if (curLen >= 2 && curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
        curStart = -1;
        curLen = 0;
      }
    }
    if (curLen >= 2 && curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
    if (bestStart === -1) return groups.join(':');
    var left = groups.slice(0, bestStart).join(':');
    var right = groups.slice(bestStart + bestLen).join(':');
    return left + '::' + right;
  }

  function formatIp(version, value) { return version === 4 ? formatIPv4(value) : formatIPv6(value); }

  function parsePrefix(raw, bits) {
    var s = String(raw || '').trim();
    if (!/^\d{1,3}$/.test(s)) return null;
    var prefix = Number(s);
    return prefix >= 0 && prefix <= bits ? prefix : null;
  }

  function contiguousMaskPrefix(value, bits) {
    for (var prefix = 0; prefix <= bits; prefix++) {
      if (maskFor(prefix, bits) === value) return prefix;
    }
    return null;
  }

  function parseMaskToken(raw, version) {
    if (version !== 4) return null;
    var numericPrefix = parsePrefix(raw, 32);
    if (numericPrefix !== null) return { prefix: numericPrefix, wildcard: false };
    var mask = parseIPv4(raw);
    if (!mask) return null;
    var prefix = contiguousMaskPrefix(mask.value, 32);
    if (prefix !== null) return { prefix: prefix, wildcard: false };
    var inverse = maxValue(32) ^ mask.value;
    prefix = contiguousMaskPrefix(inverse, 32);
    return prefix !== null ? { prefix: prefix, wildcard: true } : null;
  }

  function makeNetwork(version, address, prefix) {
    var bits = bitsFor(version);
    var mask = maskFor(prefix, bits);
    var network = address & mask;
    var hostMask = maxValue(bits) ^ mask;
    var end = network | hostMask;
    var size = end - network + 1n;
    return {
      version: version,
      bits: bits,
      inputAddress: address,
      prefix: prefix,
      mask: mask,
      network: network,
      start: network,
      end: end,
      size: size,
      hostBitsSet: (address & hostMask) !== 0n,
    };
  }

  function parseSlashNetwork(token) {
    var parts = token.split('/');
    if (parts.length === 1) {
      var plainIp = parseIp(parts[0]);
      if (!plainIp) return { error: tr('invalidIp') };
      var hostNetwork = makeNetwork(plainIp.version, plainIp.value, bitsFor(plainIp.version));
      hostNetwork.assumedPrefix = true;
      return { network: hostNetwork };
    }
    if (parts.length !== 2 || !parts[0] || !parts[1]) return { error: tr('invalidInput') };
    var ip = parseIp(parts[0]);
    if (!ip) return { error: tr('invalidIp') };
    var prefix = parsePrefix(parts[1], bitsFor(ip.version));
    if (prefix === null) return { error: tr('invalidPrefix', { bits: bitsFor(ip.version) }) };
    return { network: makeNetwork(ip.version, ip.value, prefix) };
  }

  function rangeToCidrs(version, start, end) {
    var bits = bitsFor(version);
    var out = [];
    var current = start;
    while (current <= end && out.length < 300) {
      var remaining = end - current + 1n;
      var alignedBits = trailingZeros(current, bits);
      var sizeByAlignment = pow2(alignedBits);
      var size = sizeByAlignment;
      while (size > remaining) size >>= 1n;
      var exponent = floorLog2(size);
      out.push(makeNetwork(version, current, bits - exponent));
      current += size;
    }
    return out;
  }

  function parseInput(raw) {
    var s = String(raw || '').trim();
    if (!s) return { empty: true };
    if (s.indexOf('-') !== -1) {
      var rangeParts = s.split('-');
      if (rangeParts.length !== 2) return { error: tr('invalidRange') };
      var first = parseIp(rangeParts[0]);
      var last = parseIp(rangeParts[1]);
      if (!first || !last) return { error: tr('invalidRange') };
      if (first.version !== last.version) return { error: tr('mixedVersions') };
      if (first.value > last.value) return { error: tr('reversedRange') };
      return { range: { version: first.version, start: first.value, end: last.value, cidrs: rangeToCidrs(first.version, first.value, last.value) } };
    }
    var tokens = s.split(/\s+/);
    if (tokens.length === 1) return parseSlashNetwork(tokens[0]);
    if (tokens.length === 2) {
      var ip = parseIp(tokens[0]);
      if (!ip) return { error: tr('invalidIp') };
      if (ip.version !== 4) return { error: tr('ipv6NeedsPrefix') };
      var mask = parseMaskToken(tokens[1], ip.version);
      if (!mask) return { error: tr('invalidMask') };
      var maskedNetwork = makeNetwork(ip.version, ip.value, mask.prefix);
      maskedNetwork.wildcardMask = mask.wildcard;
      maskedNetwork.ambiguousMask = tokens[1] === '0.0.0.0' || tokens[1] === '255.255.255.255';
      return { network: maskedNetwork };
    }
    return { error: tr('invalidInput') };
  }

  function ipv4Scope(value) {
    function inNet(network, prefix) {
      var base = parseIPv4(network).value;
      var mask = maskFor(prefix, 32);
      return (value & mask) === (base & mask);
    }
    if (inNet('0.0.0.0', 8)) return 'scope_this_network';
    if (inNet('127.0.0.0', 8)) return 'scope_loopback';
    if (inNet('10.0.0.0', 8) || inNet('172.16.0.0', 12) || inNet('192.168.0.0', 16)) return 'scope_private';
    if (inNet('100.64.0.0', 10)) return 'scope_cgnat';
    if (inNet('169.254.0.0', 16)) return 'scope_linklocal';
    if (inNet('192.0.0.0', 24)) return 'scope_protocol';
    if (inNet('192.0.2.0', 24) || inNet('198.51.100.0', 24) || inNet('203.0.113.0', 24)) return 'scope_documentation';
    if (inNet('198.18.0.0', 15)) return 'scope_benchmark';
    if (inNet('224.0.0.0', 4)) return 'scope_multicast';
    if (inNet('240.0.0.0', 4) || value === maxValue(32)) return 'scope_reserved';
    return 'scope_public';
  }

  function ipv6Scope(value) {
    function inNet(network, prefix) {
      var base = parseIPv6(network).value;
      var mask = maskFor(prefix, 128);
      return (value & mask) === (base & mask);
    }
    if (value === 0n) return 'scope_unspecified';
    if (value === 1n) return 'scope_loopback';
    if (inNet('ff00::', 8)) return 'scope_multicast';
    if (inNet('fe80::', 10)) return 'scope_linklocal';
    if (inNet('fc00::', 7)) return 'scope_ula';
    if (inNet('100::', 64)) return 'scope_discard';
    if (inNet('2001:db8::', 32) || inNet('3fff::', 20)) return 'scope_documentation';
    if (inNet('::ffff:0.0.0.0', 96)) return 'scope_mapped';
    if (inNet('64:ff9b::', 96) || inNet('2001::', 32) || inNet('2002::', 16)) return 'scope_transition';
    return 'scope_global';
  }

  function usableInfo(info) {
    if (info.version === 6) {
      if (info.prefix <= 126) return { usable: info.size - 1n, first: info.start + 1n, last: info.end };
      if (info.prefix === 127) return { usable: 2n, first: info.start, last: info.end };
      return { usable: 1n, first: info.start, last: info.start };
    }
    if (info.prefix <= 30) return { usable: info.size - 2n, first: info.start + 1n, last: info.end - 1n };
    if (info.prefix === 31) return { usable: 2n, first: info.start, last: info.end };
    return { usable: 1n, first: info.start, last: info.start };
  }

  function networkWarnings(info) {
    var warnings = [];
    var scope = info.version === 4 ? ipv4Scope(info.inputAddress) : ipv6Scope(info.inputAddress);
    if (info.assumedPrefix) warnings.push({ severity: 'info', message: tr('warnAssumedPrefix', { prefix: info.prefix }) });
    if (info.ambiguousMask) warnings.push({ severity: 'info', message: tr('warnAmbiguousMask') });
    if (info.hostBitsSet) warnings.push({ severity: 'info', message: tr('warnHostBits') });
    if (info.version === 4) {
      if (info.prefix === 0) warnings.push({ severity: 'critical', message: tr('warnAllIPv4') });
      else if (info.prefix <= 7) warnings.push({ severity: 'high', message: tr('warnBroadIPv4') });
      if (scope === 'scope_this_network') warnings.push({ severity: 'medium', message: tr('warnThisNetwork') });
      if (scope === 'scope_protocol') warnings.push({ severity: 'info', message: tr('warnProtocolAssignments') });
      if (scope === 'scope_private') warnings.push({ severity: 'info', message: tr('warnPrivate') });
      if (scope === 'scope_loopback') warnings.push({ severity: 'info', message: tr('warnLoopback') });
      if (scope === 'scope_cgnat') warnings.push({ severity: 'info', message: tr('warnCgnat') });
      if (scope === 'scope_linklocal') warnings.push({ severity: 'info', message: tr('warnLinkLocal') });
      if (scope === 'scope_multicast') warnings.push({ severity: 'medium', message: tr('warnMulticast') });
      if (scope === 'scope_documentation') warnings.push({ severity: 'info', message: tr('warnDocumentation') });
      if (scope === 'scope_reserved') warnings.push({ severity: 'medium', message: tr('warnReserved') });
      if (info.prefix <= 30 && info.inputAddress === info.start) warnings.push({ severity: 'info', message: tr('warnNetworkAddress') });
      if (info.prefix <= 30 && info.inputAddress === info.end) warnings.push({ severity: 'medium', message: tr('warnBroadcastAddress') });
      if (info.prefix === 31) warnings.push({ severity: 'info', message: tr('warnSlash31') });
      if (info.prefix === 32) warnings.push({ severity: 'info', message: tr('warnSlash32') });
    } else {
      if (info.prefix === 0) warnings.push({ severity: 'critical', message: tr('warnAllIPv6') });
      else if (info.prefix <= 16) warnings.push({ severity: 'high', message: tr('warnBroadIPv6') });
      if (scope === 'scope_loopback') warnings.push({ severity: 'info', message: tr('warnLoopback') });
      if (scope === 'scope_linklocal') warnings.push({ severity: 'info', message: tr('warnLinkLocal') });
      if (scope === 'scope_multicast') warnings.push({ severity: 'medium', message: tr('warnMulticast') });
      if (scope === 'scope_documentation') warnings.push({ severity: 'info', message: tr('warnDocumentation') });
      if (scope === 'scope_discard') warnings.push({ severity: 'info', message: tr('warnDiscardOnly') });
      if (scope === 'scope_ula') warnings.push({ severity: 'info', message: tr('warnUla') });
      if (info.prefix <= 126 && info.inputAddress === info.start) warnings.push({ severity: 'info', message: tr('warnSubnetRouterAnycast') });
      if (info.prefix === 127) warnings.push({ severity: 'info', message: tr('warnSlash127') });
      if (info.prefix === 128) warnings.push({ severity: 'info', message: tr('warnSlash128') });
    }
    return warnings;
  }

  function clearChildren(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
  function div(className, text) {
    var el = document.createElement('div');
    el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function paragraph(className, text) {
    var el = document.createElement('p');
    el.className = className;
    el.textContent = text;
    return el;
  }
  function code(text) {
    var el = document.createElement('code');
    el.className = 'font-mono text-xs text-slate-800';
    el.textContent = text;
    return el;
  }
  function warningRow(warning) {
    var colors = {
      critical: 'border-red-300 bg-red-50 text-red-900',
      high: 'border-orange-300 bg-orange-50 text-orange-900',
      medium: 'border-amber-300 bg-amber-50 text-amber-900',
      info: 'border-sky-200 bg-sky-50 text-sky-900',
    };
    return paragraph('rounded-lg border px-3 py-2 text-sm ' + (colors[warning.severity] || colors.info), warning.message);
  }

  function setNeutralMain() {
    [els.outCidr, els.outNetwork, els.outNetmask, els.outWildcard, els.outBroadcast, els.outFirst, els.outLast, els.outTotal, els.outUsable, els.outScope].forEach(function (el) { el.textContent = '—'; });
    lastExamplesText = '';
    lastCidrCopyText = '';
    clearChildren(els.warnings);
    clearChildren(els.binary);
    clearChildren(els.rangeResults);
    clearChildren(els.examples);
    els.error.textContent = '';
    els.error.classList.add('hidden');
  }

  function showMainError(message) {
    setNeutralMain();
    els.error.textContent = message;
    els.error.classList.remove('hidden');
  }

  function cidrText(info) {
    return formatIp(info.version, info.network) + '/' + info.prefix;
  }

  function renderBinary(info) {
    clearChildren(els.binary);
    var bitsText = info.inputAddress.toString(2).padStart(info.bits, '0');
    var groupSize = info.version === 4 ? 8 : 16;
    var group = null;
    for (var i = 0; i < bitsText.length; i++) {
      if (i % groupSize === 0) {
        group = div('mb-1 flex flex-wrap gap-px font-mono text-[11px] leading-4');
        els.binary.appendChild(group);
      }
      var bit = document.createElement('span');
      bit.className = 'cidr-bit inline-block w-4 text-center ' + (i < info.prefix ? 'bg-brand-100 text-brand-900' : 'bg-slate-100 text-slate-600');
      bit.textContent = bitsText[i];
      group.appendChild(bit);
    }
    els.binary.appendChild(paragraph('mt-2 text-xs text-slate-500', tr('binaryLegend')));
  }

  function renderExamples(info) {
    clearChildren(els.examples);
    var cidr = cidrText(info);
    var examples = [];
    if (info.version === 4) {
      examples.push({ label: tr('exampleAws'), text: 'aws ec2 authorize-security-group-ingress --group-id sg-0123456789abcdef0 --protocol tcp --port 443 --cidr ' + cidr });
    }
    examples.push({ label: tr('exampleK8s'), text: 'ipBlock:\n  cidr: ' + cidr });
    examples.push({ label: tr('exampleNginx'), text: 'allow ' + cidr + ';\ndeny all;' });
    lastExamplesText = examples.map(function (item) { return item.label + '\n' + item.text; }).join('\n\n');
    examples.forEach(function (item) {
      var wrap = div('rounded-lg border border-slate-200 bg-slate-50 p-3');
      wrap.appendChild(paragraph('text-xs font-semibold uppercase tracking-wide text-slate-500', item.label));
      var pre = document.createElement('pre');
      pre.className = 'mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-xs text-slate-800';
      pre.textContent = item.text;
      wrap.appendChild(pre);
      els.examples.appendChild(wrap);
    });
  }

  function renderNetwork(info) {
    var usable = usableInfo(info);
    var scope = info.version === 4 ? ipv4Scope(info.inputAddress) : ipv6Scope(info.inputAddress);
    els.outCidr.textContent = cidrText(info);
    lastCidrCopyText = cidrText(info);
    els.outNetwork.textContent = formatIp(info.version, info.network);
    els.outNetmask.textContent = info.version === 4 ? formatIPv4(info.mask) : '/' + info.prefix;
    els.outWildcard.textContent = info.version === 4 ? formatIPv4(maxValue(32) ^ info.mask) : '—';
    els.outBroadcast.textContent = info.version === 4 ? formatIPv4(info.end) : tr('noBroadcast');
    els.outFirst.textContent = formatIp(info.version, usable.first);
    els.outLast.textContent = formatIp(info.version, usable.last);
    els.outTotal.textContent = formatBigInt(info.size);
    els.outUsable.textContent = formatBigInt(usable.usable);
    els.outScope.textContent = tr(scope);
    clearChildren(els.warnings);
    var warnings = networkWarnings(info);
    if (!warnings.length) els.warnings.appendChild(paragraph('text-sm text-slate-500', tr('analysisClean')));
    warnings.forEach(function (warning) { els.warnings.appendChild(warningRow(warning)); });
    clearChildren(els.rangeResults);
    renderBinary(info);
    renderExamples(info);
  }

  function renderRange(range) {
    setNeutralMain();
    els.error.classList.add('hidden');
    els.outCidr.textContent = tr('rangeLabel');
    els.outNetwork.textContent = formatIp(range.version, range.start);
    els.outBroadcast.textContent = formatIp(range.version, range.end);
    els.outTotal.textContent = formatBigInt(range.end - range.start + 1n);
    els.outFirst.textContent = formatIp(range.version, range.start);
    els.outLast.textContent = formatIp(range.version, range.end);
    clearChildren(els.rangeResults);
    els.rangeResults.appendChild(paragraph('text-sm font-medium text-slate-800', tr('rangeSummary', { count: range.cidrs.length })));
    lastCidrCopyText = range.cidrs.map(cidrText).join('\n');
    range.cidrs.slice(0, 32).forEach(function (network) {
      var row = div('cidr-range-row mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2');
      row.appendChild(code(cidrText(network)));
      els.rangeResults.appendChild(row);
    });
    if (range.cidrs.length > 32) els.rangeResults.appendChild(paragraph('mt-2 text-xs text-slate-500', tr('moreRows', { count: range.cidrs.length - 32 })));
  }

  function currentNetwork() {
    var parsed = parseInput(state.input);
    return parsed.network || null;
  }

  function renderMain() {
    var parsed = parseInput(state.input);
    if (parsed.empty) { setNeutralMain(); return null; }
    if (parsed.error) { showMainError(parsed.error); return null; }
    els.error.textContent = '';
    els.error.classList.add('hidden');
    if (parsed.range) { renderRange(parsed.range); return null; }
    clearChildren(els.rangeResults);
    renderNetwork(parsed.network);
    return parsed.network;
  }

  function blockSizeForHosts(version, hosts) {
    var h = BigInt(hosts);
    if (version === 4) return nextPow2(h + 2n);
    return nextPow2(h);
  }

  function resultTable(rows) {
    var wrap = div('mt-3 space-y-2');
    rows.forEach(function (rowText) {
      var row = div('cidr-result-row rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm');
      row.appendChild(code(rowText));
      wrap.appendChild(row);
    });
    return wrap;
  }

  function renderSplit(info) {
    clearChildren(els.splitResults);
    var countMode = state.splitMode === 'count';
    els.splitCountField.classList.toggle('hidden', !countMode);
    els.splitHostsField.classList.toggle('hidden', countMode);
    els.splitCount.disabled = !countMode;
    els.splitHosts.disabled = countMode;
    if (!info) {
      els.splitResults.appendChild(paragraph('text-sm text-slate-500', tr('splitNeedNetwork')));
      return;
    }
    var newPrefix;
    var subnetCount;
    if (state.splitMode === 'count') {
      var count = Number(state.splitCount);
      if (!Number.isInteger(count) || count < 1 || count > 1024) {
        els.splitResults.appendChild(paragraph('text-sm text-red-700', tr('invalidSplitCount')));
        return;
      }
      var extraBits = ceilLog2(BigInt(count));
      newPrefix = info.prefix + extraBits;
      subnetCount = pow2(extraBits);
      if (newPrefix > info.bits) {
        els.splitResults.appendChild(paragraph('text-sm text-red-700', tr('splitTooSmall')));
        return;
      }
    } else {
      var hosts = Number(state.splitHosts);
      if (!Number.isInteger(hosts) || hosts < 1 || hosts > 1000000000) {
        els.splitResults.appendChild(paragraph('text-sm text-red-700', tr('invalidSplitHosts')));
        return;
      }
      var blockSize = blockSizeForHosts(info.version, BigInt(hosts));
      var hostBits = floorLog2(blockSize);
      newPrefix = info.bits - hostBits;
      if (newPrefix < info.prefix) {
        els.splitResults.appendChild(paragraph('text-sm text-red-700', tr('splitTooSmall')));
        return;
      }
      subnetCount = pow2(newPrefix - info.prefix);
    }
    var step = pow2(info.bits - newPrefix);
    var rows = [];
    var maxRows = subnetCount > 64n ? 64 : Number(subnetCount);
    for (var i = 0; i < maxRows; i++) {
      var start = info.start + step * BigInt(i);
      rows.push(cidrText(makeNetwork(info.version, start, newPrefix)));
    }
    var summary = tr('splitSummary', { count: formatBigInt(subnetCount), prefix: newPrefix, each: formatBigInt(step) });
    els.splitResults.appendChild(paragraph('text-sm font-medium text-slate-800', summary));
    els.splitResults.appendChild(resultTable(rows));
    if (subnetCount > 64n) els.splitResults.appendChild(paragraph('mt-2 text-xs text-slate-500', tr('moreRows', { count: formatBigInt(subnetCount - 64n) })));
  }

  function parseRequirements(raw) {
    var pieces = String(raw || '').split(/[\s,;]+/).filter(Boolean);
    if (!pieces.length || pieces.length > 30) return null;
    var out = [];
    for (var i = 0; i < pieces.length; i++) {
      if (!/^\d{1,10}$/.test(pieces[i])) return null;
      var value = Number(pieces[i]);
      if (!Number.isInteger(value) || value < 1) return null;
      out.push({ label: i + 1, hosts: value });
    }
    return out;
  }

  function alignUp(value, alignment) {
    var remainder = value % alignment;
    return remainder === 0n ? value : value + alignment - remainder;
  }

  function renderFreeRanges(container, gaps, version) {
    if (!gaps.length) return;
    container.appendChild(paragraph('mt-4 text-sm font-semibold text-slate-800', tr('vlsmFreeTitle')));
    gaps.slice(0, 8).forEach(function (gap) {
      var blocks = rangeToCidrs(version, gap.start, gap.end);
      var textValue = blocks.slice(0, 4).map(cidrText).join(', ');
      if (blocks.length > 4) textValue += ' …';
      var row = div('cidr-free-row mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm');
      row.appendChild(code(textValue + ' · ' + formatBigInt(gap.end - gap.start + 1n)));
      container.appendChild(row);
    });
    if (gaps.length > 8) container.appendChild(paragraph('mt-2 text-xs text-slate-500', tr('moreRows', { count: gaps.length - 8 })));
  }

  function renderVlsm() {
    clearChildren(els.vlsmResults);
    var parsed = parseInput(state.vlsmBase);
    if (!parsed.network) {
      els.vlsmResults.appendChild(paragraph('text-sm text-slate-500', tr('vlsmNeedBase')));
      return;
    }
    var base = parsed.network;
    var requirements = parseRequirements(state.vlsmRequirements);
    if (!requirements) {
      els.vlsmResults.appendChild(paragraph('text-sm text-red-700', tr('invalidRequirements')));
      return;
    }
    var jobs = requirements.map(function (req) {
      var size = blockSizeForHosts(base.version, BigInt(req.hosts));
      return { label: req.label, hosts: req.hosts, size: size, prefix: base.bits - floorLog2(size) };
    }).sort(function (a, b) {
      if (a.size === b.size) return a.label - b.label;
      return a.size > b.size ? -1 : 1;
    });
    var cursor = base.start;
    var allocations = [];
    var failed = null;
    for (var i = 0; i < jobs.length; i++) {
      if (jobs[i].prefix < base.prefix) { failed = jobs[i]; break; }
      var aligned = alignUp(cursor, jobs[i].size);
      var end = aligned + jobs[i].size - 1n;
      if (end > base.end) { failed = jobs[i]; break; }
      var network = makeNetwork(base.version, aligned, jobs[i].prefix);
      allocations.push({ job: jobs[i], network: network });
      cursor = end + 1n;
    }
    if (failed) {
      els.vlsmResults.appendChild(paragraph('text-sm text-red-700', tr('vlsmNoFit', { hosts: failed.hosts })));
      return;
    }
    var allocatedTotal = allocations.reduce(function (sum, item) { return sum + item.network.size; }, 0n);
    var hundredths = base.size === 0n ? 0 : Number((allocatedTotal * 10000n) / base.size) / 100;
    els.vlsmResults.appendChild(paragraph('text-sm font-medium text-slate-800', tr('vlsmSummary', { count: allocations.length, percent: hundredths.toFixed(2) })));
    allocations.sort(function (a, b) { return a.network.start < b.network.start ? -1 : 1; }).forEach(function (item) {
      var row = div('cidr-vlsm-row mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm');
      row.appendChild(code(tr('vlsmRow', {
        label: item.job.label,
        hosts: item.job.hosts,
        cidr: cidrText(item.network),
        size: formatBigInt(item.network.size),
      })));
      els.vlsmResults.appendChild(row);
    });
    var gaps = [];
    var previous = base.start;
    allocations.forEach(function (item) {
      if (item.network.start > previous) gaps.push({ start: previous, end: item.network.start - 1n });
      previous = item.network.end + 1n;
    });
    if (previous <= base.end) gaps.push({ start: previous, end: base.end });
    renderFreeRanges(els.vlsmResults, gaps, base.version);
  }

  function parseListEntries(raw) {
    var pieces = String(raw || '').split(/[\n,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!pieces.length) return { entries: [], errors: [] };
    if (pieces.length > 200) return { entries: [], errors: [{ input: tr('listTooManyInput'), error: tr('listTooMany') }] };
    var entries = [];
    var errors = [];
    pieces.forEach(function (piece, index) {
      var parsed = parseSlashNetwork(piece);
      if (!parsed.network) errors.push({ input: piece, error: parsed.error || tr('invalidInput') });
      else entries.push({ original: piece, index: index, network: parsed.network });
    });
    return { entries: entries, errors: errors };
  }

  function sortNetworks(items) {
    return items.sort(function (a, b) {
      if (a.network.version !== b.network.version) return a.network.version - b.network.version;
      if (a.network.start !== b.network.start) return a.network.start < b.network.start ? -1 : 1;
      return a.network.prefix - b.network.prefix;
    });
  }

  function analyzeList(entries) {
    var byKey = {};
    var unique = [];
    var duplicates = [];
    entries.forEach(function (entry) {
      var key = entry.network.version + ':' + cidrText(entry.network);
      if (byKey[key]) duplicates.push(entry);
      else {
        byKey[key] = true;
        unique.push(entry);
      }
    });
    sortNetworks(unique);
    var contained = [];
    var kept = [];
    var coverage = {};
    unique.forEach(function (entry) {
      var version = entry.network.version;
      var coverEnd = coverage[version];
      if (coverEnd !== undefined && entry.network.start <= coverEnd) {
        contained.push(entry);
        if (entry.network.end > coverEnd) coverage[version] = entry.network.end;
      } else {
        kept.push(entry);
        coverage[version] = entry.network.end;
      }
    });
    var collapsed = kept.map(function (entry) { return entry.network; });
    var changed = true;
    var iterations = 0;
    while (changed && iterations < 140) {
      changed = false;
      iterations++;
      collapsed.sort(function (a, b) {
        if (a.version !== b.version) return a.version - b.version;
        if (a.start !== b.start) return a.start < b.start ? -1 : 1;
        return a.prefix - b.prefix;
      });
      var merged = [];
      for (var i = 0; i < collapsed.length; i++) {
        var current = collapsed[i];
        var next = collapsed[i + 1];
        if (next && current.version === next.version && current.prefix === next.prefix && current.end + 1n === next.start) {
          var doubleSize = current.size * 2n;
          if (current.start % doubleSize === 0n && current.prefix > 0) {
            merged.push(makeNetwork(current.version, current.start, current.prefix - 1));
            i++;
            changed = true;
            continue;
          }
        }
        merged.push(current);
      }
      collapsed = merged;
    }
    return { unique: unique, duplicates: duplicates, contained: contained, collapsed: collapsed };
  }

  function renderList() {
    clearChildren(els.listResults);
    lastOptimizedText = '';
    if (!state.listInput.trim()) {
      els.listResults.appendChild(paragraph('text-sm text-slate-500', tr('listNeutral')));
      return;
    }
    var parsed = parseListEntries(state.listInput);
    if (!parsed.entries.length) {
      els.listResults.appendChild(paragraph('text-sm text-red-700', tr('listNoValid')));
      parsed.errors.forEach(function (item) {
        var row = div('cidr-issue-row mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900');
        row.textContent = item.input + ' — ' + item.error;
        els.listResults.appendChild(row);
      });
      return;
    }
    var analysis = analyzeList(parsed.entries);
    var hostBitCount = parsed.entries.filter(function (entry) { return entry.network.hostBitsSet; }).length;
    els.listResults.appendChild(paragraph('text-sm font-medium text-slate-800', tr('listSummary', {
      valid: parsed.entries.length,
      invalid: parsed.errors.length,
      duplicates: analysis.duplicates.length,
      contained: analysis.contained.length,
      before: parsed.entries.length,
      after: analysis.collapsed.length,
    })));
    if (hostBitCount) els.listResults.appendChild(paragraph('mt-2 text-sm text-sky-800', tr('listHostBits', { count: hostBitCount })));
    parsed.errors.forEach(function (item) {
      var row = div('cidr-issue-row mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900');
      row.textContent = item.input + ' — ' + item.error;
      els.listResults.appendChild(row);
    });
    analysis.duplicates.forEach(function (item) {
      var row = div('cidr-issue-row mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900');
      row.textContent = tr('issueDuplicate', { input: item.original });
      els.listResults.appendChild(row);
    });
    analysis.contained.forEach(function (item) {
      var row = div('cidr-issue-row mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900');
      row.textContent = tr('issueContained', { input: item.original });
      els.listResults.appendChild(row);
    });
    els.listResults.appendChild(paragraph('mt-4 text-sm font-semibold text-slate-800', tr('optimizedTitle')));
    lastOptimizedText = analysis.collapsed.map(cidrText).join('\n');
    analysis.collapsed.forEach(function (network) {
      var row = div('cidr-optimized-row mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm');
      row.appendChild(code(cidrText(network)));
      els.listResults.appendChild(row);
    });
  }

  function bounded(value, maxLength) { return String(value || '').slice(0, maxLength); }
  function syncHash() {
    var payload = {
      v: 1,
      i: bounded(state.input, 160),
      sm: state.splitMode,
      sc: bounded(state.splitCount, 12),
      sh: bounded(state.splitHosts, 12),
      vb: bounded(state.vlsmBase, 160),
      vr: bounded(state.vlsmRequirements, 500),
      li: bounded(state.listInput, 2500),
    };
    history.replaceState(null, '', '#cidr=' + encodeURIComponent(JSON.stringify(payload)));
  }

  function renderAll() {
    var info = renderMain();
    renderSplit(info);
    renderVlsm();
    renderList();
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

  function attachInput(el, key) {
    el.addEventListener('input', function () {
      if (updating) return;
      state[key] = el.value;
      renderAll();
    });
  }

  attachInput(els.input, 'input');
  els.splitMode.addEventListener('change', function () {
    state.splitMode = els.splitMode.value;
    renderAll();
  });
  attachInput(els.splitCount, 'splitCount');
  attachInput(els.splitHosts, 'splitHosts');
  attachInput(els.vlsmBase, 'vlsmBase');
  attachInput(els.vlsmRequirements, 'vlsmRequirements');
  attachInput(els.listInput, 'listInput');

  els.useCurrent.addEventListener('click', function () {
    var info = currentNetwork();
    if (!info) return;
    state.vlsmBase = cidrText(info);
    updating = true;
    els.vlsmBase.value = state.vlsmBase;
    updating = false;
    renderAll();
  });
  els.copyCidr.addEventListener('click', function () { copyText(lastCidrCopyText, els.copyCidr, 'copied', 'copyCidr'); });
  els.copyExamples.addEventListener('click', function () { copyText(lastExamplesText, els.copyExamples, 'copied', 'copyExamples'); });
  els.copyOptimized.addEventListener('click', function () { copyText(lastOptimizedText, els.copyOptimized, 'copied', 'copyOptimized'); });
  els.share.addEventListener('click', function () { copyText(location.href, els.share, 'copiedLink', 'shareLabel'); });

  function restore() {
    if (!location.hash || location.hash.indexOf('#cidr=') !== 0) return;
    try {
      var payload = JSON.parse(decodeURIComponent(location.hash.slice(6)));
      state.input = typeof payload.i === 'string' ? payload.i : state.input;
      state.splitMode = ['count', 'hosts'].indexOf(payload.sm) !== -1 ? payload.sm : 'count';
      state.splitCount = typeof payload.sc === 'string' ? payload.sc : state.splitCount;
      state.splitHosts = typeof payload.sh === 'string' ? payload.sh : state.splitHosts;
      state.vlsmBase = typeof payload.vb === 'string' ? payload.vb : state.vlsmBase;
      state.vlsmRequirements = typeof payload.vr === 'string' ? payload.vr : state.vlsmRequirements;
      state.listInput = typeof payload.li === 'string' ? payload.li : state.listInput;
    } catch (e) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    updating = true;
    els.input.value = state.input;
    els.splitMode.value = state.splitMode;
    els.splitCount.value = state.splitCount;
    els.splitHosts.value = state.splitHosts;
    els.vlsmBase.value = state.vlsmBase;
    els.vlsmRequirements.value = state.vlsmRequirements;
    els.listInput.value = state.listInput;
    updating = false;
  }

  state.input = els.input.value || state.input;
  state.splitMode = els.splitMode.value || state.splitMode;
  state.splitCount = els.splitCount.value || state.splitCount;
  state.splitHosts = els.splitHosts.value || state.splitHosts;
  state.vlsmBase = els.vlsmBase.value || state.vlsmBase;
  state.vlsmRequirements = els.vlsmRequirements.value || state.vlsmRequirements;
  state.listInput = els.listInput.value || state.listInput;
  restore();
  renderAll();
  window.__cidrSubnetReady = true;
})();
