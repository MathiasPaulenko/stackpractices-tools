/* Flatten/Unflatten JSON Playground — 100% client-side.
   The typed-bracket implementation is a direct browser port of the companion
   reference implementation in stack-practices-resources. Pure logic is exported
   before DOM access so the same file can be tested in Node. */
(function () {
  'use strict';

const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const MISSING = Symbol('missing array slot');

class PathContractError extends Error {}
class DepthLimitError extends PathContractError {}
class CircularReferenceError extends PathContractError {}
class PathConflictError extends PathContractError {}

function quotedKey(key) {
  return `[${JSON.stringify(key)}]`;
}

function renderPath(segments) {
  if (segments.length === 0) throw new PathContractError('cannot render an empty path');

  let rendered = '';
  for (const segment of segments) {
    if (segment.kind === 'index') {
      rendered += `[${segment.value}]`;
      continue;
    }

    if (SAFE_KEY.test(segment.value)) {
      rendered += rendered ? `.${segment.value}` : segment.value;
    } else {
      rendered += quotedKey(segment.value);
    }
  }
  return rendered;
}

function parseQuotedKey(path, bracketStart) {
  const quoteStart = bracketStart + 1;
  let quoteEnd = quoteStart + 1;
  let escaped = false;

  while (quoteEnd < path.length) {
    const char = path[quoteEnd];
    if (escaped) {
      escaped = false;
    } else if (char === '\\') {
      escaped = true;
    } else if (char === '"') {
      break;
    }
    quoteEnd += 1;
  }

  if (quoteEnd >= path.length || path[quoteEnd + 1] !== ']') {
    throw new PathContractError(`unclosed quoted key in path ${JSON.stringify(path)}`);
  }

  let key;
  try {
    key = JSON.parse(path.slice(quoteStart, quoteEnd + 1));
  } catch (error) {
    throw new PathContractError(`invalid quoted key in path ${JSON.stringify(path)}`, { cause: error });
  }
  if (typeof key !== 'string') {
    throw new PathContractError(`quoted path segment must be a string in ${JSON.stringify(path)}`);
  }
  return { key, next: quoteEnd + 2 };
}

function parsePath(path) {
  if (typeof path !== 'string' || path.length === 0) {
    throw new PathContractError('path must be a non-empty string');
  }

  const segments = [];
  let index = 0;
  let allowBareKey = true;

  while (index < path.length) {
    const char = path[index];

    if (char === '.') {
      if (allowBareKey) throw new PathContractError(`unexpected dot in path ${JSON.stringify(path)}`);
      allowBareKey = true;
      index += 1;
      if (index >= path.length) throw new PathContractError(`path cannot end with a dot: ${JSON.stringify(path)}`);
      continue;
    }

    if (char === '[') {
      if (path[index + 1] === '"') {
        const parsed = parseQuotedKey(path, index);
        segments.push({ kind: 'key', value: parsed.key });
        index = parsed.next;
      } else {
        let end = index + 1;
        while (end < path.length && /\d/.test(path[end])) end += 1;
        const digits = path.slice(index + 1, end);
        if (!digits || path[end] !== ']') {
          throw new PathContractError(`invalid array index in path ${JSON.stringify(path)}`);
        }
        if (digits.length > 1 && digits.startsWith('0')) {
          throw new PathContractError(`array index cannot have leading zeros in path ${JSON.stringify(path)}`);
        }
        segments.push({ kind: 'index', value: Number(digits) });
        index = end + 1;
      }
      allowBareKey = false;
      continue;
    }

    if (!allowBareKey) {
      throw new PathContractError(`missing dot before object key in path ${JSON.stringify(path)}`);
    }

    let end = index;
    while (end < path.length && path[end] !== '.' && path[end] !== '[') end += 1;
    const key = path.slice(index, end);
    if (!SAFE_KEY.test(key)) {
      throw new PathContractError(`object key must be quoted in path ${JSON.stringify(path)}: ${JSON.stringify(key)}`);
    }
    segments.push({ kind: 'key', value: key });
    index = end;
    allowBareKey = false;
  }

  if (allowBareKey) throw new PathContractError(`path cannot end with a dot: ${JSON.stringify(path)}`);
  return segments;
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isJsonScalar(value) {
  return value === null || typeof value === 'string' || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value));
}

function flatten(obj, { maxDepth = 32, preserveEmpty = true } = {}) {
  if (!isPlainObject(obj) && !Array.isArray(obj)) {
    throw new PathContractError('root value must be an object or an array');
  }
  if (Object.keys(obj).length === 0) {
    throw new PathContractError('empty root containers cannot be represented without metadata');
  }

  const result = {};
  const activeContainers = new Set();

  function walk(value, segments) {
    if (segments.length > maxDepth) throw new DepthLimitError(`path depth exceeds ${maxDepth}`);

    if (isPlainObject(value) || Array.isArray(value)) {
      if (activeContainers.has(value)) throw new CircularReferenceError('circular reference detected');

      const entries = Array.isArray(value)
        ? value.map((child, childIndex) => [childIndex, child])
        : Object.entries(value);

      if (entries.length === 0) {
        if (!preserveEmpty) return;
        if (segments.length === 0) {
          throw new PathContractError('empty root containers cannot be represented without metadata');
        }
        result[renderPath(segments)] = structuredClone(value);
        return;
      }

      activeContainers.add(value);
      try {
        for (const [key, child] of entries) {
          const segment = Array.isArray(value)
            ? { kind: 'index', value: key }
            : { kind: 'key', value: key };
          walk(child, [...segments, segment]);
        }
      } finally {
        activeContainers.delete(value);
      }
      return;
    }

    if (!isJsonScalar(value)) {
      throw new PathContractError(`non-JSON leaf type: ${Object.prototype.toString.call(value)}`);
    }
    if (segments.length === 0) throw new PathContractError('scalar root values cannot be represented as paths');
    result[renderPath(segments)] = value;
  }

  walk(obj, []);
  return result;
}

function containerFor(segment) {
  return segment.kind === 'index' ? [] : {};
}

function validateFlatValue(value) {
  if (isJsonScalar(value)) return;
  if ((isPlainObject(value) || Array.isArray(value)) && Object.keys(value).length === 0) return;
  throw new PathContractError('flat values must be JSON scalars or empty containers');
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function setOwn(object, key, value) {
  Object.defineProperty(object, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function assertNoMissingSlots(value) {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item === MISSING) throw new PathConflictError('array paths cannot skip indexes');
      assertNoMissingSlots(item);
    }
  } else if (isPlainObject(value)) {
    for (const item of Object.values(value)) assertNoMissingSlots(item);
  }
}

function setPath(root, segments, value) {
  let node = root;

  for (let position = 0; position < segments.length; position += 1) {
    const segment = segments[position];
    const isLast = position === segments.length - 1;

    if (segment.kind === 'key') {
      if (!isPlainObject(node)) throw new PathConflictError('object key conflicts with an array or scalar path');
      if (isLast) {
        if (hasOwn(node, segment.value)) throw new PathConflictError(`duplicate or conflicting path at ${segment.value}`);
        setOwn(node, segment.value, structuredClone(value));
        return;
      }

      const nextSegment = segments[position + 1];
      if (!hasOwn(node, segment.value)) setOwn(node, segment.value, containerFor(nextSegment));
      const expectedArray = nextSegment.kind === 'index';
      if (Array.isArray(node[segment.value]) !== expectedArray || (!expectedArray && !isPlainObject(node[segment.value]))) {
        throw new PathConflictError(`path conflict at object key ${segment.value}`);
      }
      node = node[segment.value];
      continue;
    }

    if (!Array.isArray(node)) throw new PathConflictError('array index conflicts with an object or scalar path');
    while (node.length <= segment.value) node.push(MISSING);

    if (isLast) {
      if (node[segment.value] !== MISSING) throw new PathConflictError(`duplicate or conflicting path at index ${segment.value}`);
      node[segment.value] = structuredClone(value);
      return;
    }

    const nextSegment = segments[position + 1];
    if (node[segment.value] === MISSING) node[segment.value] = containerFor(nextSegment);
    const expectedArray = nextSegment.kind === 'index';
    if (Array.isArray(node[segment.value]) !== expectedArray || (!expectedArray && !isPlainObject(node[segment.value]))) {
      throw new PathConflictError(`path conflict at array index ${segment.value}`);
    }
    node = node[segment.value];
  }
}

function unflatten(flat, { maxDepth = 32 } = {}) {
  if (!isPlainObject(flat) || Object.keys(flat).length === 0) {
    throw new PathContractError('flat input must be a non-empty object');
  }

  let root;
  for (const [path, value] of Object.entries(flat)) {
    const segments = parsePath(path);
    if (segments.length > maxDepth) throw new DepthLimitError(`path depth exceeds ${maxDepth}`);
    validateFlatValue(value);

    if (root === undefined) {
      root = segments[0].kind === 'index' ? [] : {};
    } else if ((segments[0].kind === 'index') !== Array.isArray(root)) {
      throw new PathConflictError('root object and root array paths cannot be mixed');
    }
    setPath(root, segments, value);
  }

  assertNoMissingSlots(root);
  return root;
}

const CONFORMANCE_CORPUS = {
  "version": "1.0.0",
  "generated_for": "typed-bracket-path-v1",
  "contract": {
    "root_types": [
      "object",
      "array"
    ],
    "max_depth": 32,
    "object_key_rule": "bare ASCII keys are object keys; array indexes are always numeric brackets; unsafe object keys are JSON strings inside brackets",
    "empty_containers": "empty objects and arrays are terminal values when preserve_empty is enabled",
    "conflicts": "strict error; never overwrite or merge scalar/container conflicts"
  },
  "cases": [
    {
      "id": "plain_nested",
      "operation": "round_trip",
      "input": {
        "user": {
          "name": "Ada",
          "address": {
            "city": "London",
            "zip": "SW1A"
          },
          "tags": [
            "admin",
            "active"
          ]
        },
        "version": 1
      },
      "expected": "lossless"
    },
    {
      "id": "arrays_of_objects",
      "operation": "round_trip",
      "input": {
        "items": [
          {
            "sku": "a1",
            "qty": 2
          },
          {
            "sku": "b7",
            "qty": 1
          }
        ],
        "currency": "EUR"
      },
      "expected": "lossless"
    },
    {
      "id": "empty_containers",
      "operation": "round_trip",
      "input": {
        "empty_obj": {},
        "empty_arr": [],
        "nested": {
          "also_empty": {}
        },
        "x": 1
      },
      "expected": "lossless"
    },
    {
      "id": "numeric_object_keys",
      "operation": "round_trip",
      "input": {
        "123": "zip",
        "nested": {
          "456": "id",
          "007": "bond"
        }
      },
      "expected": "lossless"
    },
    {
      "id": "delimiter_in_key",
      "operation": "round_trip",
      "input": {
        "a.b": {
          "c.d": 1
        },
        "normal": 2
      },
      "expected": "lossless"
    },
    {
      "id": "square_brackets_in_key",
      "operation": "round_trip",
      "input": {
        "arr[0]": "literal key",
        "x": {
          "ends]": true
        }
      },
      "expected": "lossless"
    },
    {
      "id": "quotes_and_backslash_in_key",
      "operation": "round_trip",
      "input": {
        "quote\"key": 1,
        "back\\slash": 2
      },
      "expected": "lossless"
    },
    {
      "id": "unicode_keys",
      "operation": "round_trip",
      "input": {
        "usuario": {
          "ciudad": "São Paulo"
        },
        "emoji🚀": true
      },
      "expected": "lossless"
    },
    {
      "id": "empty_string_key",
      "operation": "round_trip",
      "input": {
        "": "empty",
        "nested": {
          "": 0
        }
      },
      "expected": "lossless"
    },
    {
      "id": "prototype_pollution_keys",
      "operation": "round_trip",
      "input": {
        "__proto__": {
          "polluted": false
        },
        "constructor": {
          "prototype": "literal key"
        }
      },
      "expected": "lossless"
    },
    {
      "id": "root_array",
      "operation": "round_trip",
      "input": [
        {
          "x": 1
        },
        {
          "y": 2
        },
        [
          "z"
        ]
      ],
      "expected": "lossless"
    },
    {
      "id": "explicit_null_array",
      "operation": "round_trip",
      "input": {
        "arr": [
          1,
          null,
          3
        ]
      },
      "expected": "lossless"
    },
    {
      "id": "scalar_leaves",
      "operation": "round_trip",
      "input": {
        "text": "hello",
        "integer": 42,
        "decimal": 2.5,
        "yes": true,
        "no": false,
        "nothing": null
      },
      "expected": "lossless"
    },
    {
      "id": "deep_nesting_within_limit",
      "operation": "round_trip",
      "input_spec": {
        "kind": "chain",
        "depth": 24,
        "leaf": "bottom"
      },
      "expected": "lossless"
    },
    {
      "id": "depth_limit_exceeded",
      "operation": "round_trip",
      "input_spec": {
        "kind": "chain",
        "depth": 33,
        "leaf": "too deep"
      },
      "expected": "error"
    },
    {
      "id": "circular_reference",
      "operation": "round_trip",
      "input_spec": {
        "kind": "circular"
      },
      "expected": "error"
    },
    {
      "id": "root_scalar",
      "operation": "round_trip",
      "input": 42,
      "expected": "error"
    },
    {
      "id": "root_empty_object",
      "operation": "round_trip",
      "input": {},
      "expected": "error"
    },
    {
      "id": "conflict_parent_scalar",
      "operation": "unflatten",
      "flat_input": {
        "a": 1,
        "a.b": 2
      },
      "expected": "error"
    },
    {
      "id": "conflict_container_type",
      "operation": "unflatten",
      "flat_input": {
        "a[0]": 1,
        "a.b": 2
      },
      "expected": "error"
    },
    {
      "id": "sparse_index_gap",
      "operation": "unflatten",
      "flat_input": {
        "arr[0]": 1,
        "arr[2]": 3
      },
      "expected": "error"
    },
    {
      "id": "nonterminal_nested_value",
      "operation": "unflatten",
      "flat_input": {
        "a": {
          "b": 1
        }
      },
      "expected": "error"
    }
  ]
};

function findJsonErrorPosition(source) {
  let index = 0;

  function whitespace() {
    while (index < source.length && /\s/.test(source[index])) index += 1;
  }

  function parseString() {
    if (source[index] !== '"') return false;
    index += 1;
    while (index < source.length) {
      const char = source[index];
      if (char === '"') {
        index += 1;
        return true;
      }
      if (char === '\\') {
        index += 1;
        if ('"\\/bfnrt'.includes(source[index])) {
          index += 1;
          continue;
        }
        if (source[index] === 'u') {
          index += 1;
          for (let count = 0; count < 4; count += 1) {
            if (!/[0-9A-Fa-f]/.test(source[index] || '')) return false;
            index += 1;
          }
          continue;
        }
        return false;
      }
      if (char < ' ') return false;
      index += 1;
    }
    return false;
  }

  function parseNumber() {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(source.slice(index));
    if (!match) return false;
    index += match[0].length;
    return true;
  }

  function parseLiteral(word) {
    if (!source.startsWith(word, index)) return false;
    index += word.length;
    return true;
  }

  function parseValue() {
    whitespace();
    if (index >= source.length) return false;
    if (source[index] === '"') return parseString();
    if (source[index] === '[') return parseArray();
    if (source[index] === '{') return parseObject();
    if (source[index] === 't') return parseLiteral('true');
    if (source[index] === 'f') return parseLiteral('false');
    if (source[index] === 'n') return parseLiteral('null');
    return parseNumber();
  }

  function parseArray() {
    index += 1;
    whitespace();
    if (source[index] === ']') {
      index += 1;
      return true;
    }
    while (index < source.length) {
      if (!parseValue()) return false;
      whitespace();
      if (source[index] === ']') {
        index += 1;
        return true;
      }
      if (source[index] !== ',') return false;
      index += 1;
      whitespace();
    }
    return false;
  }

  function parseObject() {
    index += 1;
    whitespace();
    if (source[index] === '}') {
      index += 1;
      return true;
    }
    while (index < source.length) {
      if (!parseString()) return false;
      whitespace();
      if (source[index] !== ':') return false;
      index += 1;
      whitespace();
      if (!parseValue()) return false;
      whitespace();
      if (source[index] === '}') {
        index += 1;
        return true;
      }
      if (source[index] !== ',') return false;
      index += 1;
      whitespace();
    }
    return false;
  }

  whitespace();
  if (!parseValue()) return index;
  whitespace();
  return index === source.length ? -1 : index;
}



function isObjectLike(value) {
  return value !== null && typeof value === 'object';
}

function deepEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (!isObjectLike(left) || !isObjectLike(right)) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;

  if (Array.isArray(left)) {
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) {
      if (!deepEqual(left[index], right[index])) return false;
    }
    return true;
  }

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
    if (!deepEqual(left[key], right[key])) return false;
  }
  return true;
}

