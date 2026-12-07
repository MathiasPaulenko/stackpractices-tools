/* OpenAPI Breaking Change Diff — standalone Node CLI, zero dependencies.
   Compares two OpenAPI specs (JSON or YAML) and prints a markdown report of
   every change classified as breaking, review, non-breaking or informational,
   ready to paste into a pull request. Designed for CI:

     exit 0 — no breaking changes detected
     exit 1 — breaking changes detected, or input/usage error (stderr says which)

   The comparison engine is a verbatim port of the browser tool at
   https://stackpractices.com/tools/openapi-breaking-change-diff/ — same rules,
   same classification. One intentional divergence: the web parses YAML with
   js-yaml, while this dependency-free script ships a YAML subset parser that
   covers typical OpenAPI specs (block maps/sequences, flow collections, block
   scalars, quoted/plain scalars) and rejects unsupported constructs — anchors,
   aliases, tags, multi-document streams — with an explicit error instead of
   parsing them wrong. */


/* ---------------- YAML subset parser ---------------- */

class YamlParseError extends Error {
  constructor(message, line) {
    super(message);
    this.line = line;
  }
}

function yamlError(message, line) {
  return new YamlParseError(`${message} (line ${line.num + 1})`, line.num + 1);
}

function stripYamlComment(text) {
  let single = false;
  let double = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (single) { if (ch === "'") single = false; continue; }
    if (double) { if (ch === '\\') { i += 1; } else if (ch === '"') double = false; continue; }
    if (ch === "'") single = true;
    else if (ch === '"') double = true;
    else if (ch === '#' && (i === 0 || text[i - 1] === ' ' || text[i - 1] === '\t')) {
      return text.slice(0, i).replace(/\s+$/, '');
    }
  }
  return text;
}

function splitYamlKey(text) {
  // finds the ': ' or trailing ':' that separates a mapping key from its value,
  // respecting quotes and flow collections
  if (!text) return null;
  let single = false;
  let double = false;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (single) { if (ch === "'") single = false; continue; }
    if (double) { if (ch === '\\') { i += 1; } else if (ch === '"') double = false; continue; }
    if (ch === "'") { single = true; continue; }
    if (ch === '"') { double = true; continue; }
    if (ch === '[' || ch === '{') { depth += 1; continue; }
    if (ch === ']' || ch === '}') { depth -= 1; continue; }
    if (ch === ':' && depth === 0 && (i + 1 >= text.length || text[i + 1] === ' ')) {
      return { key: text.slice(0, i).trim(), rest: text.slice(i + 1).trim() };
    }
  }
  return null;
}

function parseYamlScalar(text, line) {
  if (text === '' || text === '~' || text === 'null' || text === 'Null' || text === 'NULL') return null;
  if (text === 'true' || text === 'True' || text === 'TRUE') return true;
  if (text === 'false' || text === 'False' || text === 'FALSE') return false;
  if (/^-?(0|[1-9][0-9]*)$/.test(text)) {
    const n = Number(text);
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/.test(text) && /[.eE]/.test(text)) return Number(text);
  if (text.startsWith('"')) {
    if (!text.endsWith('"') || text.length < 2) throw yamlError('unterminated double-quoted scalar', line);
    try {
      return JSON.parse(text);
    } catch (_) {
      throw yamlError('invalid double-quoted scalar', line);
    }
  }
  if (text.startsWith("'")) {
    if (!text.endsWith("'") || text.length < 2) throw yamlError('unterminated single-quoted scalar', line);
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return text;
}

function splitFlowItems(text) {
  const items = [];
  let single = false;
  let double = false;
  let depth = 0;
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (single) { current += ch; if (ch === "'") single = false; continue; }
    if (double) { current += ch; if (ch === '\\') { current += text[i + 1] || ''; i += 1; } else if (ch === '"') double = false; continue; }
    if (ch === "'") { single = true; current += ch; continue; }
    if (ch === '"') { double = true; current += ch; continue; }
    if (ch === '[' || ch === '{') { depth += 1; current += ch; continue; }
    if (ch === ']' || ch === '}') { depth -= 1; current += ch; continue; }
    if (ch === ',' && depth === 0) { items.push(current.trim()); current = ''; continue; }
    current += ch;
  }
  if (current.trim() !== '') items.push(current.trim());
  return items;
}

function parseYamlFlowOrScalar(text, line) {
  if (text.startsWith('[')) {
    if (!text.endsWith(']')) throw yamlError('unterminated flow sequence', line);
    const inner = text.slice(1, -1).trim();
    if (inner === '') return [];
    return splitFlowItems(inner).map((item) => parseYamlFlowOrScalar(item, line));
  }
  if (text.startsWith('{')) {
    if (!text.endsWith('}')) throw yamlError('unterminated flow mapping', line);
    const inner = text.slice(1, -1).trim();
    if (inner === '') return {};
    const out = {};
    for (const item of splitFlowItems(inner)) {
      const kv = splitYamlKey(item);
      if (!kv) throw yamlError(`invalid flow mapping entry: ${item}`, line);
      out[parseYamlKey(kv.key)] = parseYamlFlowOrScalar(kv.rest, line);
    }
    return out;
  }
  return parseYamlScalar(text, line);
}

function parseYamlKey(text) {
  if (text.startsWith('"') || text.startsWith("'")) return parseYamlScalar(text, { num: 0 });
  return text;
}

function yamlLines(source) {
  const raw = source.replace(/^﻿/, '').split(/\r\n|\r|\n/);
  const lines = [];
  for (let num = 0; num < raw.length; num += 1) {
    const text = raw[num];
    if (/^%/.test(text)) continue; // directives
    if (num === 0 && text.trim() === '---') continue;
    if (text.trim() === '---') throw yamlError('multi-document YAML is not supported — pass a single-document spec', { num });
    if (text.trim() === '...') continue;
    lines.push({ num, raw: text });
  }
  return lines;
}

