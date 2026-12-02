/* cURL Command Studio — parse, explain, edit, convert and safely redact curl commands locally. */
(function () {
  'use strict';

  const root = document.getElementById('curl-root');
  const i18nNode = document.getElementById('curl-i18n');
  if (!root || !i18nNode) return;

  const i18n = JSON.parse(i18nNode.textContent || '{}');
  const MAX_INPUT = 20000;
  const MAX_HEADERS = 100;
  const REDACTED = '[REDACTED]';

  const $ = (selector) => root.querySelector(selector);
  const els = {
    command: $('#curl-command'),
    error: $('#curl-error'),
    method: $('#curl-method'),
    url: $('#curl-url'),
    bodyMode: $('#curl-body-mode'),
    body: $('#curl-body'),
    formFields: $('#curl-form-fields'),
    authType: $('#curl-auth-type'),
    authUser: $('#curl-auth-user'),
    authPass: $('#curl-auth-pass'),
    authToken: $('#curl-auth-token'),
    cookie: $('#curl-cookie'),
    headers: $('#curl-headers'),
    addHeader: $('#curl-add-header'),
    insecure: $('#curl-opt-insecure'),
    location: $('#curl-opt-location'),
    compressed: $('#curl-opt-compressed'),
    include: $('#curl-opt-include'),
    head: $('#curl-opt-head'),
    verbose: $('#curl-opt-verbose'),
    maxTime: $('#curl-max-time'),
    connectTimeout: $('#curl-connect-timeout'),
    proxy: $('#curl-proxy'),
    output: $('#curl-output-file'),
    example: $('#curl-example'),
    converter: $('#curl-converter'),
    conversion: $('#curl-conversion-output'),
    generated: $('#curl-generated'),
    redacted: $('#curl-redacted'),
    shareUrl: $('#curl-share-url'),
    shareExact: $('#curl-share-exact'),
    outMethod: $('#curl-out-method'),
    outUrl: $('#curl-out-url'),
    outHeaders: $('#curl-out-headers'),
    outBody: $('#curl-out-body'),
    outAuth: $('#curl-out-auth'),
    explanation: $('#curl-explanation'),
    security: $('#curl-security'),
    copyGenerated: $('#curl-copy-generated'),
    copyConversion: $('#curl-copy-conversion'),
    copyRedacted: $('#curl-copy-redacted'),
    copyShare: $('#curl-copy-share'),
    clear: $('#curl-clear'),
    copyStatus: $('#curl-copy-status'),
  };

  function t(key, replacements) {
    let value = i18n[key] || key;
    if (replacements) {
      for (const [name, replacement] of Object.entries(replacements)) {
        value = value.replaceAll(`{${name}}`, String(replacement));
      }
    }
    return value;
  }
  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function truncateMiddle(value, max) {
    const text = String(value);
    if (text.length <= max) return text;
    const side = Math.max(1, Math.floor((max - 1) / 2));
    return `${text.slice(0, side)}…${text.slice(-side)}`;
  }
  function byteLength(value) {
    return new TextEncoder().encode(value).length;
  }
  function base64UrlEncode(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    const chunk = 0x8000;
    for (let index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function base64UrlDecode(value) {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  function unicodeBase64(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  function emptyModel() {
    return {
      method: 'GET',
      methodExplicit: false,
      url: '',
      headers: [],
      cookieArgs: [],
      dataItems: [],
      form: [],
      auth: { type: 'none', user: '', pass: '', token: '' },
      options: {
        insecure: false,
        location: false,
        compressed: false,
        include: false,
        head: false,
        verbose: false,
        silent: false,
        showError: false,
        fail: false,
        get: false,
        globoff: false,
        remoteName: false,
        httpVersion: '',
        maxTime: '',
        connectTimeout: '',
        retry: '',
        proxy: '',
        proxyUser: '',
        output: '',
        uploadFile: '',
        cacert: '',
        cert: '',
        key: '',
      },
      unsupported: [],
      parseWarnings: [],
      positions: [],
    };
  }

  function preprocessInput(input) {
    return String(input || '')
      .slice(0, MAX_INPUT)
      .replace(/\r\n/g, '\n')
      .replace(/\\(\r?\n)/g, ' ')
      .replace(/\^(\r?\n)/g, ' ');
  }

  function shellTokens(raw) {
    const tokens = [];
    const warnings = [];
    let current = '';
    let quote = null;
    let hasContent = false;
    const flush = () => {
      if (hasContent || current) tokens.push(current);
      current = '';
      hasContent = false;
    };
    for (let index = 0; index < raw.length; index += 1) {
      const char = raw[index];
      if (quote === 'single') {
        if (char === "'") quote = null;
        else current += char;
        continue;
      }
      if (quote === 'double') {
        if (char === '"') {
          quote = null;
        } else if (char === '\\' && index + 1 < raw.length && ['"', '\\', '$', '`'].includes(raw[index + 1])) {
          current += raw[index + 1];
          index += 1;
        } else {
          current += char;
        }
        continue;
      }
      if (/\s/.test(char)) {
        flush();
        continue;
      }
      if (char === '#' && !hasContent && current === '') {
        while (index + 1 < raw.length && raw[index + 1] !== '\n') index += 1;
        continue;
      }
      if (char === "'") {
        quote = 'single';
        hasContent = true;
        continue;
      }
      if (char === '"') {
        quote = 'double';
        hasContent = true;
        continue;
      }
      if (char === '\\') {
        if (index + 1 < raw.length) {
          current += raw[index + 1];
          hasContent = true;
          index += 1;
        } else {
          warnings.push('trailingBackslash');
        }
        continue;
      }
      current += char;
      hasContent = true;
    }
    if (quote) warnings.push('unbalancedQuote');
    flush();
    return { tokens, warnings };
  }

  const valueOptions = new Map(Object.entries({
    '-X': 'request', '--request': 'request',
    '-H': 'header', '--header': 'header',
    '-A': 'userAgent', '--user-agent': 'userAgent',
    '-e': 'referer', '--referer': 'referer',
    '-d': 'data', '--data': 'data', '--data-ascii': 'data', '--data-raw': 'dataRaw', '--data-binary': 'dataBinary', '--data-urlencode': 'dataUrlencode', '--json': 'dataJson',
    '-F': 'form', '--form': 'form', '--form-string': 'form',
    '-u': 'user', '--user': 'user',
    '-b': 'cookie', '--cookie': 'cookie',
    '-o': 'output', '--output': 'output',
    '-m': 'maxTime', '--max-time': 'maxTime',
    '--connect-timeout': 'connectTimeout',
    '--retry': 'retry',
    '-x': 'proxy', '--proxy': 'proxy',
    '--proxy-user': 'proxyUser',
    '-T': 'uploadFile', '--upload-file': 'uploadFile',
    '--url': 'url',
    '--oauth2-bearer': 'bearer',
    '--cacert': 'cacert',
    '--cert': 'cert',
    '--key': 'key',
  }));
  const flagOptions = new Map(Object.entries({
    '-i': 'include', '--include': 'include',
    '-I': 'head', '--head': 'head',
    '-k': 'insecure', '--insecure': 'insecure',
    '-L': 'location', '--location': 'location',
    '-s': 'silent', '--silent': 'silent',
    '-S': 'showError', '--show-error': 'showError',
    '-v': 'verbose', '--verbose': 'verbose',
    '--compressed': 'compressed',
    '-G': 'get', '--get': 'get',
    '-g': 'globoff', '--globoff': 'globoff',
    '-O': 'remoteName', '--remote-name': 'remoteName',
    '-f': 'fail', '--fail': 'fail',
    '--fail-with-body': 'fail',
    '--http1.1': 'http11', '--http2': 'http2', '--http3': 'http3',
  }));
  const shortFlags = { i: 'include', I: 'head', k: 'insecure', L: 'location', s: 'silent', S: 'showError', v: 'verbose', G: 'get', g: 'globoff', O: 'remoteName', f: 'fail' };

  function applyFlag(model, key) {
    if (key === 'http11') model.options.httpVersion = '1.1';
    else if (key === 'http2') model.options.httpVersion = '2';
    else if (key === 'http3') model.options.httpVersion = '3';
    else if (Object.prototype.hasOwnProperty.call(model.options, key)) model.options[key] = true;
    else model.unsupported.push(key);
  }

  function upsertHeader(model, name, value) {
    const existing = model.headers.find((header) => header.name.toLowerCase() === name.toLowerCase());
    if (existing) existing.value = value;
    else model.headers.push({ name, value });
  }

  function applyValue(model, type, value) {
    if (type === 'request') {
      model.method = value.trim().toUpperCase() || 'GET';
      model.methodExplicit = true;
    } else if (type === 'header') {
      const separator = value.indexOf(':');
      if (separator > 0) model.headers.push({ name: value.slice(0, separator).trim(), value: value.slice(separator + 1).trim() });
      else model.parseWarnings.push('invalidHeader');
    } else if (type === 'userAgent') {
      upsertHeader(model, 'User-Agent', value);
    } else if (type === 'referer') {
      upsertHeader(model, 'Referer', value);
    } else if (type === 'data' || type === 'dataRaw' || type === 'dataBinary' || type === 'dataUrlencode' || type === 'dataJson') {
      model.dataItems.push({ kind: type, value });
    } else if (type === 'form') {
      model.form.push(value);
    } else if (type === 'user') {
      const separator = value.indexOf(':');
      model.auth = { type: 'basic', user: separator >= 0 ? value.slice(0, separator) : value, pass: separator >= 0 ? value.slice(separator + 1) : '', token: '' };
    } else if (type === 'bearer') {
      model.auth = { type: 'bearer', user: '', pass: '', token: value };
    } else if (type === 'cookie') {
      model.cookieArgs.push(value);
    } else if (type === 'url') {
      model.positions.push(value);
    } else if (Object.prototype.hasOwnProperty.call(model.options, type)) {
      model.options[type] = value;
    } else {
      model.unsupported.push(type);
    }
  }

  function parseCurl(input) {
    const model = emptyModel();
    if ((input || '').length > MAX_INPUT) model.parseWarnings.push('inputTruncated');
    const prepared = preprocessInput(input);
    if (/\$\(|`/.test(prepared)) model.parseWarnings.push('shellSubstitution');
    const lexed = shellTokens(prepared);
    model.parseWarnings.push(...lexed.warnings);
    let tokens = lexed.tokens;
    const curlIndex = tokens.findIndex((token) => token === 'curl' || token.endsWith('/curl') || token.endsWith('\\curl.exe') || token === 'curl.exe');
    if (curlIndex < 0) {
      model.error = 'noCurl';
      return model;
    }
    tokens = tokens.slice(curlIndex + 1);
    let endOfOptions = false;
    for (let index = 0; index < tokens.length; index += 1) {
      let token = tokens[index];
      if (endOfOptions) {
        model.positions.push(token);
        continue;
      }
      if (token === '--') {
        endOfOptions = true;
        continue;
      }
      let attachedValue = null;
      if (token.startsWith('--') && token.includes('=')) {
        const equal = token.indexOf('=');
        attachedValue = token.slice(equal + 1);
        token = token.slice(0, equal);
      }
      if (valueOptions.has(token)) {
        let value = attachedValue;
        if (value === null) {
          index += 1;
          value = tokens[index];
        }
        if (value === undefined) model.parseWarnings.push('missingOptionValue');
        else applyValue(model, valueOptions.get(token), value);
        continue;
      }
      if (flagOptions.has(token)) {
        applyFlag(model, flagOptions.get(token));
        continue;
      }
      if (!token.startsWith('--') && token.length > 2) {
        const shortOption = token.slice(0, 2);
        if (valueOptions.has(shortOption)) {
          let value = token.slice(2);
          if (value.startsWith('=')) value = value.slice(1);
          if (value) {
            applyValue(model, valueOptions.get(shortOption), value);
            continue;
          }
        }
      }
      if (/^-[a-zA-Z]{2,}$/.test(token) && !token.startsWith('--')) {
        const chars = token.slice(1).split('');
        if (chars.every((char) => shortFlags[char])) {
          for (const char of chars) applyFlag(model, shortFlags[char]);
          continue;
        }
      }
      if (token.startsWith('-') && token !== '-') {
        model.unsupported.push(token);
        continue;
      }
      model.positions.push(token);
    }
    const hasFileData = model.dataItems.some((item) => {
      if (item.kind === 'data' || item.kind === 'dataBinary') return item.value.startsWith('@');
      if (item.kind === 'dataUrlencode') {
        const value = item.value;
        return value.startsWith('@') || (!value.includes('=') && value.includes('@'));
      }
      return false;
    });
    if (hasFileData) model.parseWarnings.push('dataFileReference');
    if (!model.positions.length) {
      model.error = 'missingUrl';
      return model;
    }
    if (model.positions.length > 1) model.parseWarnings.push('multipleUrls');
    model.url = model.positions[0];
    if (!model.methodExplicit) {
      if (model.options.head) model.method = 'HEAD';
      else if (model.dataItems.length || model.form.length || model.options.uploadFile) model.method = 'POST';
      else model.method = 'GET';
    }
    return model;
  }

  function formUrlEncode(value) {
    return encodeURIComponent(value)
      .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
      .replace(/%20/g, '+');
  }
  function dataItemWireValue(item) {
    if (item.kind !== 'dataUrlencode') return item.value;
    const value = item.value;
    if (value.startsWith('=')) return formUrlEncode(value.slice(1));
    const equal = value.indexOf('=');
    if (equal < 0) {
      if (value.includes('@')) return value;
      return formUrlEncode(value);
    }
    return `${value.slice(0, equal)}=${formUrlEncode(value.slice(equal + 1))}`;
  }
  function bodyText(model) {
    return model.dataItems.map((item) => dataItemWireValue(item)).join('&');
  }
  function hasHeader(model, name) {
    return model.headers.some((header) => header.name.toLowerCase() === name.toLowerCase());
  }
  function effectiveHeaders(model) {
    const headers = model.headers.slice();
    if (model.cookieArgs.length && !headers.some((header) => header.name.toLowerCase() === 'cookie')) {
      headers.push({ name: 'Cookie', value: model.cookieArgs.join('; ') });
    }
    if (model.dataItems.some((item) => item.kind === 'dataJson')) {
      if (!headers.some((header) => header.name.toLowerCase() === 'content-type')) headers.push({ name: 'Content-Type', value: 'application/json' });
      if (!headers.some((header) => header.name.toLowerCase() === 'accept')) headers.push({ name: 'Accept', value: 'application/json' });
    } else if (model.dataItems.length && !headers.some((header) => header.name.toLowerCase() === 'content-type')) {
      headers.push({ name: 'Content-Type', value: 'application/x-www-form-urlencoded' });
    }
    return headers;
  }
  function authHeader(model) {
    if (hasHeader(model, 'Authorization')) return '';
    if (model.auth.type === 'basic') return `Basic ${unicodeBase64(`${model.auth.user}:${model.auth.pass}`)}`;
    if (model.auth.type === 'bearer') return `Bearer ${model.auth.token}`;
    return '';
  }
  function parseUrl(url) {
    try {
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return new URL(url);
      if (url.startsWith('//')) return new URL(`http:${url}`);
      return new URL(`http://${url}`);
    } catch (_) {
      return null;
    }
  }
  function effectiveUrl(model) {
    if (!model.options.get || !model.dataItems.length) return model.url;
    const body = bodyText(model);
    if (!body) return model.url;
    const hashIndex = model.url.indexOf('#');
    const base = hashIndex >= 0 ? model.url.slice(0, hashIndex) : model.url;
    const fragment = hashIndex >= 0 ? model.url.slice(hashIndex) : '';
    const separator = base.includes('?') ? '&' : '?';
    return `${base}${separator}${body}${fragment}`;
  }

  function shellQuote(value) {
    const text = String(value);
    if (text === '') return "''";
    return `'${text.replace(/'/g, `'"'"'`)}'`;
  }
  function buildCurl(model) {
    const parts = ['curl'];
    if (model.methodExplicit || model.method !== 'GET') parts.push(`--request ${shellQuote(model.method)}`);
    if (model.url) parts.push(`--url ${shellQuote(model.url)}`);
    for (const header of model.headers) parts.push(`--header ${shellQuote(`${header.name}: ${header.value}`)}`);
    for (const cookie of model.cookieArgs) parts.push(`--cookie ${shellQuote(cookie)}`);
    if (model.auth.type === 'basic') parts.push(`--user ${shellQuote(`${model.auth.user}:${model.auth.pass}`)}`);
    if (model.auth.type === 'bearer') parts.push(`--oauth2-bearer ${shellQuote(model.auth.token)}`);
    for (const item of model.dataItems) {
      const option = item.kind === 'dataJson' ? '--json' : item.kind === 'dataBinary' ? '--data-binary' : item.kind === 'dataUrlencode' ? '--data-urlencode' : '--data-raw';
      parts.push(`${option} ${shellQuote(item.value)}`);
    }
    for (const field of model.form) parts.push(`--form ${shellQuote(field)}`);
    if (model.options.uploadFile) parts.push(`--upload-file ${shellQuote(model.options.uploadFile)}`);
    const bools = [
      ['insecure', '--insecure'], ['location', '--location'], ['compressed', '--compressed'], ['include', '--include'], ['head', '--head'], ['verbose', '--verbose'], ['silent', '--silent'], ['showError', '--show-error'], ['fail', '--fail'], ['get', '--get'], ['globoff', '--globoff'], ['remoteName', '--remote-name'],
    ];
    for (const [key, flag] of bools) if (model.options[key]) parts.push(flag);
    if (model.options.httpVersion === '1.1') parts.push('--http1.1');
    if (model.options.httpVersion === '2') parts.push('--http2');
    if (model.options.httpVersion === '3') parts.push('--http3');
    if (model.options.maxTime) parts.push(`--max-time ${shellQuote(model.options.maxTime)}`);
    if (model.options.connectTimeout) parts.push(`--connect-timeout ${shellQuote(model.options.connectTimeout)}`);
    if (model.options.retry) parts.push(`--retry ${shellQuote(model.options.retry)}`);
    if (model.options.proxy) parts.push(`--proxy ${shellQuote(model.options.proxy)}`);
    if (model.options.proxyUser) parts.push(`--proxy-user ${shellQuote(model.options.proxyUser)}`);
    if (model.options.output) parts.push(`--output ${shellQuote(model.options.output)}`);
    if (model.options.cacert) parts.push(`--cacert ${shellQuote(model.options.cacert)}`);
    if (model.options.cert) parts.push(`--cert ${shellQuote(model.options.cert)}`);
    if (model.options.key) parts.push(`--key ${shellQuote(model.options.key)}`);
    if (parts.length === 1) return 'curl';
    return parts.map((part, index) => `${index === 0 ? '' : '  '}${part}${index < parts.length - 1 ? ' \\' : ''}`).join('\n');
  }

  function sensitiveKey(key) {
    return /(token|secret|password|passwd|pwd|api[-_]?key|authorization|auth|session|cookie|signature|private[-_]?key|client[-_]?secret|access[-_]?key|refresh)/i.test(key || '');
  }
  function redactJson(value) {
    if (Array.isArray(value)) return value.map(redactJson);
    if (!value || typeof value !== 'object') return value;
    const output = {};
    for (const [key, item] of Object.entries(value)) output[key] = sensitiveKey(key) ? REDACTED : redactJson(item);
    return output;
  }
  function redactBody(text) {
    const trimmed = text.trim();
    if (!trimmed) return text;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.stringify(redactJson(JSON.parse(trimmed)));
      } catch (_) { /* fall through to text redaction */ }
    }
    if (/^[A-Za-z0-9_.~-]+=[^&]*(?:&[A-Za-z0-9_.~-]+=[^&]*)*$/.test(trimmed)) {
      return trimmed.split('&').map((pair) => {
        const equal = pair.indexOf('=');
        const key = pair.slice(0, equal);
        return sensitiveKey(decodeURIComponent(key)) ? `${key}=${REDACTED}` : pair;
      }).join('&');
    }
    return text.replace(/((?:token|secret|password|api[-_]?key|session|signature)["'\s:=]+)([^\s,&}"']+)/gi, `$1${REDACTED}`);
  }
  function redactModel(model) {
    const copy = JSON.parse(JSON.stringify(model));
    delete copy.error;
    copy.headers = copy.headers.map((header) => {
      const name = header.name;
      if (/^authorization$/i.test(name) || /^proxy-authorization$/i.test(name)) {
        const scheme = header.value.match(/^(Bearer|Basic|Digest|Negotiate)\s+/i);
        return { name, value: scheme ? `${scheme[1]} ${REDACTED}` : REDACTED };
      }
      if (/^cookie$/i.test(name)) {
        return { name, value: header.value.split(';').map((part) => {
          const equal = part.indexOf('=');
          return equal >= 0 ? `${part.slice(0, equal + 1)}${REDACTED}` : REDACTED;
        }).join(';') };
      }
      if (sensitiveKey(name)) return { name, value: REDACTED };
      return header;
    });
    copy.cookieArgs = copy.cookieArgs.map((cookie) => cookie.split(';').map((part) => {
      const equal = part.indexOf('=');
      return equal >= 0 ? `${part.slice(0, equal + 1)}${REDACTED}` : REDACTED;
    }).join(';'));
    if (copy.auth.type === 'basic') copy.auth.pass = REDACTED;
    if (copy.auth.type === 'bearer') copy.auth.token = REDACTED;
    if (copy.options.proxyUser) copy.options.proxyUser = REDACTED;
    const parsed = parseUrl(copy.url);
    if (parsed) {
      if (parsed.username) parsed.username = 'redacted';
      if (parsed.password) parsed.password = 'redacted';
      for (const key of Array.from(parsed.searchParams.keys())) {
        if (sensitiveKey(key)) parsed.searchParams.set(key, 'REDACTED');
      }
      copy.url = parsed.toString();
    }
    copy.dataItems = copy.dataItems.map((item) => ({ ...item, value: redactBody(item.value) }));
    copy.form = copy.form.map((field) => {
      const equal = field.indexOf('=');
      if (equal < 0) return field;
      const name = field.slice(0, equal);
      return sensitiveKey(name) ? `${name}=${REDACTED}` : field;
    });
    return copy;
  }

  function headerEntries(model) {
    const headers = effectiveHeaders(model).map((header) => [header.name, header.value]);
    const computedAuth = authHeader(model);
    if (computedAuth) headers.push(['Authorization', computedAuth]);
    return headers;
  }
  function objectHeaders(model, redacted) {
    const entries = headerEntries(model);
    const output = {};
    for (const [name, value] of entries) output[name] = redacted && sensitiveKey(name) ? REDACTED : value;
    return output;
  }
  function jsString(value) {
    return JSON.stringify(String(value));
  }
  function pyString(value) {
    return JSON.stringify(String(value));
  }
  function formatObjectJs(entries, indent) {
    if (!entries.length) return '{}';
    return `{\n${entries.map(([key, value]) => `${indent}${jsString(key)}: ${jsString(value)}`).join(',\n')}\n${indent.slice(2)}}`;
  }
  function formatObjectPy(entries, indent, closeIndent) {
    if (!entries.length) return '{}';
    const close = closeIndent === undefined ? indent.slice(2) : closeIndent;
    return `{\n${entries.map(([key, value]) => `${indent}${pyString(key)}: ${pyString(value)}`).join(',\n')}\n${close}}`;
  }
  function psString(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
  }

  function parseMultipartField(field) {
    const equal = field.indexOf('=');
    if (equal < 0) return { kind: 'text', name: field, value: '' };
    const name = field.slice(0, equal);
    const value = field.slice(equal + 1);
    if (value.startsWith('@') || value.startsWith('<')) {
      const parts = value.slice(1).split(';');
      const path = parts[0];
      const filenameParam = parts.find((part) => part.startsWith('filename='));
      const filename = filenameParam ? filenameParam.slice('filename='.length) : path.split(/[\/]/).pop() || 'file';
      return { kind: 'file', name, path, filename, textMode: value.startsWith('<') };
    }
    return { kind: 'text', name, value };
  }
  function multipartFields(model) {
    return model.form.map(parseMultipartField);
  }
  function appendFormSetup(setup, model, nodeMode) {
    const parts = multipartFields(model);
    if (!parts.length) return;
    setup.push('const formData = new FormData();');
    for (const part of parts) {
      if (part.kind === 'file') {
        if (nodeMode) {
          setup.push(`formData.append(${jsString(part.name)}, new Blob([await fs.readFile(${jsString(part.path)})]), ${jsString(part.filename)});`);
        } else {
          setup.push(`// Browser security requires the user to choose ${part.path} with a file input.`);
          setup.push(`formData.append(${jsString(part.name)}, fileInput.files[0], ${jsString(part.filename)});`);
        }
      } else {
        setup.push(`formData.append(${jsString(part.name)}, ${jsString(part.value)});`);
      }
    }
  }
  function convertFetch(model, nodeMode = false) {
    const headers = headerEntries(model);
    const setup = [];
    appendFormSetup(setup, model, nodeMode);
    const lines = [`fetch(${jsString(effectiveUrl(model))}, {`];
    lines.push(`  method: ${jsString(model.method)},`);
    if (headers.length) lines.push(`  headers: ${formatObjectJs(headers, '    ')},`);
    const body = bodyText(model);
    if (model.form.length) lines.push('  body: formData,');
    else if (body && !model.options.get) lines.push(`  body: ${jsString(body)},`);
    lines.push('});');
    return setup.concat(lines).join('\n');
  }
  function convertNode(model) {
    const needsFs = multipartFields(model).some((part) => part.kind === 'file');
    const imports = needsFs ? 'import fs from "node:fs/promises";\n\n' : '';
    return `// Node.js 18+\n${imports}${convertFetch(model, true)}`;
  }
  function convertPython(model) {
    const headers = headerEntries(model);
    const formParts = multipartFields(model);
    const fileParts = formParts.filter((part) => part.kind === 'file');
    const textParts = formParts.filter((part) => part.kind === 'text');
    const setup = [];
    if (fileParts.length) {
      setup.push('files = {');
      for (const part of fileParts) setup.push(`    ${pyString(part.name)}: open(${pyString(part.path)}, "rb"),`);
      setup.push('}');
    }
    if (textParts.length) {
      setup.push('data = {');
      for (const part of textParts) setup.push(`    ${pyString(part.name)}: ${pyString(part.value)},`);
      setup.push('}');
    }
    const args = [pyString(model.method), pyString(effectiveUrl(model))];
    if (headers.length) args.push(`headers=${formatObjectPy(headers, '        ', '    ')}`);
    const body = bodyText(model);
    if (body && !model.options.get) args.push(`data=${pyString(body)}`);
    else if (textParts.length) args.push('data=data');
    if (fileParts.length) args.push('files=files');
    if (model.options.maxTime) args.push(`timeout=${Number(model.options.maxTime) || pyString(model.options.maxTime)}`);
    if (model.options.insecure) args.push('verify=False');
    if (model.options.proxy) args.push(`proxies={"http": ${pyString(model.options.proxy)}, "https": ${pyString(model.options.proxy)}}`);
    const lines = ['import requests', ''];
    if (setup.length) lines.push(...setup, '');
    lines.push('response = requests.request(', `    ${args.join(',\n    ')}`, ')', 'print(response.status_code)', 'print(response.text)');
    if (fileParts.length) lines.push('for handle in files.values():', '    handle.close()');
    return lines.join('\n');
  }
  function convertPowerShell(model) {
    const headers = headerEntries(model);
    const setup = [];
    const formParts = multipartFields(model);
    if (formParts.length) {
      setup.push('$form = @{');
      for (const part of formParts) {
        if (part.kind === 'file') setup.push(`    ${psString(part.name)} = Get-Item ${psString(part.path)}`);
        else setup.push(`    ${psString(part.name)} = ${psString(part.value)}`);
      }
      setup.push('}', '');
    }
    const lines = [`Invoke-WebRequest -Method ${model.method} -Uri ${psString(effectiveUrl(model))}`];
    if (headers.length) {
      lines.push('  -Headers @{');
      for (const [name, value] of headers) lines.push(`    ${psString(name)} = ${psString(value)}`);
      lines.push('  }');
    }
    const body = bodyText(model);
    if (formParts.length) lines.push('  -Form $form');
    else if (body && !model.options.get) lines.push(`  -Body ${psString(body)}`);
    if (model.options.insecure) lines.push('  -SkipCertificateCheck');
    setup.push(lines.join(' `\n'));
    return setup.join('\n');
  }
  function convertWget(model) {
    if (model.form.length) {
      return '# wget does not provide a direct multipart/form-data equivalent for this curl command.\n# Use the generated curl, Python or PowerShell version instead.';
    }
    const parts = ['wget'];
    if (model.method !== 'GET') parts.push(`--method=${shellQuote(model.method)}`);
    for (const [name, value] of headerEntries(model)) parts.push(`--header=${shellQuote(`${name}: ${value}`)}`);
    const body = bodyText(model);
    if (body && !model.options.get) parts.push(`--body-data=${shellQuote(body)}`);
    if (model.options.insecure) parts.push('--no-check-certificate');
    if (model.options.output) parts.push(`--output-document=${shellQuote(model.options.output)}`);
    if (model.url) parts.push(shellQuote(effectiveUrl(model)));
    return parts.join(' \\n  ');
  }
  function convert(model, target) {
    if (target === 'python') return convertPython(model);
    if (target === 'node') return convertNode(model);
    if (target === 'powershell') return convertPowerShell(model);
    if (target === 'wget') return convertWget(model);
    return convertFetch(model);
  }

  function validateModel(model) {
    const problems = [];
    if (!model.url) problems.push('missingUrl');
    else {
      const parsed = parseUrl(model.url);
      if (!parsed) problems.push('invalidUrl');
      else {
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(model.url)) problems.push('missingScheme');
        if (!['http:', 'https:'].includes(parsed.protocol)) problems.push('nonHttpScheme');
      }
    }
    if (!/^[A-Z][A-Z0-9-]*$/.test(model.method)) problems.push('invalidMethod');
    const duplicateNames = new Set();
    const seen = new Set();
    for (const header of model.headers) {
      const key = header.name.toLowerCase();
      if (seen.has(key)) duplicateNames.add(header.name);
      seen.add(key);
      if (!header.name || /[\r\n]/.test(header.name) || /[\r\n]/.test(header.value)) problems.push('invalidHeader');
    }
    if (duplicateNames.size) problems.push('duplicateHeaders');
    if (model.headers.length > MAX_HEADERS) problems.push('tooManyHeaders');
    if (model.options.get && bodyText(model) && model.method !== 'GET') problems.push('getWithMethod');
    if (model.form.length && model.dataItems.length) problems.push('mixedBodyTypes');
    return Array.from(new Set(problems));
  }

  function securityFindings(model) {
    const findings = [];
    const parsed = parseUrl(model.url);
    const add = (severity, key) => findings.push({ severity, key });
    if (model.options.insecure) add('high', 'warningInsecure');
    if (parsed) {
      if (parsed.username || parsed.password) add('high', 'warningUrlCredentials');
      const sensitiveParams = Array.from(parsed.searchParams.keys()).filter(sensitiveKey);
      if (sensitiveParams.length) add('high', 'warningSensitiveQuery');
      if (parsed.protocol === 'http:' && (model.auth.type !== 'none' || hasHeader(model, 'Authorization') || bodyText(model))) add('high', 'warningPlainHttp');
    }
    if (hasHeader(model, 'Authorization') || model.auth.type !== 'none') add('medium', 'warningAuthPresent');
    if (hasHeader(model, 'Cookie') || model.cookieArgs.length) add('medium', 'warningCookiesPresent');
    if (model.options.proxyUser) add('high', 'warningProxyCredentials');
    const body = bodyText(model);
    if (body) {
      try {
        const parsedBody = JSON.parse(body);
        const scan = (value) => {
          if (!value || typeof value !== 'object') return false;
          return Object.entries(value).some(([key, item]) => sensitiveKey(key) || scan(item));
        };
        if (scan(parsedBody)) add('medium', 'warningSensitiveBody');
      } catch (_) {
        if (/(token|secret|password|api[-_]?key|session)/i.test(body)) add('medium', 'warningSensitiveBody');
      }
    }
    if (model.parseWarnings.includes('shellSubstitution')) add('medium', 'warningShellSubstitution');
    if (model.options.cert || model.options.key) add('low', 'warningClientCertificate');
    return findings;
  }

  function flagLabel(key) {
    return {
      insecure: '--insecure / -k', location: '--location / -L', compressed: '--compressed', include: '--include / -i', head: '--head / -I', verbose: '--verbose / -v', silent: '--silent / -s', showError: '--show-error / -S', fail: '--fail / -f', get: '--get / -G', globoff: '--globoff / -g', remoteName: '--remote-name / -O',
    }[key] || key;
  }
  function explain(model) {
    const items = [];
    items.push(t('explainRequest', { method: model.method, url: truncateMiddle(model.url, 120) }));
    if (!model.methodExplicit && model.method !== 'GET') items.push(t('explainInferredMethod', { method: model.method }));
    const headers = effectiveHeaders(model);
    if (headers.length) items.push(t('explainHeaders', { count: headers.length }));
    if (bodyText(model)) items.push(t('explainBody', { bytes: byteLength(bodyText(model)) }));
    if (model.form.length) items.push(t('explainForm', { count: model.form.length }));
    if (model.auth.type !== 'none') items.push(t('explainAuth', { type: model.auth.type }));
    for (const key of ['insecure', 'location', 'compressed', 'include', 'head', 'verbose', 'silent', 'showError', 'fail', 'get', 'globoff', 'remoteName']) {
      if (model.options[key]) items.push(t(`explain_${key}`, { flag: flagLabel(key) }));
    }
    if (model.options.maxTime) items.push(t('explainMaxTime', { value: model.options.maxTime }));
    if (model.options.connectTimeout) items.push(t('explainConnectTimeout', { value: model.options.connectTimeout }));
    if (model.options.retry) items.push(t('explainRetry', { value: model.options.retry }));
    if (model.options.proxy) items.push(t('explainProxy', { value: model.options.proxy }));
    if (model.options.output) items.push(t('explainOutput', { value: model.options.output }));
    if (model.options.uploadFile) items.push(t('explainUpload', { value: model.options.uploadFile }));
    if (model.options.httpVersion) items.push(t('explainHttpVersion', { value: model.options.httpVersion }));
    if (model.unsupported.length) items.push(t('explainUnsupported', { flags: model.unsupported.join(', ') }));
    return items;
  }

  function setError(message) {
    if (!message) {
      els.error.textContent = '';
      els.error.classList.add('hidden');
    } else {
      els.error.textContent = message;
      els.error.classList.remove('hidden');
    }
  }
  function renderHeaders(model) {
    els.headers.textContent = '';
    model.headers.forEach((header, index) => {
      const row = node('div', 'mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]');
      const name = node('input', 'curl-header-name w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500');
      name.value = header.name;
      name.dataset.index = String(index);
      name.setAttribute('aria-label', t('headerNameLabel', { number: index + 1 }));
      const value = node('input', 'curl-header-value w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500');
      value.value = header.value;
      value.dataset.index = String(index);
      value.setAttribute('aria-label', t('headerValueLabel', { number: index + 1 }));
      const remove = node('button', 'curl-remove-header rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100', t('removeHeader'));
      remove.type = 'button';
      remove.dataset.index = String(index);
      row.append(name, value, remove);
      els.headers.append(row);
    });
  }
  function renderBuilder(model) {
    els.method.value = model.method;
    els.url.value = model.url;
    els.body.value = bodyText(model);
    els.formFields.value = model.form.join('\n');
    els.authType.value = model.auth.type;
    els.authUser.value = model.auth.user;
    els.authPass.value = model.auth.pass;
    els.authToken.value = model.auth.token;
    els.cookie.value = model.cookieArgs.join('; ');
    els.insecure.checked = model.options.insecure;
    els.location.checked = model.options.location;
    els.compressed.checked = model.options.compressed;
    els.include.checked = model.options.include;
    els.head.checked = model.options.head;
    els.verbose.checked = model.options.verbose;
    els.maxTime.value = model.options.maxTime;
    els.connectTimeout.value = model.options.connectTimeout;
    els.proxy.value = model.options.proxy;
    els.output.value = model.options.output;
    if (model.dataItems.some((item) => item.kind === 'dataJson')) els.bodyMode.value = 'json';
    else if (model.dataItems.some((item) => item.kind === 'dataBinary')) els.bodyMode.value = 'binary';
    else if (model.dataItems.length) els.bodyMode.value = 'raw';
    else els.bodyMode.value = 'none';
    renderHeaders(model);
    updateAuthVisibility();
  }
  function updateAuthVisibility() {
    const type = els.authType.value;
    $('#curl-basic-fields').classList.toggle('hidden', type !== 'basic');
    $('#curl-bearer-fields').classList.toggle('hidden', type !== 'bearer');
    $('#curl-auth-user').disabled = type !== 'basic';
    $('#curl-auth-pass').disabled = type !== 'basic';
    $('#curl-auth-token').disabled = type !== 'bearer';
  }

  function renderDerived(model) {
    const headers = effectiveHeaders(model);
    const body = bodyText(model);
    els.outMethod.textContent = model.method || '—';
    els.outUrl.textContent = effectiveUrl(model) || '—';
    els.outHeaders.textContent = String(headers.length);
    els.outBody.textContent = body ? t('bytesValue', { bytes: byteLength(body) }) : t('noneValue');
    els.outAuth.textContent = model.auth.type === 'none' ? (hasHeader(model, 'Authorization') ? 'Authorization header' : t('noneValue')) : model.auth.type;

    els.explanation.textContent = '';
    for (const item of explain(model)) els.explanation.append(node('li', 'leading-relaxed', item));

    els.security.textContent = '';
    const validation = validateModel(model);
    for (const key of validation) els.security.append(node('li', 'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800', t(`validation_${key}`)));
    for (const key of model.parseWarnings) els.security.append(node('li', 'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800', t(`parse_${key}`)));
    for (const finding of securityFindings(model)) {
      const color = finding.severity === 'high' ? 'bg-red-50 text-red-800' : finding.severity === 'medium' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700';
      els.security.append(node('li', `rounded-lg px-3 py-2 text-sm ${color}`, t(finding.key)));
    }
    if (!validation.length && !model.parseWarnings.length && !securityFindings(model).length) {
      els.security.append(node('li', 'rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800', t('noSecurityIssues')));
    }

    const generated = buildCurl(model);
    els.generated.textContent = generated;
    const redactedModel = redactModel(model);
    els.redacted.textContent = buildCurl(redactedModel);
    els.conversion.textContent = convert(model, els.converter.value);
    const shareCommand = els.shareExact.checked ? generated : buildCurl(redactedModel);
    const payload = JSON.stringify({ v: 1, c: shareCommand.slice(0, MAX_INPUT) });
    els.shareUrl.value = `${location.origin}${location.pathname}#curl=${base64UrlEncode(payload)}`;
  }

  function parseAndRender(pushError) {
    const model = parseCurl(els.command.value);
    if (model.error) {
      setError(t(`error_${model.error}`));
      renderDerived(model);
      renderBuilder(model);
      return model;
    }
    const validation = validateModel(model);
    const fatalValidation = validation.find((key) => ['missingUrl', 'invalidUrl', 'invalidMethod', 'invalidHeader'].includes(key));
    setError(fatalValidation ? t(`error_${fatalValidation}`) : '');
    renderBuilder(model);
    renderDerived(model);
    if (pushError) return model;
    return model;
  }

  function currentModelFromBuilder() {
    const model = parseCurl(els.command.value);
    if (model.error) return model;
    model.method = (els.method.value || 'GET').trim().toUpperCase();
    model.methodExplicit = true;
    model.url = els.url.value.trim();
    const mode = els.bodyMode.value;
    const body = els.body.value;
    model.dataItems = body ? [{ kind: mode === 'json' ? 'dataJson' : mode === 'binary' ? 'dataBinary' : 'dataRaw', value: body }] : [];
    model.form = els.formFields.value.split('\n').map((line) => line.trim()).filter(Boolean);
    const authType = els.authType.value;
    model.auth = authType === 'basic'
      ? { type: 'basic', user: els.authUser.value, pass: els.authPass.value, token: '' }
      : authType === 'bearer'
        ? { type: 'bearer', user: '', pass: '', token: els.authToken.value }
        : { type: 'none', user: '', pass: '', token: '' };
    model.cookieArgs = els.cookie.value.trim() ? [els.cookie.value.trim()] : [];
    model.options.insecure = els.insecure.checked;
    model.options.location = els.location.checked;
    model.options.compressed = els.compressed.checked;
    model.options.include = els.include.checked;
    model.options.head = els.head.checked;
    model.options.verbose = els.verbose.checked;
    model.options.maxTime = els.maxTime.value.trim();
    model.options.connectTimeout = els.connectTimeout.value.trim();
    model.options.proxy = els.proxy.value.trim();
    model.options.output = els.output.value.trim();
    els.command.value = buildCurl(model);
    renderDerived(model);
    return model;
  }

  function copyText(text, button) {
    const done = () => {
      els.copyStatus.textContent = t('copied');
      window.setTimeout(() => { els.copyStatus.textContent = ''; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
    if (button) button.blur();
  }
  function fallbackCopy(text, done) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try { document.execCommand('copy'); done(); } catch (_) { /* copying is best-effort */ }
    area.remove();
  }

  function restore() {
    const match = location.hash.match(/^#curl=([A-Za-z0-9_-]+)/);
    if (!match) return false;
    try {
      const decoded = JSON.parse(base64UrlDecode(match[1]));
      if (decoded && decoded.v === 1 && typeof decoded.c === 'string' && decoded.c.length <= MAX_INPUT) {
        els.command.value = decoded.c;
        return true;
      }
    } catch (_) {
      history.replaceState(null, '', location.pathname);
    }
    return false;
  }

  const examples = {
    basic: "curl 'https://api.example.com/v1/status'",
    json: "curl -X POST 'https://api.example.com/v1/users' -H 'Content-Type: application/json' --data-raw '{\"name\":\"Ada\",\"role\":\"admin\"}'",
    auth: "curl 'https://api.example.com/v1/me' -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.example.signature' -H 'Accept: application/json'",
    multipart: "curl -X POST 'https://api.example.com/upload' -F 'file=@report.pdf' -F 'description=Quarterly report'",
    unreliable: "curl -skL --compressed 'http://user:pass@example.com/login?token=secret123' -u 'demo:password' --data-raw 'username=demo&password=secret'",
  };

  els.command.addEventListener('input', () => parseAndRender());
  els.example.addEventListener('change', () => {
    if (examples[els.example.value]) {
      els.command.value = examples[els.example.value];
      parseAndRender();
    }
  });
  for (const el of [els.method, els.url, els.bodyMode, els.body, els.formFields, els.authType, els.authUser, els.authPass, els.authToken, els.cookie, els.insecure, els.location, els.compressed, els.include, els.head, els.verbose, els.maxTime, els.connectTimeout, els.proxy, els.output]) {
    el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => currentModelFromBuilder());
  }
  els.authType.addEventListener('change', updateAuthVisibility);
  els.headers.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const model = parseCurl(els.command.value);
    const index = Number(target.dataset.index);
    if (!model.headers[index]) return;
    if (target.classList.contains('curl-header-name')) model.headers[index].name = target.value;
    if (target.classList.contains('curl-header-value')) model.headers[index].value = target.value;
    els.command.value = buildCurl(model);
    renderDerived(model);
  });
  els.headers.addEventListener('click', (event) => {
    const target = event.target.closest('.curl-remove-header');
    if (!target) return;
    const model = parseCurl(els.command.value);
    model.headers.splice(Number(target.dataset.index), 1);
    els.command.value = buildCurl(model);
    renderBuilder(model);
    renderDerived(model);
  });
  els.addHeader.addEventListener('click', () => {
    const model = parseCurl(els.command.value);
    model.headers.push({ name: 'X-Custom-Header', value: 'value' });
    els.command.value = buildCurl(model);
    renderBuilder(model);
    renderDerived(model);
  });
  els.converter.addEventListener('change', () => renderDerived(parseCurl(els.command.value)));
  els.shareExact.addEventListener('change', () => renderDerived(parseCurl(els.command.value)));
  els.copyGenerated.addEventListener('click', () => copyText(els.generated.textContent, els.copyGenerated));
  els.copyConversion.addEventListener('click', () => copyText(els.conversion.textContent, els.copyConversion));
  els.copyRedacted.addEventListener('click', () => copyText(els.redacted.textContent, els.copyRedacted));
  els.copyShare.addEventListener('click', () => copyText(els.shareUrl.value, els.copyShare));
  els.clear.addEventListener('click', () => {
    els.command.value = '';
    parseAndRender();
    els.command.focus();
  });

  if (!restore()) els.command.value = examples.json;
  parseAndRender();
  window.__curlStudioReady = true;
})();