function scalarDescription(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (isObjectLike(value)) return 'object';
  return typeof value;
}

function jsonPreview(value) {
  const rendered = JSON.stringify(value);
  return rendered.length > 90 ? rendered.slice(0, 87) + '…' : rendered;
}

function compareValues(expected, actual, segments, differences) {
  if (differences.length >= 12) return;
  if (deepEqual(expected, actual)) return;

  const path = segments.length ? renderPath(segments) : '$';
  if (!isObjectLike(expected) || !isObjectLike(actual) || Array.isArray(expected) !== Array.isArray(actual)) {
    differences.push({
      path,
      expected: scalarDescription(expected) + ' ' + jsonPreview(expected),
      actual: scalarDescription(actual) + ' ' + jsonPreview(actual),
    });
    return;
  }

  if (Array.isArray(expected)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const childSegments = segments.concat([{ kind: 'index', value: index }]);
      if (index >= expected.length) {
        differences.push({ path: renderPath(childSegments), expected: 'missing', actual: jsonPreview(actual[index]) });
      } else if (index >= actual.length) {
        differences.push({ path: renderPath(childSegments), expected: jsonPreview(expected[index]), actual: 'missing' });
      } else {
        compareValues(expected[index], actual[index], childSegments, differences);
      }
    }
    return;
  }

  const keys = Array.from(new Set(Object.keys(expected).concat(Object.keys(actual))));
  for (const key of keys) {
    const childSegments = segments.concat([{ kind: 'key', value: key }]);
    const childPath = renderPath(childSegments);
    const inExpected = Object.prototype.hasOwnProperty.call(expected, key);
    const inActual = Object.prototype.hasOwnProperty.call(actual, key);
    if (!inExpected) {
      differences.push({ path: childPath, expected: 'missing', actual: jsonPreview(actual[key]) });
    } else if (!inActual) {
      differences.push({ path: childPath, expected: jsonPreview(expected[key]), actual: 'missing' });
    } else {
      compareValues(expected[key], actual[key], childSegments, differences);
    }
  }
}

