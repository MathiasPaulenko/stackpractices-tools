/* Deployment checklist generator — 100% client-side.
   Toggles drive a tailored checklist; state serializes into the URL hash. */
(function () {
  'use strict';

  var root = document.getElementById('dcg-root');
  if (!root) return;

  var i18nEl = document.getElementById('dcg-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }

  var inputs = Array.prototype.slice.call(root.querySelectorAll('[data-dcf]'));
  var preview = document.getElementById('dcg-preview');
  var copyBtn = document.getElementById('dcg-copy');
  var downloadBtn = document.getElementById('dcg-download');
  var copyLinkBtn = document.getElementById('dcg-copy-link');
  var feedback = document.getElementById('dcg-feedback');

  function val(name) {
    var el = root.querySelector('[data-dcf="' + name + '"]');
    if (!el) return '';
    if (el.type === 'checkbox') return el.checked;
    return el.value.trim();
  }

  function orDef(v, d) { return v || d; }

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
      var k = el.getAttribute('data-dcf');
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
      var k = el.getAttribute('data-dcf');
      if (!(k in s)) return;
      if (el.type === 'checkbox') el.checked = !!s[k];
      else el.value = s[k];
    });
  }

  function item(key) { return '- [ ] ' + key; }

  function generate() {
    var typeMap = { webapp: t.typeWebapp, api: t.typeApi, mobile: t.typeMobile, data: t.typeData };
    var deployType = typeMap[val('deployType')] || typeMap.webapp;
    var name = orDef(esc(val('projectName')), t.defProject);

    var out = [];
    out.push('# ' + t.docTitle + ' — ' + name);
    out.push('');
    out.push('*' + t.lblType + ': ' + deployType + '*');
    out.push('');

    // Pre-deploy — always
    out.push('## 1. ' + t.secPreDeploy);
    out.push('');
    t.itemsPreDeploy.forEach(function (i) { out.push(item(i)); });
    if (val('c_db')) t.itemsDb.forEach(function (i) { out.push(item(i)); });
    if (val('deployType') === 'mobile') t.itemsMobile.forEach(function (i) { out.push(item(i)); });
    out.push('');

    // Security — always
    out.push('## 2. ' + t.secSecurity);
    out.push('');
    t.itemsSecurity.forEach(function (i) { out.push(item(i)); });
    out.push('');

    // Infra — conditional
    out.push('## 3. ' + t.secInfra);
    out.push('');
    t.itemsInfra.forEach(function (i) { out.push(item(i)); });
    if (val('c_canary')) t.itemsCanary.forEach(function (i) { out.push(item(i)); });
    if (val('c_flags')) t.itemsFlags.forEach(function (i) { out.push(item(i)); });
    if (val('c_multiregion')) t.itemsMultiregion.forEach(function (i) { out.push(item(i)); });
    out.push('');

    // Comms — always
    out.push('## 4. ' + t.secComms);
    out.push('');
    t.itemsComms.forEach(function (i) { out.push(item(i)); });
    out.push('');

    // Post-deploy — always
    out.push('## 5. ' + t.secPostDeploy);
    out.push('');
    t.itemsPostDeploy.forEach(function (i) { out.push(item(i)); });
    if (val('deployType') === 'api') t.itemsApiPost.forEach(function (i) { out.push(item(i)); });
    if (val('deployType') === 'data') t.itemsDataPost.forEach(function (i) { out.push(item(i)); });
    out.push('');

    // Custom items
    var custom = val('customItems').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    if (custom.length) {
      out.push('## 6. ' + t.secCustom);
      out.push('');
      custom.forEach(function (l) { out.push('- [ ] ' + esc(l)); });
      out.push('');
    }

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
    a.download = 'deployment-checklist.md';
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