function parseYamlSubset(source) {
  const lines = yamlLines(source);

  function significant() {
    const out = [];
    for (let i = 0; i < lines.length; i += 1) {
      const stripped = stripYamlComment(lines[i].raw);
      if (stripped.trim() === '') continue;
      if (/^\t/.test(stripped)) throw yamlError('tab indentation is invalid in YAML', lines[i]);
      const indent = stripped.length - stripped.replace(/^ +/, '').length;
      out.push({ num: lines[i].num, indent, text: stripped.trim() });
    }
    return out;
  }

  function collectBlockScalar(items, index, parentIndent) {
    const blockLines = [];
    let i = index;
    let blockIndent = null;
    while (i < items.length) {
      const item = items[i];
      if (blockIndent === null) {
        if (item.indent <= parentIndent) break;
        blockIndent = item.indent;
      }
      if (item.indent < blockIndent) break;
      blockLines.push(' '.repeat(Math.max(0, item.indent - blockIndent)) + item.text);
      i += 1;
    }
    return { lines: blockLines, next: i };
  }

  function foldBlockScalar(blockLines, indicator) {
    const keep = indicator.includes('+');
    const strip = indicator.includes('-');
    const literal = indicator.startsWith('|');
    let text;
    if (literal) {
      text = blockLines.join('\n') + '\n';
    } else {
      text = blockLines.join(' ') + '\n';
    }
    if (strip) return text.replace(/\n+$/, '');
    if (!keep) return text.replace(/\n+$/, '') + '\n';
    return text;
  }

  function parseSeq(items, index, indent) {
    const list = [];
    let i = index;
    while (i < items.length) {
      const item = items[i];
      if (item.indent !== indent || !(item.text.startsWith('- ') || item.text === '-')) break;
      const rest = item.text === '-' ? '' : item.text.slice(2).trim();
      if (rest === '') {
        if (i + 1 < items.length && items[i + 1].indent > indent) {
          const child = parseBlock(items, i + 1, items[i + 1].indent);
          list.push(child.value);
          i = child.next;
        } else {
          list.push(null);
          i += 1;
        }
        continue;
      }
      if (/^[|>][+-]?$/.test(rest)) {
        const collected = collectBlockScalar(items, i + 1, indent);
        list.push(foldBlockScalar(collected.lines, rest));
        i = collected.next;
        continue;
      }
      const kv = splitYamlKey(rest);
      if (kv) {
        // inline map start: "- key: value", continued by deeper sibling entries
        const obj = {};
        const mapIndent = indent + 2;
        i = applyMapEntry(obj, rest, items, i, mapIndent);
        while (i < items.length && items[i].indent === mapIndent && !(items[i].text.startsWith('- ') || items[i].text === '-')) {
          i = applyMapEntry(obj, items[i].text, items, i, mapIndent);
        }
        list.push(obj);
        continue;
      }
      list.push(parseYamlFlowOrScalar(rest, items[i]));
      i += 1;
    }
    return { value: list, next: i };
  }

  function applyMapEntry(obj, text, items, index, continuationIndent) {
    const kv = splitYamlKey(text);
    if (!kv) throw yamlError(`expected a mapping entry, got: ${text}`, items[index]);
    const key = parseYamlKey(kv.key);
    const parentIndent = items[index].indent;
    if (kv.rest === '') {
      // nested block, sequence at same-or-deeper indent (YAML quirk), or null
      if (index + 1 < items.length && items[index + 1].indent > parentIndent) {
        const child = parseBlock(items, index + 1, items[index + 1].indent);
        obj[key] = child.value;
        return child.next;
      }
      if (index + 1 < items.length && items[index + 1].indent === parentIndent
          && (items[index + 1].text.startsWith('- ') || items[index + 1].text === '-')) {
        const child = parseSeq(items, index + 1, parentIndent);
        obj[key] = child.value;
        return child.next;
      }
      obj[key] = null;
      return index + 1;
    }
    if (/^[|>][+-]?$/.test(kv.rest)) {
      const collected = collectBlockScalar(items, index + 1, parentIndent);
      obj[key] = foldBlockScalar(collected.lines, kv.rest);
      return collected.next;
    }
    obj[key] = parseYamlFlowOrScalar(kv.rest, items[index]);
    return index + 1;
  }

  function parseMap(items, index, indent) {
    const obj = {};
    let i = index;
    while (i < items.length) {
      const item = items[i];
      if (item.indent !== indent || item.text.startsWith('- ') || item.text === '-') break;
      i = applyMapEntry(obj, item.text, items, i, indent + 2);
    }
    return { value: obj, next: i };
  }

  function parseBlock(items, index, indent) {
    if (index >= items.length) return { value: null, next: index };
    const isSeq = items[index].text.startsWith('- ') || items[index].text === '-';
    return isSeq ? parseSeq(items, index, indent) : parseMap(items, index, indent);
  }

  const items = significant();
  if (items.length === 0) return null;
  for (const item of items) {
    if (/(^|\s)[&*][A-Za-z0-9_-]+/.test(item.text) || /^!/.test(item.text) || /\s![A-Za-z]/.test(item.text)) {
      throw yamlError('YAML anchors, aliases and tags are not supported by this dependency-free parser — convert the spec to plain YAML or JSON first', item);
    }
  }
  const result = parseBlock(items, 0, items[0].indent);
  if (result.next < items.length) {
    throw yamlError('inconsistent indentation — could not parse the whole document', items[result.next]);
  }
  return result.value;
}

/* ---------------- input parsing ---------------- */

function parseSpecText(text, fileName) {
  const trimmed = text.trim();
  if (trimmed === '') throw new Error(`${fileName}: file is empty`);
  try {
    return { doc: JSON.parse(trimmed), format: 'JSON' };
  } catch (_) {
    // not JSON — try the YAML subset
  }
  try {
    return { doc: parseYamlSubset(text), format: 'YAML' };
  } catch (error) {
    throw new Error(`${fileName}: ${error instanceof YamlParseError ? 'invalid YAML — ' : 'invalid JSON or YAML — '}${error.message}`);
  }
}