function diffValues(expected, actual) {
  const differences = [];
  compareValues(expected, actual, [], differences);
  return differences;
}

function materialize(testCase) {
  const spec = testCase.input_spec;
  if (!spec) return structuredClone(testCase.input);

  if (spec.kind === 'chain') {
    let value = spec.leaf;
    for (let level = spec.depth; level >= 1; level -= 1) {
      value = { [`level${level}`]: value };
    }
    return value;
  }

  if (spec.kind === 'circular') {
    const value = { name: 'cycle' };
    value.self = value;
    return value;
  }

  throw new Error(`unknown input spec: ${spec.kind}`);
}

function errorDetail(error) {
  return `${error.constructor && error.constructor.name ? error.constructor.name : 'Error'}: ${String(error.message || error)}`;
}

function evaluateCase(testCase) {
  try {
    if (testCase.operation === 'round_trip') {
      const source = materialize(testCase);
      const flattened = flatten(source);
      const restored = unflatten(flattened);
      const outcome = deepEqual(restored, source) ? 'lossless' : 'changed';
      return {
        id: testCase.id,
        operation: testCase.operation,
        expected: testCase.expected,
        outcome,
        match: outcome === testCase.expected,
        detail: outcome === 'changed' ? 'round-trip completed but the structure changed' : '',
      };
    }

    try {
      unflatten(structuredClone(testCase.flat_input));
      return {
        id: testCase.id,
        operation: testCase.operation,
        expected: testCase.expected,
        outcome: 'accepted',
        match: 'accepted' === testCase.expected,
        detail: 'invalid input was accepted without an error',
      };
    } catch (error) {
      return {
        id: testCase.id,
        operation: testCase.operation,
        expected: testCase.expected,
        outcome: 'error',
        match: 'error' === testCase.expected,
        detail: errorDetail(error),
      };
    }
  } catch (error) {
    return {
      id: testCase.id,
      operation: testCase.operation,
      expected: testCase.expected,
      outcome: 'error',
      match: 'error' === testCase.expected,
      detail: errorDetail(error),
    };
  }
}

