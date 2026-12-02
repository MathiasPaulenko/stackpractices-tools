/* UUID v4/v7 generator and decoder — 100% client-side, no network calls.
   Generator state is serialized into the URL hash so configurations are shareable. */
(function () {
  'use strict';

  var NIL_UUID = '00000000-0000-0000-0000-000000000000';
  var v7LastMs = 0;
  var v7Counter = 0;

  function cryptoSource() {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) return crypto;
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
      return globalThis.crypto;
    }
    throw new Error('crypto.getRandomValues is not available');
  }

  function randomBytes(length) {
    var bytes = new Uint8Array(length);
    cryptoSource().getRandomValues(bytes);
    return bytes;
  }

  function toUuidString(bytes) {
    var out = [];
    var hex;
    for (var i = 0; i < 16; i += 1) {
      hex = bytes[i].toString(16);
      if (hex.length === 1) hex = '0' + hex;
      out.push(hex);
      if (i === 3 || i === 5 || i === 7 || i === 9) out.push('-');
    }
    return out.join('');
  }

  function generateV4() {
    var bytes = randomBytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return toUuidString(bytes);
  }

  function writeUnixMs(bytes, ms) {
    bytes[0] = Math.floor(ms / 1099511627776) % 256;
    bytes[1] = Math.floor(ms / 4294967296) % 256;
    bytes[2] = Math.floor(ms / 16777216) % 256;
    bytes[3] = Math.floor(ms / 65536) % 256;
    bytes[4] = Math.floor(ms / 256) % 256;
    bytes[5] = ms % 256;
  }

  function generateV7() {
    var bytes = randomBytes(16);
    var now = Date.now();
    var randA;
    var randBHigh20;

    // RFC 9562 §5.7 puts 48 bits of Unix epoch milliseconds first. The remaining
    // rand_a/rand_b bits may carry a carefully seeded counter (§6.2); using the
    // most significant 32 of them keeps IDs ordered inside the same millisecond.
    if (now < v7LastMs) now = v7LastMs;
    if (now === v7LastMs) {
      if (v7Counter === 0xffffffff) {
        v7LastMs += 1;
        now = v7LastMs;
        v7Counter = 0;
      } else {
        v7Counter += 1;
      }
    } else {
      v7LastMs = now;
      v7Counter = ((bytes[12] << 24) | (bytes[13] << 16) | (bytes[14] << 8) | bytes[15]) >>> 0;
    }

    randA = (v7Counter >>> 20) & 0x0fff;
    randBHigh20 = v7Counter & 0xfffff;

    writeUnixMs(bytes, now);
    bytes[6] = 0x70 | ((randA >>> 8) & 0x0f);
    bytes[7] = randA & 0xff;
    bytes[8] = 0x80 | ((randBHigh20 >>> 14) & 0x3f);
    bytes[9] = (randBHigh20 >>> 6) & 0xff;
    bytes[10] = ((randBHigh20 & 0x3f) << 2) | (bytes[10] & 0x03);

    return toUuidString(bytes);
  }

  function generateNil() {
    return NIL_UUID;
  }

  function normalizeInput(input) {
    var value = String(input || '').trim();
    if (/^urn:uuid:/i.test(value)) value = value.replace(/^urn:uuid:/i, '');
    if (value.charAt(0) === '{' && value.charAt(value.length - 1) === '}') {
      value = value.slice(1, -1);
    }
    if (/^[0-9a-f]{32}$/i.test(value)) {
      value = value.slice(0, 8) + '-' + value.slice(8, 12) + '-' + value.slice(12, 16) + '-' +
        value.slice(16, 20) + '-' + value.slice(20);
    }
    return value.toLowerCase();
  }

  function isCanonicalUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
  }

  function formatUuid(uuid, format) {
    var normalized = normalizeInput(uuid);
    if (!isCanonicalUuid(normalized)) return '';
    if (format === 'upper') return normalized.toUpperCase();
    if (format === 'plain') return normalized.replace(/-/g, '');
    if (format === 'braces') return '{' + normalized + '}';
    if (format === 'urn') return 'urn:uuid:' + normalized;
    return normalized;
  }

  function variantForHex(hex) {
    var octet = parseInt(hex.slice(16, 18), 16);
    if ((octet & 0x80) === 0) return 'ncs';
    if ((octet & 0xc0) === 0x80) return 'rfc9562';
    if ((octet & 0xe0) === 0xc0) return 'microsoft';
    return 'future';
  }

  function gregorianToUnixMs(timestamp) {
    var offset = BigInt('0x01B21DD213814000');
    return Number((timestamp - offset) / BigInt(10000));
  }

  function timestampV1(hex) {
    if (typeof BigInt !== 'function') return null;
    var low = BigInt('0x' + hex.slice(0, 8));
    var mid = BigInt('0x' + hex.slice(8, 12));
    var high = BigInt('0x' + hex.slice(12, 16)) & BigInt('0xfff');
    var timestamp = (high << BigInt(48)) | (mid << BigInt(32)) | low;
    return gregorianToUnixMs(timestamp);
  }

  function timestampV6(hex) {
    if (typeof BigInt !== 'function') return null;
    var high = BigInt('0x' + hex.slice(0, 12));
    var low = BigInt('0x' + hex.slice(12, 16)) & BigInt('0xfff');
    var timestamp = (high << BigInt(12)) | low;
    return gregorianToUnixMs(timestamp);
  }

  function embeddedTimestampMs(hex, version) {
    try {
      if (version === 1) return timestampV1(hex);
      if (version === 6) return timestampV6(hex);
      if (version === 7) return parseInt(hex.slice(0, 12), 16);
    } catch (e) {
      return null;
    }
    return null;
  }

  function parseUuid(input) {
    var normalized = normalizeInput(input);
    if (!isCanonicalUuid(normalized)) return { valid: false };

    var hex = normalized.replace(/-/g, '');
    var version = parseInt(hex.charAt(12), 16);
    var isNil = hex === '00000000000000000000000000000000';

    return {
      valid: true,
      normalized: normalized,
      version: version,
      variant: variantForHex(hex),
      timestampMs: embeddedTimestampMs(hex, version),
      isNil: isNil,
    };
  }

  var core = {
    generateV4: generateV4,
    generateV7: generateV7,
    generateNil: generateNil,
    format: formatUuid,
    parse: parseUuid,
  };

  if (typeof globalThis !== 'undefined') globalThis.StackPracticesUUID = core;
  if (typeof document === 'undefined') return;

  var root = document.getElementById('ug-root');
  if (!root) return;

  var i18nEl = document.getElementById('ug-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var el = {
    version: document.getElementById('ug-version'),
    count: document.getElementById('ug-count'),
    format: document.getElementById('ug-format'),
    generate: document.getElementById('ug-generate'),
    list: document.getElementById('ug-list'),
    empty: document.getElementById('ug-empty'),
    copyLink: document.getElementById('ug-copy-link'),
    copyAll: document.getElementById('ug-copy-all'),
    download: document.getElementById('ug-download'),
    feedback: document.getElementById('ug-feedback'),
    decoderInput: document.getElementById('ug-decoder-input'),
    decoderStatus: document.getElementById('ug-decoder-status'),
    decoderResult: document.getElementById('ug-decoder-result'),
    decNormalized: document.getElementById('ug-dec-normalized'),
    decVersion: document.getElementById('ug-dec-version'),
    decVariant: document.getElementById('ug-dec-variant'),
    decTimestamp: document.getElementById('ug-dec-timestamp'),
  };

  var currentUuids = [];

  function flash(msg) {
    el.feedback.textContent = msg;
    clearTimeout(el.feedback._timer);
    el.feedback._timer = setTimeout(function () { el.feedback.textContent = ''; }, 2500);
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

  function clampCount() {
    var raw = el.count.value.trim();
    var n = Math.floor(Number(raw));
    if (isNaN(n) || n < 1) n = 1;
    if (n > 100) n = 100;
    el.count.value = String(n);
    return n;
  }

  function selectedFormat() {
    var format = el.format.value;
    return /^(lower|upper|plain|braces|urn)$/.test(format) ? format : 'lower';
  }

  function selectedVersion() {
    var version = el.version.value;
    return /^(v4|v7|nil)$/.test(version) ? version : 'v4';
  }

  function writeHash() {
    var parts = [
      'v=' + encodeURIComponent(selectedVersion()),
      'n=' + encodeURIComponent(String(clampCount())),
      'f=' + encodeURIComponent(selectedFormat()),
    ];
    var decoderValue = el.decoderInput.value.trim();
    // Decoder state is shareable, but arbitrary input is capped so pasted blobs cannot create huge URLs.
    if (decoderValue && decoderValue.length <= 256) parts.push('d=' + encodeURIComponent(decoderValue));
    var hash = '#cfg=' + parts.join('&');
    try {
      if (location.hash !== hash) history.replaceState(null, '', hash);
    } catch (e) {
      // Hash sharing is best-effort; generation must not depend on the history API.
    }
  }

  function readHash() {
    var match = location.hash.match(/#cfg=(.*)/);
    if (!match) return;
    match[1].split('&').forEach(function (pair) {
      var separator = pair.indexOf('=');
      if (separator === -1) return;
      var key = pair.slice(0, separator);
      var value;
      try {
        value = decodeURIComponent(pair.slice(separator + 1));
      } catch (e) {
        return;
      }
      if (key === 'v' && /^(v4|v7|nil)$/.test(value)) el.version.value = value;
      if (key === 'n') el.count.value = value;
      if (key === 'f' && /^(lower|upper|plain|braces|urn)$/.test(value)) el.format.value = value;
      if (key === 'd') el.decoderInput.value = value;
    });
  }

  function applyHashState() {
    el.version.value = 'v4';
    el.count.value = '10';
    el.format.value = 'lower';
    el.decoderInput.value = '';
    readHash();
    decodeInput();
    generate(false);
  }

  function makeOne(version) {
    if (version === 'v7') return generateV7();
    if (version === 'nil') return generateNil();
    return generateV4();
  }

  function renderList() {
    var format = selectedFormat();
    el.list.textContent = '';
    el.empty.hidden = currentUuids.length > 0;

    currentUuids.forEach(function (uuid, index) {
      var formatted = formatUuid(uuid, format);
      var item = document.createElement('li');
      item.className = 'flex items-center gap-2 border-b border-slate-100 px-3 py-2 last:border-b-0';

      var code = document.createElement('code');
      code.className = 'min-w-0 flex-1 break-all font-mono text-sm text-slate-900';
      code.textContent = formatted;

      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'shrink-0 rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100';
      button.textContent = t.copy;
      button.setAttribute('aria-label', t.copyUuid.replace('{n}', String(index + 1)));
      button.addEventListener('click', function () {
        copyText(formatted, t.copied);
      });

      item.appendChild(code);
      item.appendChild(button);
      el.list.appendChild(item);
    });
  }

  function generationMessage(count) {
    if (count === 1) return t.generatedOne;
    return t.generatedMany.replace('{n}', String(count));
  }

  function generate(announce) {
    var version = selectedVersion();
    var count = version === 'nil' ? 1 : clampCount();
    el.count.disabled = version === 'nil';
    try {
      currentUuids = [];
      for (var i = 0; i < count; i += 1) currentUuids.push(makeOne(version));
      renderList();
      writeHash();
      if (announce !== false) flash(generationMessage(currentUuids.length));
    } catch (e) {
      currentUuids = [];
      renderList();
      flash(t.cryptoUnavailable);
    }
  }

  function variantLabel(variant) {
    if (variant === 'rfc9562') return t.variantRfc;
    if (variant === 'ncs') return t.variantNcs;
    if (variant === 'microsoft') return t.variantMicrosoft;
    return t.variantFuture;
  }

  function clearDecoder() {
    el.decoderStatus.textContent = '';
    el.decoderResult.hidden = true;
    el.decoderInput.setAttribute('aria-invalid', 'false');
  }

  function decodeInput() {
    var raw = el.decoderInput.value.trim();
    if (!raw) {
      clearDecoder();
      writeHash();
      return;
    }

    var parsed = parseUuid(raw);
    if (!parsed.valid) {
      el.decoderStatus.textContent = t.invalidUuid;
      el.decoderStatus.className = 'mt-2 text-sm font-medium text-red-700';
      el.decoderResult.hidden = true;
      el.decoderInput.setAttribute('aria-invalid', 'true');
      writeHash();
      return;
    }

    el.decoderStatus.textContent = t.validUuid;
    el.decoderStatus.className = 'mt-2 text-sm font-medium text-emerald-700';
    el.decoderInput.setAttribute('aria-invalid', 'false');
    el.decoderResult.hidden = false;
    el.decNormalized.textContent = parsed.normalized;
    el.decVersion.textContent = parsed.isNil ? t.nilUuid : 'v' + parsed.version;
    el.decVariant.textContent = variantLabel(parsed.variant);
    if (parsed.timestampMs === null) {
      el.decTimestamp.textContent = t.noTimestamp;
    } else {
      el.decTimestamp.textContent = new Date(parsed.timestampMs).toISOString() + ' (' + parsed.timestampMs + ' ms)';
    }
    writeHash();
  }

  function formattedListText() {
    var format = selectedFormat();
    return currentUuids.map(function (uuid) { return formatUuid(uuid, format); }).join('\n');
  }

  el.generate.addEventListener('click', generate);
  el.version.addEventListener('change', generate);
  el.count.addEventListener('input', generate);
  el.format.addEventListener('change', function () {
    renderList();
    writeHash();
  });

  el.copyLink.addEventListener('click', function () {
    copyText(location.href, t.copied);
  });

  el.copyAll.addEventListener('click', function () {
    var text = formattedListText();
    if (text) copyText(text, t.copied);
  });

  el.download.addEventListener('click', function () {
    var text = formattedListText();
    if (!text) return;
    var blob = new Blob([text + '\n'], { type: 'text/plain' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'uuids.txt';
    a.click();
    flash(t.downloaded);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  });

  el.decoderInput.addEventListener('input', decodeInput);

  var snippetButtons = document.querySelectorAll('[data-copy-snippet]');
  for (var i = 0; i < snippetButtons.length; i += 1) {
    snippetButtons[i].addEventListener('click', function () {
      var button = this;
      copyText(button.getAttribute('data-copy-snippet'), t.copied);
      if (!button._originalText) button._originalText = button.textContent;
      button.textContent = t.copied;
      clearTimeout(button._timer);
      button._timer = setTimeout(function () { button.textContent = button._originalText; }, 1400);
    });
  }

  window.addEventListener('hashchange', applyHashState);
  applyHashState();
})();