/* ---------------- comparison engine (verbatim port) ---------------- */

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

const CONSTRAINTS = [
  'maxLength', 'minLength', 'maximum', 'minimum',
  'maxItems', 'minItems', 'maxProperties', 'minProperties',
  'exclusiveMaximum', 'exclusiveMinimum', 'multipleOf',
];

/* Keys whose numeric tightening direction is inverted: for multipleOf there is
   no monotone direction, so changes are flagged for review instead. */
const NON_MONOTONE_CONSTRAINTS = new Set(['multipleOf']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function jsonPointerGet(doc, pointer) {
  const parts = pointer.split('/').slice(1).map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  let node = doc;
  for (const part of parts) {
    if (!isPlainObject(node) && !Array.isArray(node)) return undefined;
    node = node[part];
    if (node === undefined) return undefined;
  }
  return node;
}

/* Internal refs (#/...) are followed against the document they live in; anything
   else is external and reported as unsupported. */
function createResolver(doc, problems) {
  function resolve(node) {
    if (!isPlainObject(node) || typeof node.$ref !== 'string') return node || null;
    const ref = node.$ref;
    if (!ref.startsWith('#/')) {
      problems.externalRefs.add(ref);
      return null;
    }
    const target = jsonPointerGet(doc, ref);
    if (target === undefined) {
      problems.danglingRefs.add(ref);
      return null;
    }
    return target;
  }
  return { resolve };
}

function refNameOf(node) {
  return isPlainObject(node) && typeof node.$ref === 'string' && node.$ref.startsWith('#/')
    ? node.$ref.split('/').pop()
    : null;
}

function push(changes, severity, rule, path, params = {}) {
  changes.push({ severity, rule, path, params });
}

function typeOf(schema) {
  if (!isPlainObject(schema)) return undefined;
  if (Array.isArray(schema.type)) return schema.type.filter((t) => t !== 'null')[0] || 'null';
  return schema.type;
}

function typesOverlap(a, b) {
  const numeric = new Set(['integer', 'number']);
  if (a === b) return true;
  return numeric.has(a) && numeric.has(b);
}

function isNullable(schema) {
  if (!isPlainObject(schema)) return false;
  if (schema.nullable === true) return true;
  return Array.isArray(schema.type) && schema.type.includes('null');
}

function compareEnum(oldSchema, newSchema, path, changes) {
  const oldEnum = Array.isArray(oldSchema.enum) ? oldSchema.enum : null;
  const newEnum = Array.isArray(newSchema.enum) ? newSchema.enum : null;
  if (!oldEnum && !newEnum) return;
  // an enum appearing where none existed closes the value space — that is a
  // tightening; dropping it entirely opens the space again
  if (!oldEnum && newEnum) {
    push(changes, 'breaking', 'constraint-tightened', `${path}.enum`, { constraint: 'enum', before: 'any value', after: newEnum.join(', ') });
    return;
  }
  if (oldEnum && !newEnum) {
    push(changes, 'non-breaking', 'constraint-relaxed', `${path}.enum`, { constraint: 'enum', before: oldEnum.join(', '), after: 'any value' });
    return;
  }
  const removed = oldEnum.filter((v) => !newEnumIncludes(newEnum, v));
  const added = newEnum.filter((v) => !newEnumIncludes(oldEnum, v));
  if (removed.length > 0) {
    push(changes, 'breaking', 'enum-narrowed', `${path}.enum`, { removed: removed.join(', ') });
  } else if (added.length > 0) {
    push(changes, 'non-breaking', 'enum-expanded', `${path}.enum`, { added: added.join(', ') });
  }
}

function newEnumIncludes(list, value) {
  return list.some((item) => JSON.stringify(item) === JSON.stringify(value));
}

const UPPER_BOUNDED = new Set(['maxLength', 'maximum', 'maxItems', 'maxProperties', 'exclusiveMaximum']);

function compareConstraints(oldSchema, newSchema, path, changes) {
  for (const key of CONSTRAINTS) {
    const a = oldSchema[key];
    const b = newSchema[key];
    if (a === b) continue;
    if (typeof a === 'number' && typeof b === 'number') {
      if (NON_MONOTONE_CONSTRAINTS.has(key)) {
        push(changes, 'review', 'format-or-pattern-changed', `${path}.${key}`, { before: String(a), after: String(b) });
        continue;
      }
      const tightened = UPPER_BOUNDED.has(key) ? b < a : b > a;
      if (tightened) {
        push(changes, 'breaking', 'constraint-tightened', `${path}.${key}`, { constraint: key, before: String(a), after: String(b) });
      } else {
        push(changes, 'non-breaking', 'constraint-relaxed', `${path}.${key}`, { constraint: key, before: String(a), after: String(b) });
      }
    } else if (typeof a === 'number' && b === undefined) {
      push(changes, 'non-breaking', 'constraint-relaxed', `${path}.${key}`, { constraint: key, before: String(a), after: 'removed' });
    } else if (a === undefined && typeof b === 'number') {
      push(changes, 'breaking', 'constraint-tightened', `${path}.${key}`, { constraint: key, before: 'unset', after: String(b) });
    } else if (a !== undefined && b !== undefined) {
      // mixed representations (3.0 boolean exclusiveMinimum vs 3.1 numeric) — no safe verdict
      push(changes, 'review', 'format-or-pattern-changed', `${path}.${key}`, { before: String(a), after: String(b) });
    }
  }
  // additionalProperties closing an open object is a classic silent break
  const oldAP = oldSchema.additionalProperties;
  const newAP = newSchema.additionalProperties;
  if (oldAP !== newAP && typeof oldAP !== 'object' && typeof newAP !== 'object') {
    const wasOpen = oldAP !== false;
    const isOpen = newAP !== false;
    if (wasOpen && !isOpen) {
      push(changes, 'breaking', 'constraint-tightened', `${path}.additionalProperties`, { constraint: 'additionalProperties', before: 'open', after: 'closed' });
    } else if (!wasOpen && isOpen) {
      push(changes, 'non-breaking', 'constraint-relaxed', `${path}.additionalProperties`, { constraint: 'additionalProperties', before: 'closed', after: 'open' });
    }
  }
  if (oldSchema.pattern !== newSchema.pattern) {
    if (newSchema.pattern && !oldSchema.pattern) {
      push(changes, 'breaking', 'constraint-tightened', `${path}.pattern`, { constraint: 'pattern', before: 'unset', after: newSchema.pattern });
    } else if (!newSchema.pattern && oldSchema.pattern) {
      push(changes, 'non-breaking', 'constraint-relaxed', `${path}.pattern`, { constraint: 'pattern', before: oldSchema.pattern, after: 'removed' });
    } else {
      push(changes, 'review', 'format-or-pattern-changed', `${path}.pattern`, { before: oldSchema.pattern || '', after: newSchema.pattern || '' });
    }
  }
}

function compareComposition(oldSchema, newSchema, path, changes) {
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    const a = Array.isArray(oldSchema[key]) ? oldSchema[key].length : 0;
    const b = Array.isArray(newSchema[key]) ? newSchema[key].length : 0;
    if (a !== b) {
      push(changes, 'review', 'composition-changed', `${path}.${key}`, { keyword: key, before: String(a), after: String(b) });
    }
  }
}