function runCorpus() {
  const cases = CONFORMANCE_CORPUS.cases.map(evaluateCase);
  const matches = cases.filter((result) => result.match).length;
  return {
    version: CONFORMANCE_CORPUS.version,
    cases,
    matches,
    total: cases.length,
    allMatch: matches === cases.length,
  };
}

function parseJsonInput(text) {
  if (!text || !text.trim()) return { status: 'empty' };
  try {
    return { status: 'valid', value: JSON.parse(text) };
  } catch (error) {
    const message = String(error.message || error);
    const positionMatch = message.match(/position\s+(\d+)/i) || message.match(/at position\s+(\d+)/i);
    const result = { status: 'invalid', message };
    const fallbackPosition = findJsonErrorPosition(text);
    const position = positionMatch ? Number(positionMatch[1]) : fallbackPosition;
    if (position >= 0) {
      result.position = position;
      const before = text.slice(0, position);
      result.line = before.split('\n').length;
      result.column = position - before.lastIndexOf('\n');
    }
    return result;
  }
}

function verifyRoundTrip(value, options) {
  try {
    const flat = flatten(value, options);
    const restored = unflatten(flat, options);
    const lossless = deepEqual(restored, value);
    return {
      status: lossless ? 'lossless' : 'changed',
      flat,
      restored,
      differences: lossless ? [] : diffValues(value, restored),
    };
  } catch (error) {
    return {
      status: 'error',
      errorType: error.constructor && error.constructor.name ? error.constructor.name : 'Error',
      message: String(error.message || error),
      flat: null,
      restored: null,
      differences: [],
    };
  }
}

