/* Incident postmortem generator — 100% client-side.
   All inputs serialize into a base64url JSON payload in the URL hash. */
(function () {
  'use strict';

  var root = document.getElementById('pmg-root');
  if (!root) return;

  var i18nEl = document.getElementById('pmg-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var inputs = Array.prototype.slice.call(root.querySelectorAll('[data-pmf]'));
  var preview = document.getElementById('pmg-preview');
  var copyBtn = document.getElementById('pmg-copy');
  var downloadBtn = document.getElementById('pmg-download');
  var copyLinkBtn = document.getElementById('pmg-copy-link');
  var feedback = document.getElementById('pmg-feedback');

  function val(name) {
    var el = root.querySelector('[data-pmf="' + name + '"]');
    if (!el) return '';
    if (el.type === 'checkbox') return el.checked;
    return el.value.trim();
  }

  function lines(name) {
    return val(name).split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
  }

  function orDef(v, d) { return v || d; }

  // Neutralize markdown/HTML metacharacters so user input cannot break the
  // generated document's tables and links when rendered elsewhere.
  function esc(s) {
    return String(s)
      .replace(/\\/g, '\\\\')
      .replace(/\|/g, '\\|')
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]')
      .replace(/`/g, '\\`')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\r\n]+/g, ' ');
  }

  function state() {
    var s = {};
    inputs.forEach(function (el) {
      var k = el.getAttribute('data-pmf');
      var v = el.type === 'checkbox' ? el.checked : el.value;
      var def = el.type === 'checkbox' ? el.defaultChecked : el.defaultValue;
      if (v !== def) s[k] = v;
    });
    return s;
  }

  function b64encode(obj) {
    var json = JSON.stringify(obj);
    return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64decode(str) {
    var b = str.replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    return JSON.parse(decodeURIComponent(escape(atob(b))));
  }

  function writeHash() {
    var s = state();
    var hash = Object.keys(s).length ? '#cfg=' + b64encode(s) : '';
    if (location.hash !== hash) history.replaceState(null, '', hash || location.pathname + location.search);
  }

  function readHash() {
    var m = location.hash.match(/#cfg=([A-Za-z0-9\-_]+)/);
    if (!m) return;
    var s;
    try { s = b64decode(m[1]); } catch (e) { return; }
    inputs.forEach(function (el) {
      var k = el.getAttribute('data-pmf');
      if (!(k in s)) return;
      if (el.type === 'checkbox') el.checked = !!s[k];
      else el.value = s[k];
    });
  }

  function bulletLines(name) {
    return lines(name).map(function (l) { return '- ' + esc(l); });
  }

  function pipeTable(name, cols) {
    var rows = lines(name).map(function (l) {
      var parts = l.split('|').map(function (p) { return p.trim(); });
      if (!parts[0]) return null;
      while (parts.length < cols) parts.push('—');
      return '| ' + parts.slice(0, cols).map(function (p) { return p ? esc(p) : '—'; }).join(' | ') + ' |';
    }).filter(Boolean);
    return rows;
  }

  function generate() {
    var title = orDef(esc(val('incidentTitle')), t.defTitle);
    var sevMap = { sev1: t.sev1, sev2: t.sev2, sev3: t.sev3, sev4: t.sev4 };
    var statusMap = { draft: t.stDraft, review: t.stReview, published: t.stPublished };

    var out = [];
    out.push('# ' + t.docTitle + ' — ' + title);
    out.push('');
    out.push('## 1. ' + t.secSummary);
    out.push('');
    out.push('- **' + t.lblSeverity + ':** ' + (sevMap[val('severity')] || sevMap.sev2));
    out.push('- **' + t.lblStatus + ':** ' + (statusMap[val('status')] || statusMap.draft));
    out.push('- **' + t.lblService + ':** ' + orDef(esc(val('service')), t.defService));
    out.push('- **' + t.lblAuthor + ':** ' + orDef(esc(val('author')), t.defAuthor));
    out.push('- **' + t.lblDate + ':** ' + orDef(esc(val('incidentDate')), t.defDate));
    out.push('- **' + t.lblDetected + ':** ' + orDef(esc(val('detectedAt')), t.defTime));
    out.push('- **' + t.lblResolved + ':** ' + orDef(esc(val('resolvedAt')), t.defTime));
    out.push('');
    if (val('summary')) {
      out.push(esc(val('summary')));
    } else {
      out.push('*' + t.defSummary + '*');
    }
    out.push('');
    out.push('## 2. ' + t.secImpact);
    out.push('');
    var impact = bulletLines('impact');
    if (impact.length) impact.forEach(function (l) { out.push(l); });
    else out.push('- *' + t.defImpact + '*');
    out.push('');
    out.push('## 3. ' + t.secTimeline);
    out.push('');
    var tlRows = pipeTable('timeline', 2);
    if (tlRows.length) {
      out.push('| ' + t.colTime + ' | ' + t.colEvent + ' |');
      out.push('|------|-------|');
      tlRows.forEach(function (r) { out.push(r); });
    } else {
      out.push('| ' + t.colTime + ' | ' + t.colEvent + ' |');
      out.push('|------|-------|');
      out.push('| — | *' + t.defTimeline + '* |');
    }
    out.push('');
    out.push('## 4. ' + t.secRootCause);
    out.push('');
    if (val('rootCause')) {
      out.push(esc(val('rootCause')));
    } else {
      out.push('*' + t.defRootCause + '*');
    }
    out.push('');
    var factors = bulletLines('contributingFactors');
    if (factors.length) {
      out.push('### ' + t.secContributing);
      out.push('');
      factors.forEach(function (l) { out.push(l); });
      out.push('');
    }
    out.push('## 5. ' + t.secLessons);
    out.push('');
    out.push('### ' + t.secWentWell);
    out.push('');
    var well = bulletLines('wentWell');
    if (well.length) well.forEach(function (l) { out.push(l); });
    else out.push('- *' + t.defWentWell + '*');
    out.push('');
    out.push('### ' + t.secWentWrong);
    out.push('');
    var wrong = bulletLines('wentWrong');
    if (wrong.length) wrong.forEach(function (l) { out.push(l); });
    else out.push('- *' + t.defWentWrong + '*');
    out.push('');
    out.push('### ' + t.secLucky);
    out.push('');
    var lucky = bulletLines('gotLucky');
    if (lucky.length) lucky.forEach(function (l) { out.push(l); });
    else out.push('- *' + t.defLucky + '*');
    out.push('');
    out.push('## 6. ' + t.secActionItems);
    out.push('');
    var aiRows = pipeTable('actionItems', 3);
    if (aiRows.length) {
      out.push('| ' + t.colAction + ' | ' + t.colOwner + ' | ' + t.colDue + ' |');
      out.push('|--------|-------|-----|');
      aiRows.forEach(function (r) { out.push(r); });
    } else {
      out.push('*' + t.defActionItems + '*');
    }
    out.push('');
    out.push('---');
    out.push('*' + t.footer + '*');
    return out.join('\n');
  }

  function regenerate() {
    preview.textContent = generate();
    writeHash();
  }

  function flash(msg) {
    feedback.textContent = msg;
    clearTimeout(feedback._timer);
    feedback._timer = setTimeout(function () { feedback.textContent = ''; }, 2500);
  }

  function copyText(text, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(msg); });
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      flash(msg);
    }
  }

  copyBtn.addEventListener('click', function () { copyText(preview.textContent, t.copied); });
  copyLinkBtn.addEventListener('click', function () { copyText(location.href, t.copied); });
  downloadBtn.addEventListener('click', function () {
    var blob = new Blob([preview.textContent], { type: 'text/markdown' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'incident-postmortem.md';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  });

  inputs.forEach(function (el) {
    el.addEventListener('input', regenerate);
    el.addEventListener('change', regenerate);
  });

  readHash();
  regenerate();
})();