/* Resolves each side against its own document, then compares structurally.
   refStack guards circular references. */
function isComponentsSchemaRef(node) {
  return isPlainObject(node) && typeof node.$ref === 'string' && node.$ref.startsWith('#/components/schemas/');
}

function compareSchema(beforeRaw, afterRaw, path, changes, resolvers, refStack = [], depth = 0) {
  if (depth > 15) return;
  if (!isPlainObject(beforeRaw) || !isPlainObject(afterRaw)) return;

  /* When both sides reference a shared component schema, the comparison happens
     once at the canonical components.schemas location — descending here as well
     would duplicate every finding at each use site. A changed ref target is
     worth flagging on its own because clients may silently switch types. */
  if (isComponentsSchemaRef(beforeRaw) && isComponentsSchemaRef(afterRaw)) {
    const beforeTarget = beforeRaw.$ref;
    const afterTarget = afterRaw.$ref;
    if (beforeTarget !== afterTarget) {
      push(changes, 'review', 'ref-target-changed', path, { before: beforeTarget, after: afterTarget });
    }
    return;
  }

  const beforeRef = refNameOf(beforeRaw);
  if (beforeRef && refStack.includes(beforeRef)) return;

  const oldSchema = resolvers.old.resolve(beforeRaw);
  const newSchema = resolvers.new.resolve(afterRaw);
  if (!isPlainObject(oldSchema) || !isPlainObject(newSchema)) return;

  const nextStack = beforeRef ? [...refStack, beforeRef] : refStack;

  for (const key of ['description', 'summary', 'example', 'examples', 'deprecated']) {
    const changed = JSON.stringify(oldSchema[key]) !== JSON.stringify(newSchema[key])
      && (oldSchema[key] !== undefined || newSchema[key] !== undefined);
    if (changed) push(changes, 'info', 'metadata-changed', `${path}.${key}`, { field: key });
  }

  const oldType = typeOf(oldSchema);
  const newType = typeOf(newSchema);
  if (oldType && newType && oldType !== newType) {
    if (typesOverlap(oldType, newType)) {
      push(changes, 'review', 'type-changed-overlap', `${path}.type`, { before: oldType, after: newType });
    } else {
      push(changes, 'breaking', 'type-changed', `${path}.type`, { before: oldType, after: newType });
    }
  } else if (!oldType && newType) {
    // untyped accepted anything; pinning a type closes the value space — but in
    // practice untyped often meant undocumented string, so this stays a review
    push(changes, 'review', 'type-changed-overlap', `${path}.type`, { before: 'any', after: newType });
  } else if (oldType && !newType) {
    push(changes, 'review', 'type-changed-overlap', `${path}.type`, { before: oldType, after: 'any' });
  }
  if (isNullable(oldSchema) !== isNullable(newSchema)) {
    push(changes, 'review', 'nullable-changed', path, {
      before: isNullable(oldSchema) ? 'nullable' : 'not-nullable',
      after: isNullable(newSchema) ? 'nullable' : 'not-nullable',
    });
  }
  if (oldSchema.format !== newSchema.format && (oldSchema.format || newSchema.format)) {
    push(changes, 'review', 'format-or-pattern-changed', `${path}.format`, { before: oldSchema.format || 'unset', after: newSchema.format || 'unset' });
  }
  /* contentEncoding is the 3.1 replacement for binary formats — its appearance
     or disappearance changes how clients serialize binary and base64 payloads */
  if (oldSchema.contentEncoding !== newSchema.contentEncoding && (oldSchema.contentEncoding || newSchema.contentEncoding)) {
    push(changes, 'review', 'format-or-pattern-changed', `${path}.contentEncoding`, { before: oldSchema.contentEncoding || 'unset', after: newSchema.contentEncoding || 'unset' });
  }

  compareEnum(oldSchema, newSchema, path, changes);
  compareConstraints(oldSchema, newSchema, path, changes);
  compareComposition(oldSchema, newSchema, path, changes);

  const oldRequired = new Set(Array.isArray(oldSchema.required) ? oldSchema.required : []);
  const newRequired = new Set(Array.isArray(newSchema.required) ? newSchema.required : []);
  for (const field of newRequired) {
    if (!oldRequired.has(field) && field in (oldSchema.properties || {})) {
      push(changes, 'breaking', 'property-now-required', `${path}.required`, { property: field });
    }
  }
  for (const field of oldRequired) {
    if (!newRequired.has(field) && isPlainObject(newSchema.properties) && field in newSchema.properties) {
      push(changes, 'review', 'property-no-longer-required', `${path}.required`, { property: field });
    }
  }

  const oldProps = isPlainObject(oldSchema.properties) ? oldSchema.properties : {};
  const newProps = isPlainObject(newSchema.properties) ? newSchema.properties : {};
  for (const name of Object.keys(oldProps)) {
    if (!(name in newProps)) {
      push(changes, 'breaking', 'property-removed', `${path}.properties.${name}`, { property: name });
    }
  }
  for (const name of Object.keys(newProps)) {
    if (!(name in oldProps)) {
      if (newRequired.has(name)) {
        push(changes, 'breaking', 'property-now-required', `${path}.properties.${name}`, { property: name, added: 'true' });
      } else {
        push(changes, 'non-breaking', 'optional-property-added', `${path}.properties.${name}`, { property: name });
      }
    } else {
      compareSchema(oldProps[name], newProps[name], `${path}.properties.${name}`, changes, resolvers, nextStack, depth + 1);
    }
  }

  if (isPlainObject(oldSchema.items) && isPlainObject(newSchema.items)) {
    compareSchema(oldSchema.items, newSchema.items, `${path}.items`, changes, resolvers, nextStack, depth + 1);
  }

  for (const key of ['oneOf', 'anyOf']) {
    const oldList = Array.isArray(oldSchema[key]) ? oldSchema[key] : [];
    const newList = Array.isArray(newSchema[key]) ? newSchema[key] : [];
    const shared = Math.min(oldList.length, newList.length);
    for (let i = 0; i < shared; i += 1) {
      compareSchema(oldList[i], newList[i], `${path}.${key}[${i}]`, changes, resolvers, nextStack, depth + 1);
    }
  }
}