function formatFlatText(flat) {
  return Object.entries(flat).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join('\n');
}

const EXAMPLE_INPUT = {
  user: {
    name: 'Ada',
    tags: ['admin', 'active'],
    addresses: [
      { city: 'London', zip: 'SW1A' },
      { city: 'São Paulo', zip: '01000' },
    ],
  },
  nested: {
    '456': 'numeric object key, not an array index',
    '007': 'bond',
  },
  empty_object: {},
  empty_array: [],
  version: 1,
};

var core = {
  flatten,
  unflatten,
  runCli,
  parsePath,
  renderPath,
  deepEqual,
  diffValues,
  materialize,
  evaluateCase,
  runCorpus,
  parseJsonInput,
  findJsonErrorPosition,
  verifyRoundTrip,
  formatFlatText,
  corpus: CONFORMANCE_CORPUS,
  exampleInput: EXAMPLE_INPUT,
  errors: { PathContractError, DepthLimitError, CircularReferenceError, PathConflictError },
};


function cliUsage() {
  return [
    'Usage:',
    '  node tools/flatten-json-playground.js flatten [input.json|-] [-o output.json]',
    '  node tools/flatten-json-playground.js unflatten [flat.json|-] [-o output.json]',
    '  node tools/flatten-json-playground.js --corpus',
    '',
    'When the input path is omitted or "-", JSON is read from stdin.',
  ].join('\n');
}

