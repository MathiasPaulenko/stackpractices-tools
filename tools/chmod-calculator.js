/* Chmod Calculator — bidirectional octal/symbolic permission calculator. */
(function () {
  'use strict';

  var root = document.getElementById('chmod-root');
  if (!root) return;
  var i18nEl = document.getElementById('chmod-i18n');
  var t = {};
  try { t = JSON.parse(i18nEl.textContent); } catch (e) { return; }
  function tr(key, vars) {
    var s = t[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }

  var els = {
    octal: document.getElementById('chmod-octal'),
    symbolic: document.getElementById('chmod-symbolic'),
    target: document.getElementById('chmod-target'),
    umask: document.getElementById('chmod-umask'),
    error: document.getElementById('chmod-error'),
    outOctal: document.getElementById('chmod-out-octal'),
    outSymbolic: document.getElementById('chmod-out-symbolic'),
    command: document.getElementById('chmod-command'),
    explain: document.getElementById('chmod-explain'),
    actor: document.getElementById('chmod-actor'),
    access: document.getElementById('chmod-access'),
    warnings: document.getElementById('chmod-warnings'),
    umaskResult: document.getElementById('chmod-umask-result'),
    recursive: document.getElementById('chmod-recursive'),
    copyCommand: document.getElementById('chmod-copy-command'),
    copyOctal: document.getElementById('chmod-copy-octal'),
    share: document.getElementById('chmod-share'),
    feedback: document.getElementById('chmod-feedback'),
  };
  if (!els.octal || !els.symbolic) return;

  var boxes = Array.prototype.slice.call(root.querySelectorAll('[data-class][data-perm]'));
  var specialBoxes = Array.prototype.slice.call(root.querySelectorAll('[data-special]'));
  var state = { mode: 0o644, target: 'file', umask: 0o022, actor: 'u', source: '' };
  var updating = false;

  function classBit(cls, perm) {
    var clsShift = { u: 6, g: 3, o: 0 }[cls];
    var permBit = { r: 4, w: 2, x: 1 }[perm];
    return permBit << clsShift;
  }
  function has(mode, cls, perm) { return Boolean(mode & classBit(cls, perm)); }
  function octal3(mode) { return (mode & 0o777).toString(8).padStart(3, '0'); }
  function octal4(mode) { return (mode & 0o7777).toString(8).padStart(4, '0'); }
  function parseOctal(value) {
    var clean = String(value || '').trim().replace(/^0o/i, '');
    if (!/^[0-7]{3,4}$/.test(clean)) return null;
    return parseInt(clean, 8);
  }

  function symbolicFromMode(mode) {
    var out = '';
    ['u', 'g', 'o'].forEach(function (cls) {
      out += has(mode, cls, 'r') ? 'r' : '-';
      out += has(mode, cls, 'w') ? 'w' : '-';
      var x = has(mode, cls, 'x');
      if (cls === 'u' && (mode & 0o4000)) out += x ? 's' : 'S';
      else if (cls === 'g' && (mode & 0o2000)) out += x ? 's' : 'S';
      else if (cls === 'o' && (mode & 0o1000)) out += x ? 't' : 'T';
      else out += x ? 'x' : '-';
    });
    return out;
  }

  function parsePermissionString(input) {
    var s = input.trim();
    if (!/^[rwxstST-]{9}$/.test(s) && !/^[-dlpscb][rwxstST-]{9}$/.test(s)) return null;
    if (s.length === 10) s = s.slice(1);
    var mode = 0;
    var valid = true;
    ['u', 'g', 'o'].forEach(function (cls, i) {
      if (s[i * 3] !== 'r' && s[i * 3] !== '-') valid = false;
      if (s[i * 3 + 1] !== 'w' && s[i * 3 + 1] !== '-') valid = false;
      var exec = s[i * 3 + 2];
      var validExec = exec === 'x' || exec === '-' || ((cls === 'u' || cls === 'g') && (exec === 's' || exec === 'S')) || (cls === 'o' && (exec === 't' || exec === 'T'));
      if (!validExec) valid = false;
      if (s[i * 3] === 'r') mode |= classBit(cls, 'r');
      if (s[i * 3 + 1] === 'w') mode |= classBit(cls, 'w');
      if (exec === 'x' || exec === 's' || exec === 't') mode |= classBit(cls, 'x');
      if ((cls === 'u' || cls === 'g') && (exec === 's' || exec === 'S')) mode |= cls === 'u' ? 0o4000 : 0o2000;
      if (cls === 'o' && (exec === 't' || exec === 'T')) mode |= 0o1000;
    });
    return valid ? mode : null;
  }

  function applySymbolic(currentMode, input, target, umask) {
    var literal = parsePermissionString(input);
    if (literal !== null) return { mode: literal, error: '' };
    var clean = input.trim();
    if (!clean) return { mode: currentMode, error: '' };
    var mode = currentMode;
    var clauses = clean.split(',');
    for (var c = 0; c < clauses.length; c++) {
      var clause = clauses[c].trim();
      var match = clause.match(/^([ugoa]*)([+=-])([rwxXst]*)$/);
      var copyMatch = clause.match(/^([ugoa]+)([+=-])([ugo])$/);
      if (!match && !copyMatch) return { mode: currentMode, error: tr('invalidSymbolic') };
      var activeMatch = copyMatch || match;
      var explicitWho = activeMatch[1].length > 0;
      var who = activeMatch[1] || 'a';
      var op = activeMatch[2];
      var perms = activeMatch[3];
      var classes = who.indexOf('a') !== -1 ? ['u', 'g', 'o'] : who.split('').filter(function (v, i, arr) { return arr.indexOf(v) === i && 'ugo'.indexOf(v) !== -1; });
      classes.forEach(function (cls) {
        var mask = 0;
        if (copyMatch) {
          ['r', 'w', 'x'].forEach(function (perm) {
            if (has(mode, perms, perm)) mask |= classBit(cls, perm);
          });
        } else {
          for (var i = 0; i < perms.length; i++) {
            var p = perms[i];
            if (p === 'r') mask |= classBit(cls, 'r');
            if (p === 'w') mask |= classBit(cls, 'w');
            if (p === 'x') mask |= classBit(cls, 'x');
            if (p === 'X' && (target === 'directory' || (mode & 0o111))) mask |= classBit(cls, 'x');
            if (p === 's' && cls === 'u') mask |= 0o4000;
            if (p === 's' && cls === 'g') mask |= 0o2000;
            if (p === 't' && cls === 'o') mask |= 0o1000;
          }
        }
        var clearMask = 0;
        ['r', 'w', 'x'].forEach(function (perm) { clearMask |= classBit(cls, perm); });
        if (cls === 'u') clearMask |= 0o4000;
        if (cls === 'g') clearMask |= 0o2000;
        if (cls === 'o') clearMask |= 0o1000;
        var protectedMask = 0;
        if (!explicitWho) {
          ['r', 'w', 'x'].forEach(function (perm) {
            if (umask & classBit(cls, perm)) protectedMask |= classBit(cls, perm);
          });
        }
        var protectedBits = mode & protectedMask;
        if (op === '=') mode = (mode & ~clearMask) | mask;
        else if (op === '+') mode |= mask;
        else mode &= ~mask;
        mode = (mode & ~protectedMask) | protectedBits;
      });
    }
    return { mode: mode & 0o7777, error: '' };
  }

  function describeClass(mode, cls) {
    var label = tr('class_' + cls);
    var perms = [];
    if (has(mode, cls, 'r')) perms.push(tr('perm_read'));
    if (has(mode, cls, 'w')) perms.push(tr('perm_write'));
    if (has(mode, cls, 'x')) perms.push(tr(state.target === 'directory' ? 'perm_traverse' : 'perm_execute'));
    if (!perms.length) return tr('explainNone', { className: label });
    return tr('explainPerms', { className: label, perms: perms.join(', ') });
  }

  function computeWarnings(mode, target) {
    var warnings = [];
    var worldWrite = has(mode, 'o', 'w');
    var worldExec = has(mode, 'o', 'x');
    if ((mode & 0o777) === 0o777) {
      if (target === 'directory' && (mode & 0o1000)) warnings.push({ severity: 'medium', message: tr('warnSticky1777') });
      else warnings.push({ severity: 'critical', message: tr('warn777') });
    }
    else if (worldWrite && worldExec) warnings.push({ severity: 'critical', message: tr('warnWorldWriteExec') });
    else if (worldWrite) warnings.push({ severity: 'high', message: tr('warnWorldWrite') });
    if ((mode & 0o6000) && (has(mode, 'g', 'w') || worldWrite)) warnings.push({ severity: 'high', message: tr('warnSpecialWrite') });
    if ((mode & 0o4000) && target === 'file') warnings.push({ severity: 'medium', message: tr('warnSetuid') });
    if ((mode & 0o2000) && target === 'file') warnings.push({ severity: 'medium', message: tr('warnSetgid') });
    if ((mode & 0o1000) && target === 'file') warnings.push({ severity: 'info', message: tr('warnStickyFile') });
    if (target === 'directory') {
      ['u', 'g', 'o'].forEach(function (cls) {
        if (has(mode, cls, 'r') && !has(mode, cls, 'x')) warnings.push({ severity: 'high', message: tr('warnDirReadNoExec', { className: tr('class_' + cls) }) });
        if (has(mode, cls, 'w') && !has(mode, cls, 'x')) warnings.push({ severity: 'medium', message: tr('warnDirWriteNoExec', { className: tr('class_' + cls) }) });
      });
    }
    if (target === 'file' && !has(mode, 'u', 'w')) warnings.push({ severity: 'info', message: tr('warnOwnerReadOnly') });
    if ((mode & 0o7777) === 0) warnings.push({ severity: 'medium', message: tr('warnNoPerms') });
    return warnings;
  }

  function renderWarnings(warnings) {
    els.warnings.textContent = '';
    if (!warnings.length) {
      var none = document.createElement('p');
      none.className = 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800';
      none.textContent = tr('noWarnings');
      els.warnings.appendChild(none);
      return;
    }
    warnings.forEach(function (warning) {
      var row = document.createElement('div');
      var cls = warning.severity === 'critical' ? 'border-red-300 bg-red-50 text-red-900' : warning.severity === 'high' ? 'border-orange-300 bg-orange-50 text-orange-900' : warning.severity === 'medium' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-sky-200 bg-sky-50 text-sky-900';
      row.className = 'chmod-warning rounded-lg border px-3 py-2 text-sm ' + cls;
      row.setAttribute('data-severity', warning.severity);
      row.textContent = warning.message;
      els.warnings.appendChild(row);
    });
  }

  function renderUmask() {
    var umask = state.umask;
    var fileMode = 0o666 & ~umask;
    var dirMode = 0o777 & ~umask;
    els.umaskResult.textContent = tr('umaskResult', {
      umask: umask.toString(8).padStart(3, '0'),
      file: octal3(fileMode),
      fileSym: symbolicFromMode(fileMode),
      dir: octal3(dirMode),
      dirSym: symbolicFromMode(dirMode),
    });
  }

  function companionModes() {
    var normal = state.mode & 0o777;
    var fileMode;
    var dirMode;
    if (state.target === 'file') {
      fileMode = normal;
      dirMode = normal;
      if (fileMode & 0o444) dirMode |= 0o111;
    } else {
      dirMode = normal;
      fileMode = normal & 0o666;
    }
    return { file: fileMode, dir: dirMode };
  }

  function renderRecursive() {
    var modes = companionModes();
    els.recursive.textContent = '';
    if ((modes.file & 0o002) || (modes.dir & 0o002)) {
      var note = document.createElement('p');
      note.className = 'chmod-recursive-warning rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900';
      note.textContent = tr('recursiveWorldWrite');
      els.recursive.appendChild(note);
    }
    var fileCmd = 'find /path/to/app -type f -exec chmod ' + octal3(modes.file) + ' {} +';
    var dirCmd = 'find /path/to/app -type d -exec chmod ' + octal3(modes.dir) + ' {} +';
    [fileCmd, dirCmd].forEach(function (cmd) {
      var row = document.createElement('code');
      row.className = 'chmod-recursive-cmd block rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800';
      row.textContent = cmd;
      els.recursive.appendChild(row);
    });
  }

  function renderExplanation() {
    els.explain.textContent = '';
    var list = document.createElement('ul');
    list.className = 'space-y-1.5 text-sm text-slate-700';
    ['u', 'g', 'o'].forEach(function (cls) {
      var item = document.createElement('li');
      item.textContent = describeClass(state.mode, cls);
      list.appendChild(item);
    });
    if (state.mode & 0o7000) {
      var special = [];
      if (state.mode & 0o4000) special.push('setuid');
      if (state.mode & 0o2000) special.push('setgid');
      if (state.mode & 0o1000) special.push('sticky');
      var item = document.createElement('li');
      item.textContent = tr('explainSpecial', { bits: special.join(', ') });
      list.appendChild(item);
    }
    els.explain.appendChild(list);
  }

  function renderAccess() {
    els.access.textContent = '';
    var title = document.createElement('p');
    title.className = 'mb-2 text-xs font-medium uppercase tracking-wide text-slate-500';
    title.textContent = tr('accessEffective', { actor: tr('actorLabel_' + state.actor) });
    els.access.appendChild(title);
    [
      ['r', 'perm_read'],
      ['w', 'perm_write'],
      ['x', state.target === 'directory' ? 'perm_traverse' : 'perm_execute'],
    ].forEach(function (rowDef) {
      var allowed = has(state.mode, state.actor, rowDef[0]);
      var row = document.createElement('div');
      row.className = 'chmod-access-row mb-1 flex items-center justify-between rounded-lg border px-3 py-2 text-sm ' + (allowed ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50');
      row.setAttribute('data-permission', rowDef[0]);
      row.setAttribute('data-allowed', allowed ? 'yes' : 'no');
      var name = document.createElement('span');
      name.className = 'font-medium text-slate-700';
      name.textContent = tr(rowDef[1]);
      var status = document.createElement('span');
      status.className = allowed ? 'font-semibold text-emerald-700' : 'font-semibold text-slate-500';
      status.textContent = allowed ? tr('accessAllowed') : tr('accessDenied');
      row.appendChild(name);
      row.appendChild(status);
      els.access.appendChild(row);
    });
  }

  function updateInputs() {
    updating = true;
    els.octal.value = (state.mode & 0o7000) ? octal4(state.mode) : octal3(state.mode);
    els.symbolic.value = symbolicFromMode(state.mode);
    boxes.forEach(function (box) { box.checked = has(state.mode, box.getAttribute('data-class'), box.getAttribute('data-perm')); });
    specialBoxes.forEach(function (box) {
      var bitMap = { suid: 0o4000, sgid: 0o2000, sticky: 0o1000 };
      box.checked = Boolean(state.mode & bitMap[box.getAttribute('data-special')]);
    });
    els.target.value = state.target;
    els.actor.value = state.actor;
    els.umask.value = state.umask.toString(8).padStart(3, '0');
    updating = false;
  }

  function syncHash() {
    var payload = { v: 1, m: octal4(state.mode), t: state.target, u: state.umask.toString(8).padStart(3, '0') };
    history.replaceState(null, '', '#chmod=' + encodeURIComponent(JSON.stringify(payload)));
  }

  function render() {
    var symbolic = symbolicFromMode(state.mode);
    els.outOctal.textContent = octal4(state.mode);
    els.outSymbolic.textContent = symbolic;
    var cmdMode = (state.mode & 0o7000) ? octal4(state.mode) : octal3(state.mode);
    els.command.textContent = 'chmod ' + cmdMode + ' ' + (state.target === 'directory' ? '/path/to/directory' : 'file');
    els.error.textContent = '';
    els.error.classList.add('hidden');
    renderExplanation();
    renderAccess();
    renderWarnings(computeWarnings(state.mode, state.target));
    renderUmask();
    renderRecursive();
    updateInputs();
    syncHash();
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.classList.remove('hidden');
  }

  function copyText(value, button, doneKey, resetKey) {
    if (!value) return;
    function done(copied) {
      if (!copied) return;
      button.textContent = tr(doneKey);
      setTimeout(function () { button.textContent = tr(resetKey); }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(value).then(function () { done(true); }, function () { done(false); });
    else {
      var area = document.createElement('textarea');
      area.value = value;
      document.body.appendChild(area);
      area.select();
      var copied = false;
      try { copied = document.execCommand('copy'); } catch (e) { copied = false; }
      area.remove();
      done(copied);
    }
  }

  els.octal.addEventListener('input', function () {
    if (updating) return;
    var raw = els.octal.value.trim();
    if (!raw || /^[0-7]{1,2}$/.test(raw)) {
      els.error.textContent = '';
      els.error.classList.add('hidden');
      return;
    }
    var parsed = parseOctal(raw);
    if (parsed === null) {
      showError(tr('invalidOctal'));
      return;
    }
    state.mode = parsed;
    render();
  });

  function applySymbolicInput() {
    if (updating) return;
    var raw = els.symbolic.value.trim();
    if (!raw) return;
    var result = applySymbolic(state.mode, raw, state.target, state.umask);
    if (result.error) {
      showError(result.error);
      return;
    }
    state.mode = result.mode;
    render();
  }
  els.symbolic.addEventListener('change', applySymbolicInput);
  els.symbolic.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') applySymbolicInput();
  });

  boxes.forEach(function (box) {
    box.addEventListener('change', function () {
      var mask = classBit(box.getAttribute('data-class'), box.getAttribute('data-perm'));
      state.mode = box.checked ? state.mode | mask : state.mode & ~mask;
      render();
    });
  });

  specialBoxes.forEach(function (box) {
    box.addEventListener('change', function () {
      var bitMap = { suid: 0o4000, sgid: 0o2000, sticky: 0o1000 };
      var mask = bitMap[box.getAttribute('data-special')];
      state.mode = box.checked ? state.mode | mask : state.mode & ~mask;
      render();
    });
  });

  els.actor.addEventListener('change', function () {
    state.actor = ['u', 'g', 'o'].indexOf(els.actor.value) !== -1 ? els.actor.value : 'u';
    render();
  });

  els.target.addEventListener('change', function () {
    state.target = els.target.value === 'directory' ? 'directory' : 'file';
    render();
  });

  els.umask.addEventListener('input', function () {
    var parsed = parseOctal(els.umask.value);
    if (parsed !== null && parsed <= 0o777) {
      state.umask = parsed;
      render();
    }
  });

  root.querySelectorAll('[data-preset]').forEach(function (button) {
    button.addEventListener('click', function () {
      var parsed = parseOctal(button.getAttribute('data-preset'));
      if (parsed !== null) {
        state.mode = parsed;
        if (button.getAttribute('data-preset-target') === 'directory') state.target = 'directory';
        render();
      }
    });
  });

  els.copyCommand.addEventListener('click', function () { copyText(els.command.textContent, els.copyCommand, 'copied', 'copyCommand'); });
  els.copyOctal.addEventListener('click', function () { copyText(octal4(state.mode), els.copyOctal, 'copied', 'copyOctal'); });
  els.share.addEventListener('click', function () { copyText(location.href, els.share, 'copiedLink', 'shareLabel'); });

  function restore() {
    if (!location.hash || location.hash.indexOf('#chmod=') !== 0) return false;
    try {
      var payload = JSON.parse(decodeURIComponent(location.hash.slice(7)));
      var mode = parseOctal(payload.m || '');
      var umask = parseOctal(payload.u || '022');
      if (mode === null) throw new Error('bad mode');
      state.mode = mode;
      state.target = payload.t === 'directory' ? 'directory' : 'file';
      state.umask = umask === null ? 0o022 : umask;
      return true;
    } catch (e) {
      history.replaceState(null, '', location.pathname + location.search);
      return false;
    }
  }

  restore();
  render();
  window.__chmodReady = true;
})();