function parameterKey(param) {
  return `${param.name}::${param.in}`;
}

function collectParams(list, resolvers, side) {
  const map = new Map();
  if (!Array.isArray(list)) return map;
  for (const raw of list) {
    const node = resolvers[side].resolve(raw);
    if (isPlainObject(node) && node.name) map.set(parameterKey(node), node);
  }
  return map;
}

function compareParameters(before, after, path, changes, resolvers) {
  const oldParams = collectParams(before, resolvers, 'old');
  const newParams = collectParams(after, resolvers, 'new');

  for (const [key, param] of oldParams) {
    if (!newParams.has(key)) {
      const severity = param.required === true ? 'breaking' : 'review';
      const rule = param.required === true ? 'parameter-removed' : 'optional-parameter-removed';
      push(changes, severity, rule, `${path}.parameters`, { name: param.name, location: param.in });
    }
  }
  for (const [key, param] of newParams) {
    if (!oldParams.has(key)) {
      if (param.required === true) {
        push(changes, 'breaking', 'required-parameter-added', `${path}.parameters`, { name: param.name, location: param.in });
      } else {
        push(changes, 'non-breaking', 'optional-parameter-added', `${path}.parameters`, { name: param.name, location: param.in });
      }
    } else {
      const oldParam = oldParams.get(key);
      if (oldParam.required !== true && param.required === true) {
        push(changes, 'breaking', 'required-parameter-added', `${path}.parameters`, { name: param.name, location: param.in, hardened: 'true' });
      }
      if (isPlainObject(oldParam.schema) && isPlainObject(param.schema)) {
        compareSchema(oldParam.schema, param.schema, `${path}.parameters.${param.name}.schema`, changes, resolvers);
      }
      for (const field of ['description', 'deprecated', 'example']) {
        const changed = JSON.stringify(oldParam[field]) !== JSON.stringify(param[field])
          && (oldParam[field] !== undefined || param[field] !== undefined);
        if (changed) push(changes, 'info', 'metadata-changed', `${path}.parameters.${param.name}.${field}`, { field });
      }
    }
  }
}

function compareContent(before, after, path, changes, resolvers) {
  const oldContent = isPlainObject(before) ? before : {};
  const newContent = isPlainObject(after) ? after : {};
  for (const mediaType of Object.keys(oldContent)) {
    if (!(mediaType in newContent)) {
      push(changes, 'breaking', 'media-type-removed', `${path}.content`, { mediaType });
    } else if (isPlainObject(oldContent[mediaType].schema) && isPlainObject(newContent[mediaType].schema)) {
      compareSchema(oldContent[mediaType].schema, newContent[mediaType].schema, `${path}.content.${mediaType}.schema`, changes, resolvers);
    }
  }
  for (const mediaType of Object.keys(newContent)) {
    if (!(mediaType in oldContent)) {
      push(changes, 'non-breaking', 'media-type-added', `${path}.content`, { mediaType });
    }
  }
}