function parseCliCommandArgs(args) {
  const positional = [];
  let output = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '-o' || arg === '--output') {
      if (index + 1 >= args.length) throw new Error(`${arg} requires a file path`);
      output = args[index + 1];
      index += 1;
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') throw new Error(`unknown option: ${arg}`);
    positional.push(arg);
  }
  if (positional.length > 1) throw new Error(`expected at most one input path, got ${positional.length}`);
  return { input: positional[0], output };
}

function padCliCell(value, width) {
  return String(value).padEnd(width, ' ');
}

function corpusConsoleReport(report) {
  const rows = report.cases.map((result) => [
    result.id,
    result.operation,
    result.expected,
    result.outcome,
    result.match ? 'PASS' : 'FAIL',
  ]);
  const header = ['CASE', 'OPERATION', 'EXPECTED', 'ACTUAL', 'MATCH'];
  const widths = header.map((heading, column) => Math.max(
    heading.length,
    ...rows.map((row) => String(row[column]).length),
  ));
  const renderRow = (row) => row.map((value, column) => padCliCell(value, widths[column])).join('  ').trimEnd();
  const lines = [
    `typed-bracket-path-v1 conformance corpus v${report.version}`,
    renderRow(header),
    renderRow(widths.map((width) => '-'.repeat(width))),
    ...rows.map(renderRow),
    `${report.matches}/${report.total} cases match`,
  ];
  const failures = report.cases.filter((result) => !result.match);
  for (const failure of failures) {
    if (failure.detail) lines.push(`${failure.id}: ${failure.detail}`);
  }
  return lines.join('\n');
}

function runCli(argv) {
  try {
    const command = argv[0];
    if (!command || command === '--help' || command === '-h') {
      console.log(cliUsage());
      return command ? 0 : 1;
    }

    if (command === '--corpus') {
      const report = runCorpus();
      console.log(corpusConsoleReport(report));
      return report.allMatch ? 0 : 1;
    }

    if (command !== 'flatten' && command !== 'unflatten') {
      throw new Error(`unknown command: ${command}\n${cliUsage()}`);
    }

    const fs = require('node:fs');
    const options = parseCliCommandArgs(argv.slice(1));
    const inputText = !options.input || options.input === '-'
      ? fs.readFileSync(0, 'utf8')
      : fs.readFileSync(options.input, 'utf8');
    const input = JSON.parse(inputText);
    const result = command === 'flatten' ? flatten(input) : unflatten(input);
    const output = JSON.stringify(result, null, 2) + '\n';
    if (options.output) {
      fs.writeFileSync(options.output, output, 'utf8');
    } else {
      process.stdout.write(output);
    }
    return 0;
  } catch (error) {
    const type = error && error.constructor && error.constructor.name ? error.constructor.name : 'Error';
    console.error(`${type}: ${String(error && error.message ? error.message : error)}`);
    return 1;
  }
}

