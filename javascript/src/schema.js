// The three trusted BRANDX 1.0 schemas use a small subset of Draft 2020-12.
// Inputs are parsed JSON. Never use a document from a kit as the schema.
const patterns = new WeakMap();

function matchesPattern(schema, text) {
  let regex = patterns.get(schema);
  if (!regex) {
    regex = new RegExp(schema.pattern, 'u');
    patterns.set(schema, regex);
  }
  return regex.test(text);
}

function isDate(text) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && day >= 1 && day <= days[month];
}

function hasType(value, type) {
  switch (type) {
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    case 'integer': return Number.isInteger(value);
    case 'number': return Number.isFinite(value);
    case 'string': return typeof value === 'string';
    case 'boolean': return typeof value === 'boolean';
    default: throw new Error('Unsupported type in the bundled BRANDX schema.');
  }
}

// Keep diagnostics short and prevent property names from adding markup or lines.
function fieldName(key) {
  return key.slice(0, 80).replace(/[^a-zA-Z0-9_.\/-]/g, '?') + (key.length > 80 ? '…' : '');
}

export function checkSchema(schema, doc, name) {
  // A null result means the branch matched. Only same-instance branches
  // (allOf and then) share evaluated properties in the bundled schemas.
  function visit(s, value, path, evaluated) {
    if (s.$ref) {
      const match = /^#\/\$defs\/([a-zA-Z0-9_-]+)$/.exec(s.$ref);
      if (!match || !schema.$defs || !Object.hasOwn(schema.$defs, match[1])) {
        throw new Error('Invalid local reference in the bundled BRANDX schema.');
      }
      return visit(schema.$defs[match[1]], value, path, evaluated);
    }
    if (s.type && !hasType(value, s.type)) return `${path} expects a value of type ${s.type}.`;
    if (Object.hasOwn(s, 'const') && value !== s.const) return `${path} must be ${JSON.stringify(s.const)}.`;
    if (s.enum && !s.enum.includes(value)) return `${path} must be one of ${s.enum.join(', ')}.`;

    if (typeof value === 'string') {
      if (s.minLength !== undefined || s.maxLength !== undefined) {
        // JSON Schema counts Unicode code points, not UTF-16 code units.
        let length = 0;
        for (const _ of value) {
          if (++length > s.maxLength) return `${path} exceeds ${s.maxLength} characters.`;
        }
        if (length < s.minLength) return `${path} requires at least ${s.minLength} characters.`;
      }
      if (s.pattern && !matchesPattern(s, value)) {
        return s.pattern === '\\S' ? `${path} cannot be blank.` : `${path} has an invalid format.`;
      }
      if (s.format === 'date' && !isDate(value)) return `${path} must be a valid calendar date (YYYY-MM-DD).`;
    } else if (typeof value === 'number') {
      if (!Number.isFinite(value)) return `${path} must be a finite number.`;
      if (value < s.minimum) return `${path} must be at least ${s.minimum}.`;
      if (value > s.maximum) return `${path} must be at most ${s.maximum}.`;
    } else if (Array.isArray(value)) {
      if (value.length < s.minItems) return `${path} requires at least ${s.minItems} items.`;
      if (value.length > s.maxItems) return `${path} allows at most ${s.maxItems} items.`;
      if (s.items) {
        for (let i = 0; i < value.length; i++) {
          const error = visit(s.items, value[i], `${path}[${i}]`);
          if (error) return error;
        }
      }
      // Dependencies (strings) are the only array with uniqueItems.
      if (s.uniqueItems && new Set(value).size !== value.length) return `${path} contains duplicate entries.`;
      if (s.contains && !value.some(item => !visit(s.contains, item, path))) {
        return `${path} must include core.json.`;
      }
    }

    const seen = evaluated ?? (s.unevaluatedProperties === false ? new Set() : null);
    if (hasType(value, 'object')) {
      for (const key of s.required ?? []) {
        if (!Object.hasOwn(value, key)) return `${path} requires the field "${key}".`;
      }
      if (s.properties || s.propertyNames || s.additionalProperties !== undefined ||
          s.minProperties !== undefined || s.maxProperties !== undefined) {
        const keys = Object.keys(value);
        if (keys.length < s.minProperties) return `${path} requires at least ${s.minProperties} fields.`;
        if (keys.length > s.maxProperties) return `${path} allows at most ${s.maxProperties} fields.`;
        for (const key of keys) {
          const subpath = `${path}.${fieldName(key)}`;
          if (s.propertyNames) {
            const error = visit(s.propertyNames, key, subpath);
            if (error) return error;
          }
          const sub = s.properties && Object.hasOwn(s.properties, key)
            ? s.properties[key] : s.additionalProperties;
          if (sub === false) return `${subpath} is not allowed.`;
          if (sub !== undefined) {
            seen?.add(key);
            const error = visit(sub, value[key], subpath);
            if (error) return error;
          }
        }
      }
    }

    if (s.oneOf) {
      // Only rule checks and scalar adapter values use oneOf.
      const errors = s.oneOf.map(branch => visit(branch, value, path));
      const count = errors.filter(error => !error).length;
      if (count !== 1) {
        if (hasType(value, 'object')) {
          const branch = s.oneOf.findIndex(b => {
            const props = b.properties;
            return props && props.mode.const === value.mode &&
              (!props.metric || props.metric.enum.includes(value.metric));
          });
          if (branch >= 0 && errors[branch]) return errors[branch];
        }
        return `${path} does not match exactly one allowed structure.`;
      }
    }
    for (const branch of s.allOf ?? []) {
      const error = visit(branch, value, path, seen);
      if (error) return error;
    }
    if (s.if && !visit(s.if, value, path)) {
      const error = visit(s.then, value, path, seen);
      if (error) return error;
    }
    if (s.unevaluatedProperties === false && hasType(value, 'object')) {
      for (const key of Object.keys(value)) {
        if (!seen.has(key)) return `${path}.${fieldName(key)} is not allowed in this module.`;
      }
    }
    return null;
  }

  const error = visit(schema, doc, '$');
  if (error) throw new Error(`${fieldName(name)} ${error}`);
}