function compareOperation(before, after, path, changes, resolvers) {
  for (const key of ['summary', 'description', 'deprecated']) {
    const changed = JSON.stringify(before[key]) !== JSON.stringify(after[key])
      && (before[key] !== undefined || after[key] !== undefined);
    if (changed) push(changes, 'info', 'metadata-changed', `${path}.${key}`, { field: key });
  }
  if (before.operationId !== after.operationId && (before.operationId || after.operationId)) {
    push(changes, 'review', 'operation-id-changed', `${path}.operationId`, { before: before.operationId || 'unset', after: after.operationId || 'unset' });
  }

  compareParameters(before.parameters, after.parameters, path, changes, resolvers);

  const oldBodyRaw = isPlainObject(before.requestBody) ? before.requestBody : null;
  const newBodyRaw = isPlainObject(after.requestBody) ? after.requestBody : null;
  const oldBody = oldBodyRaw ? resolvers.old.resolve(oldBodyRaw) : null;
  const newBody = newBodyRaw ? resolvers.new.resolve(newBodyRaw) : null;

  if (oldBody && !newBody) {
    push(changes, 'review', 'request-body-removed', `${path}.requestBody`, {});
  } else if (!oldBody && newBody) {
    if (newBody.required === true) {
      push(changes, 'breaking', 'request-body-now-required', `${path}.requestBody`, {});
    } else {
      push(changes, 'non-breaking', 'request-body-added', `${path}.requestBody`, {});
    }
  } else if (oldBody && newBody) {
    if (oldBody.required !== true && newBody.required === true) {
      push(changes, 'breaking', 'request-body-now-required', `${path}.requestBody`, { hardened: 'true' });
    }
    compareContent(oldBody.content, newBody.content, `${path}.requestBody`, changes, resolvers);
  }

  const oldResponses = isPlainObject(before.responses) ? before.responses : {};
  const newResponses = isPlainObject(after.responses) ? after.responses : {};
  for (const status of Object.keys(oldResponses)) {
    if (!(status in newResponses)) {
      push(changes, 'breaking', 'response-removed', `${path}.responses.${status}`, { status });
    } else {
      const oldResp = resolvers.old.resolve(oldResponses[status]);
      const newResp = resolvers.new.resolve(newResponses[status]);
      if (isPlainObject(oldResp) && isPlainObject(newResp)) {
        compareContent(oldResp.content, newResp.content, `${path}.responses.${status}`, changes, resolvers);
      }
    }
  }
  for (const status of Object.keys(newResponses)) {
    if (!(status in oldResponses)) {
      push(changes, 'non-breaking', 'response-added', `${path}.responses.${status}`, { status });
    }
  }

  if (before.security !== undefined || after.security !== undefined) {
    const oldSec = Array.isArray(before.security) ? before.security : [];
    const newSec = Array.isArray(after.security) ? after.security : [];
    if (oldSec.length === 0 && newSec.length > 0) {
      push(changes, 'breaking', 'security-requirement-added', `${path}.security`, {});
    } else if (JSON.stringify(oldSec) !== JSON.stringify(newSec)) {
      push(changes, 'review', 'security-requirement-changed', `${path}.security`, {});
    }
  }
}

/* Shared by paths and webhooks: both are maps of name → path-item objects. */
function comparePathItems(oldItems, newItems, prefix, changes, resolvers) {
  for (const route of Object.keys(oldItems)) {
    if (!(route in newItems)) {
      push(changes, 'breaking', 'path-removed', `${prefix}.${route}`, { route });
      continue;
    }
    const oldItem = isPlainObject(oldItems[route]) ? oldItems[route] : {};
    const newItem = isPlainObject(newItems[route]) ? newItems[route] : {};
    // path-item parameters apply to every operation on the route — missing them
    // would hide required parameters added at the path level
    compareParameters(oldItem.parameters, newItem.parameters, `${prefix}.${route}`, changes, resolvers);
    for (const method of HTTP_METHODS) {
      const oldOp = oldItem[method];
      const newOp = newItem[method];
      const opPath = `${prefix}.${route}.${method}`;
      if (oldOp && !newOp) {
        push(changes, 'breaking', 'operation-removed', opPath, { method: method.toUpperCase(), route });
      } else if (!oldOp && newOp) {
        push(changes, 'non-breaking', 'operation-added', opPath, { method: method.toUpperCase(), route });
      } else if (oldOp && newOp) {
        compareOperation(oldOp, newOp, opPath, changes, resolvers);
      }
    }
  }
  for (const route of Object.keys(newItems)) {
    if (!(route in oldItems)) {
      push(changes, 'non-breaking', 'path-added', `${prefix}.${route}`, { route });
    }
  }
}

function comparePaths(beforeDoc, afterDoc, changes, resolvers) {
  const oldPaths = isPlainObject(beforeDoc.paths) ? beforeDoc.paths : {};
  const newPaths = isPlainObject(afterDoc.paths) ? afterDoc.paths : {};
  comparePathItems(oldPaths, newPaths, 'paths', changes, resolvers);
}

function compareWebhooks(beforeDoc, afterDoc, changes, resolvers) {
  const oldHooks = isPlainObject(beforeDoc.webhooks) ? beforeDoc.webhooks : {};
  const newHooks = isPlainObject(afterDoc.webhooks) ? afterDoc.webhooks : {};
  comparePathItems(oldHooks, newHooks, 'webhooks', changes, resolvers);
}

function compareComponentSchemas(beforeDoc, afterDoc, changes, resolvers) {
  const oldSchemas = beforeDoc.components && isPlainObject(beforeDoc.components.schemas) ? beforeDoc.components.schemas : {};
  const newSchemas = afterDoc.components && isPlainObject(afterDoc.components.schemas) ? afterDoc.components.schemas : {};

  for (const name of Object.keys(oldSchemas)) {
    if (!(name in newSchemas)) {
      push(changes, 'breaking', 'schema-removed', `components.schemas.${name}`, { schema: name });
    }
  }
  for (const name of Object.keys(newSchemas)) {
    if (!(name in oldSchemas)) {
      push(changes, 'non-breaking', 'schema-added', `components.schemas.${name}`, { schema: name });
    }
  }
  /* Shared schemas are compared in place too: this catches drift in schemas that
     no operation references, and the use-site comparison covers the rest. */
  for (const name of Object.keys(oldSchemas)) {
    if (name in newSchemas) {
      compareSchema(oldSchemas[name], newSchemas[name], `components.schemas.${name}`, changes, resolvers);
    }
  }
}

function compareSecuritySchemes(beforeDoc, afterDoc, changes) {
  const oldSchemes = beforeDoc.components && isPlainObject(beforeDoc.components.securitySchemes) ? beforeDoc.components.securitySchemes : {};
  const newSchemes = afterDoc.components && isPlainObject(afterDoc.components.securitySchemes) ? afterDoc.components.securitySchemes : {};

  for (const name of Object.keys(oldSchemes)) {
    if (!(name in newSchemes)) {
      push(changes, 'breaking', 'security-scheme-removed', `components.securitySchemes.${name}`, { scheme: name });
    } else if (oldSchemes[name].type !== newSchemes[name].type || oldSchemes[name].scheme !== newSchemes[name].scheme) {
      push(changes, 'breaking', 'security-scheme-changed', `components.securitySchemes.${name}`, { scheme: name });
    }
  }
  for (const name of Object.keys(newSchemes)) {
    if (!(name in oldSchemes)) {
      push(changes, 'non-breaking', 'security-scheme-added', `components.securitySchemes.${name}`, { scheme: name });
    }
  }
}