if (typeof globalThis !== 'undefined') globalThis.StackPracticesFlattenJsonPlayground = core;
if (typeof module !== 'undefined' && module.exports) module.exports = core;

var isNodeCli = typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module;
if (isNodeCli) {
  process.exitCode = runCli(process.argv.slice(2));
} else if (typeof document !== 'undefined') {

var root = document.getElementById('fjp-root');
if (!root) return;
var i18nEl = document.getElementById('fjp-i18n');
var t = {};
try { t = JSON.parse(i18nEl.textContent); } catch (error) { return; }

function text(key) { return t[key] || key; }
function fill(template, values) {
  return String(template || '').replace(/\{(\w+)\}/g, function (_, key) {
    return values && values[key] !== undefined ? values[key] : '';
  });
}
function el(id) { return document.getElementById(id); }
function clearChildren(node) { while (node.firstChild) node.removeChild(node.firstChild); }

function copyText(value, statusEl) {
  function done() { if (statusEl) statusEl.textContent = text('copied'); }
  function failed() { if (statusEl) statusEl.textContent = text('copyFailed'); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(value).then(done, failed);
    return;
  }
  var area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try { document.execCommand('copy') ? done() : failed(); } catch (error) { failed(); }
  document.body.removeChild(area);
}

function renderFlat(flat) {
  var body = el('fjp-flat-body');
  var empty = el('fjp-flat-empty');
  var tableWrap = el('fjp-flat-table-wrap');
  if (!body || !empty || !tableWrap) return;
  clearChildren(body);
  var entries = flat ? Object.entries(flat) : [];
  empty.hidden = entries.length > 0;
  tableWrap.hidden = entries.length === 0;
  entries.forEach(function (entry) {
    var key = entry[0];
    var value = entry[1];
    var tr = document.createElement('tr');
    var keyCell = document.createElement('td');
    var valueCell = document.createElement('td');
    var actionCell = document.createElement('td');
    keyCell.className = 'px-3 py-2 font-mono text-xs text-slate-800 break-all';
    valueCell.className = 'px-3 py-2 font-mono text-xs text-slate-600 break-all';
    actionCell.className = 'px-3 py-2 text-right';
    keyCell.textContent = key;
    valueCell.textContent = JSON.stringify(value);
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 transition hover:border-brand-400 hover:text-brand-800 focus:outline-none focus:ring-2 focus:ring-brand-500/30';
    button.textContent = text('copyRow');
    button.setAttribute('aria-label', fill(text('copyRowLabel'), { path: key }));
    button.addEventListener('click', function () {
      copyText(key + ' = ' + JSON.stringify(value), el('fjp-copy-status'));
    });
    actionCell.appendChild(button);
    tr.appendChild(keyCell);
    tr.appendChild(valueCell);
    tr.appendChild(actionCell);
    body.appendChild(tr);
  });
}

function verdictClasses(kind) {
  if (kind === 'lossless') return 'border-emerald-200 bg-emerald-50 text-emerald-950';
  if (kind === 'changed') return 'border-amber-200 bg-amber-50 text-amber-950';
  if (kind === 'error') return 'border-red-200 bg-red-50 text-red-950';
  return 'border-slate-200 bg-slate-50 text-slate-700';
}

function renderVerdict(result) {
  var verdict = el('fjp-verdict');
  var detail = el('fjp-verdict-detail');
  var diffWrap = el('fjp-diff-wrap');
  var diffBody = el('fjp-diff-body');
  if (!verdict || !detail || !diffWrap || !diffBody) return;
  verdict.className = 'rounded-xl border p-4 text-lg font-bold ' + verdictClasses(result ? result.status : 'idle');
  clearChildren(diffBody);
  diffWrap.hidden = true;

  if (!result) {
    verdict.textContent = text('verdictIdle');
    detail.textContent = text('verdictIdleDetail');
    return;
  }
  if (result.status === 'lossless') {
    verdict.textContent = text('verdictLossless');
    detail.textContent = text('verdictLosslessDetail');
    return;
  }
  if (result.status === 'changed') {
    verdict.textContent = text('verdictChanged');
    detail.textContent = text('verdictChangedDetail');
    diffWrap.hidden = result.differences.length === 0;
    result.differences.forEach(function (difference) {
      var tr = document.createElement('tr');
      [difference.path, difference.expected, difference.actual].forEach(function (value) {
        var cell = document.createElement('td');
        cell.className = 'px-3 py-2 font-mono text-xs text-slate-700 break-all';
        cell.textContent = value;
        tr.appendChild(cell);
      });
      diffBody.appendChild(tr);
    });
    return;
  }
  verdict.textContent = text('verdictError');
  detail.textContent = fill(text('verdictErrorDetail'), { type: result.errorType, message: result.message });
}

function analyzeAndRender() {
  var input = el('fjp-input');
  var parseStatus = el('fjp-parse-status');
  var copyStatus = el('fjp-copy-status');
  if (!input || !parseStatus) return;
  if (copyStatus) copyStatus.textContent = '';
  var parsed = core.parseJsonInput(input.value);

  if (parsed.status === 'empty') {
    parseStatus.className = 'mt-2 text-sm text-slate-500';
    parseStatus.textContent = text('emptyInput');
    renderFlat(null);
    renderVerdict(null);
    return;
  }
  if (parsed.status === 'invalid') {
    parseStatus.className = 'mt-2 text-sm font-medium text-red-700';
    var location = parsed.line ? fill(text('invalidInputAt'), { line: parsed.line, column: parsed.column }) : '';
    parseStatus.textContent = fill(text('invalidInput'), { message: parsed.message, location: location });
    renderFlat(null);
    renderVerdict(null);
    return;
  }

  parseStatus.className = 'mt-2 text-sm font-medium text-emerald-700';
  parseStatus.textContent = text('validInput');
  var result = core.verifyRoundTrip(parsed.value);
  renderFlat(result.flat);
  renderVerdict(result);
}

function renderCorpus(report) {
  var summary = el('fjp-corpus-summary');
  var body = el('fjp-corpus-body');
  var status = el('fjp-corpus-status');
  if (!summary || !body) return;
  clearChildren(body);
  summary.textContent = fill(text('corpusSummary'), { matches: report.matches, total: report.total });
  if (status) status.textContent = summary.textContent;
  report.cases.forEach(function (result) {
    var tr = document.createElement('tr');
    [result.id, result.operation, result.expected, result.outcome, result.match ? text('corpusPass') : text('corpusFail')].forEach(function (value, index) {
      var cell = document.createElement(index === 0 ? 'th' : 'td');
      if (index === 0) cell.scope = 'row';
      cell.className = index === 0 ? 'px-3 py-2 text-left font-mono text-xs font-medium text-slate-800' : 'px-3 py-2 font-mono text-xs text-slate-600';
      if (index === 4) cell.className += result.match ? ' font-bold text-emerald-700' : ' font-bold text-red-700';
      cell.textContent = value;
      if (index === 3 && result.detail) cell.title = result.detail;
      tr.appendChild(cell);
    });
    body.appendChild(tr);
  });
}

var input = el('fjp-input');
if (input) {
  var timer = null;
  input.addEventListener('input', function () {
    if (timer) clearTimeout(timer);
    timer = setTimeout(analyzeAndRender, 140);
  });
}

var example = el('fjp-example');
if (example && input) {
  example.addEventListener('click', function () {
    input.value = JSON.stringify(core.exampleInput, null, 2);
    analyzeAndRender();
    input.focus();
  });
}

var copyFlat = el('fjp-copy-flat');
if (copyFlat) {
  copyFlat.addEventListener('click', function () {
    var rows = Array.from(document.querySelectorAll('#fjp-flat-body tr'));
    if (!rows.length) {
      var emptyStatus = el('fjp-copy-status');
      if (emptyStatus) emptyStatus.textContent = text('noFlatOutput');
      return;
    }
    var lines = rows.map(function (row) {
      return row.children[0].textContent + ' = ' + row.children[1].textContent;
    }).join('\n');
    copyText(lines, el('fjp-copy-status'));
  });
}

var corpusButton = el('fjp-run-corpus');
if (corpusButton) {
  corpusButton.addEventListener('click', function () {
    renderCorpus(core.runCorpus());
  });
}

analyzeAndRender();
}

})();