function compareInfo(beforeDoc, afterDoc, changes) {
  if (beforeDoc.openapi !== afterDoc.openapi || beforeDoc.swagger !== afterDoc.swagger) {
    push(changes, 'info', 'metadata-changed', 'openapi', { field: 'openapi version' });
  }
  const oldInfo = isPlainObject(beforeDoc.info) ? beforeDoc.info : {};
  const newInfo = isPlainObject(afterDoc.info) ? afterDoc.info : {};
  for (const key of ['title', 'description', 'version', 'termsOfService']) {
    const changed = JSON.stringify(oldInfo[key]) !== JSON.stringify(newInfo[key])
      && (oldInfo[key] !== undefined || newInfo[key] !== undefined);
    if (changed) push(changes, 'info', 'metadata-changed', `info.${key}`, { field: key });
  }
}

function isSpecLike(doc) {
  return isPlainObject(doc) && (typeof doc.openapi === 'string' || typeof doc.swagger === 'string');
}

/* Walks the whole document collecting every $ref, so external and dangling
   references are reported even in corners the comparison never traverses. */
function scanRefs(doc, problems, node, seen = new Set()) {
  if (!isPlainObject(node) && !Array.isArray(node)) return;
  if (seen.has(node)) return;
  seen.add(node);
  if (isPlainObject(node) && typeof node.$ref === 'string') {
    if (!node.$ref.startsWith('#/')) {
      problems.externalRefs.add(node.$ref);
    } else if (jsonPointerGet(doc, node.$ref) === undefined) {
      problems.danglingRefs.add(node.$ref);
    }
  }
  for (const value of Object.values(node)) scanRefs(doc, problems, value, seen);
}

function dedupeErrors(errors) {
  const seen = new Set();
  return errors.filter((error) => {
    const key = `${error.rule}|${error.ref || ''}|${error.side || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* Main entry. Returns { changes, errors }: errors are fatal or blocking input
   problems (not a spec, external refs); changes is the classified list ordered
   breaking → review → non-breaking → info. */
function diffSpecs(beforeDoc, afterDoc) {
  const errors = [];
  if (!isSpecLike(beforeDoc)) errors.push({ side: 'old', rule: 'not-an-openapi-spec' });
  if (isSpecLike(beforeDoc) && !isSpecLike(afterDoc)) errors.push({ side: 'new', rule: 'not-an-openapi-spec' });
  if (!isSpecLike(beforeDoc) || !isSpecLike(afterDoc)) return { changes: [], errors };

  const problems = { externalRefs: new Set(), danglingRefs: new Set() };
  scanRefs(beforeDoc, problems, beforeDoc);
  scanRefs(afterDoc, problems, afterDoc);
  const resolvers = {
    old: createResolver(beforeDoc, problems),
    new: createResolver(afterDoc, problems),
  };
  const changes = [];

  compareInfo(beforeDoc, afterDoc, changes);
  comparePaths(beforeDoc, afterDoc, changes, resolvers);
  compareWebhooks(beforeDoc, afterDoc, changes, resolvers);
  compareComponentSchemas(beforeDoc, afterDoc, changes, resolvers);
  compareSecuritySchemes(beforeDoc, afterDoc, changes);

  for (const ref of problems.externalRefs) {
    errors.push({ rule: 'external-ref-unsupported', ref });
  }
  for (const ref of problems.danglingRefs) {
    errors.push({ rule: 'dangling-ref', ref });
  }

  const order = { breaking: 0, review: 1, 'non-breaking': 2, info: 3 };
  changes.sort((a, b) => order[a.severity] - order[b.severity] || a.path.localeCompare(b.path));

  return { changes, errors: dedupeErrors(errors) };
}

function summarize(changes) {
  const counts = { breaking: 0, review: 0, 'non-breaking': 0, info: 0 };
  for (const change of changes) counts[change.severity] += 1;
  let verdict = 'identical';
  if (counts.breaking > 0) verdict = 'breaking';
  else if (counts.review > 0) verdict = 'review';
  else if (counts['non-breaking'] > 0) verdict = 'compatible';
  else if (counts.info > 0) verdict = 'info-only';
  return { ...counts, total: changes.length, verdict };
}

function describeChange(change, labels) {
  const template = labels.rules[change.rule];
  if (!template) return change.rule;
  return template.replace(/\{(\w+)\}/g, (match, key) => (
    change.params && change.params[key] !== undefined ? change.params[key] : match
  ));
}

/* Renders the copyable markdown report. Labels come from the caller so the
   report language matches the page locale. */
function renderMarkdownReport(changes, labels) {
  const summary = summarize(changes);
  const lines = [];
  lines.push(labels.title);
  lines.push('');
  lines.push(`**${labels.verdict}:** ${labels.verdicts[summary.verdict]} — ${summary.breaking} ${labels.breaking}, ${summary.review} ${labels.review}, ${summary['non-breaking']} ${labels.nonBreaking}, ${summary.info} ${labels.info}`);
  lines.push('');
  if (changes.length === 0) {
    lines.push(labels.noChanges);
    return lines.join('\n');
  }
  lines.push(`| ${labels.colSeverity} | ${labels.colPath} | ${labels.colChange} |`);
  lines.push('|---|---|---|');
  const icon = { breaking: '🔴', review: '🟡', 'non-breaking': '🟢', info: 'ℹ️' };
  for (const change of changes) {
    lines.push(`| ${icon[change.severity]} ${change.severity} | \`${change.path}\` | ${describeChange(change, labels)} |`);
  }
  return lines.join('\n');
}

/* ---------------- CLI ---------------- */

const CLI_LABELS = {
  title: '# API breaking change report',
  verdict: 'Verdict',
  verdicts: {
    breaking: '🔴 BREAKING CHANGES DETECTED',
    review: '🟡 NEEDS HUMAN REVIEW',
    compatible: '🟢 BACKWARD COMPATIBLE',
    'info-only': 'ℹ️ INFORMATIONAL CHANGES ONLY',
    identical: 'SPECS ARE IDENTICAL',
  },
  breaking: 'breaking',
  review: 'to review',
  nonBreaking: 'non-breaking',
  info: 'informational',
  noChanges: 'No differences found between the two specs.',
  colSeverity: 'Severity',
  colPath: 'Location',
  colChange: 'Change',
  rules: {
    'path-removed': 'Path {route} was removed — every client calling it breaks',
    'path-added': 'Path {route} was added',
    'operation-removed': '{method} {route} was removed',
    'operation-added': '{method} {route} was added',
    'required-parameter-added': 'Required parameter {name} (in {location}) is now mandatory',
    'optional-parameter-added': 'Optional parameter {name} (in {location}) was added',
    'parameter-removed': 'Required parameter {name} (in {location}) was removed',
    'optional-parameter-removed': 'Optional parameter {name} (in {location}) was removed — strict servers may reject clients that still send it',
    'property-removed': 'Property {property} was removed from the schema',
    'property-now-required': 'Property {property} is now required',
    'property-no-longer-required': 'Property {property} is no longer required — clients can not rely on receiving it',
    'optional-property-added': 'Optional property {property} was added',
    'type-changed': 'Type changed from {before} to {after} — incompatible',
    'type-changed-overlap': 'Type changed from {before} to {after} — overlapping but not identical representation',
    'nullable-changed': 'Nullability changed ({before} → {after})',
    'format-or-pattern-changed': 'Format/pattern changed ({before} → {after}) — validation behavior may differ per toolchain',
    'enum-narrowed': 'Enum values removed: {removed}',
    'enum-expanded': 'Enum values added: {added}',
    'constraint-tightened': 'Constraint {constraint} tightened ({before} → {after})',
    'constraint-relaxed': 'Constraint {constraint} relaxed ({before} → {after})',
    'composition-changed': '{keyword} variant count changed ({before} → {after}) — semantics depend on which variants changed',
    'schema-removed': 'Component schema {schema} was removed',
    'schema-added': 'Component schema {schema} was added',
    'security-scheme-removed': 'Security scheme {scheme} was removed',
    'security-scheme-added': 'Security scheme {scheme} was added',
    'security-scheme-changed': 'Security scheme {scheme} changed type or scheme',
    'security-requirement-added': 'Operation now requires authentication',
    'security-requirement-changed': 'Security requirements changed',
    'response-removed': 'Response status {status} was removed',
    'response-added': 'Response status {status} was added',
    'media-type-removed': 'Media type {mediaType} was removed',
    'media-type-added': 'Media type {mediaType} was added',
    'request-body-removed': 'Request body was removed',
    'request-body-now-required': 'Request body is now required',
    'request-body-added': 'Optional request body was added',
    'operation-id-changed': 'operationId changed ({before} → {after}) — generated client method names depend on it',
    'ref-target-changed': 'Schema reference switched from {before} to {after} — clients silently switch types',
    'metadata-changed': 'Documentation field {field} changed',
  },
};

function cliUsage() {
  return [
    'Usage:',
    '  node tools/openapi-breaking-change-diff.js <old-spec> <new-spec>',
    '',
    'Both specs may be JSON or YAML (auto-detected). The markdown report is',
    'written to stdout; use it in PR descriptions or as a CI gate:',
    '',
    '  exit 0 — no breaking changes',
    '  exit 1 — breaking changes detected or invalid input',
    '',
    'The full classification rules are documented at',
    'https://stackpractices.com/tools/openapi-breaking-change-diff/#rules',
  ].join('\n');
}

function runCli(argv) {
  const fs = require('node:fs');
  try {
    if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
      console.log(cliUsage());
      return argv.length === 0 ? 1 : 0;
    }
    if (argv.length !== 2) throw new Error(`expected exactly two spec files, got ${argv.length}`);

    const before = parseSpecText(fs.readFileSync(argv[0], 'utf8'), argv[0]);
    const after = parseSpecText(fs.readFileSync(argv[1], 'utf8'), argv[1]);
    const { changes, errors } = diffSpecs(before.doc, after.doc);

    const fatal = errors.filter((e) => e.rule === 'not-an-openapi-spec');
    if (fatal.length > 0) {
      for (const error of fatal) {
        const file = error.side === 'old' ? argv[0] : argv[1];
        console.error(`${file}: parsed as input but is not an OpenAPI spec (missing openapi/swagger field)`);
      }
      return 1;
    }
    for (const error of errors) {
      console.error(error.rule === 'external-ref-unsupported'
        ? `warning: external $ref not resolvable: ${error.ref}`
        : `warning: dangling internal $ref: ${error.ref}`);
    }

    process.stdout.write(renderMarkdownReport(changes, CLI_LABELS) + '\n');
    return summarize(changes).breaking > 0 ? 1 : 0;
  } catch (error) {
    console.error(`Error: ${String(error && error.message ? error.message : error)}`);
    return 1;
  }
}

const api = {
  diffSpecs,
  summarize,
  describeChange,
  renderMarkdownReport,
  parseSpecText,
  parseYamlSubset,
  runCli,
  labels: CLI_LABELS,
};

if (typeof globalThis !== 'undefined') globalThis.StackPracticesOpenApiBreakingChangeDiff = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;

var isNodeCli = typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module;
if (isNodeCli) {
  process.exitCode = runCli(process.argv.slice(2));
}
