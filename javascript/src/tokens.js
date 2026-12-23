// BRANDX 1.0 profile of DTCG 2025.10. No external resources or mutable global state.
const TYPES = new Set([
  "color", "dimension", "fontFamily", "fontWeight", "duration", "cubicBezier",
  "number", "strokeStyle", "border", "transition", "shadow", "gradient", "typography"
]);
const WEIGHTS = new Set([
  "thin", "hairline", "extra-light", "ultra-light", "light", "normal", "regular",
  "book", "medium", "semi-bold", "demi-bold", "bold", "extra-bold", "ultra-bold",
  "black", "heavy", "extra-black", "ultra-black"
]);
const UNIT_SPACES = new Set([
  "srgb", "srgb-linear", "display-p3", "a98-rgb", "prophoto-rgb", "rec2020", "xyz-d65", "xyz-d50"
]);
const META = new Set(["$description", "$type", "$deprecated"]);
const MAX_TOKENS = 16384;
const MAX_PATH = 1024;
const NAME = /^[A-Za-z0-9_-]+$/;
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const unit = n => n >= 0 && n <= 1;
const percent = n => n >= 0 && n <= 100;
const hue = n => n >= 0 && n < 360;

function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function fields(obj, required, optional = []) {
  requireThat(record(obj) && required.every(k => own(obj, k)) &&
    Object.keys(obj).every(k => required.includes(k) || optional.includes(k)),
    "Expected fields " + required.join(", "));
}

// References point to literal source locations, never into expanded aliases.
function reference(value) {
  let names, steps = [];
  if (typeof value === "string" && /[{}]/.test(value)) {
    requireThat(value.length <= MAX_PATH && value.startsWith("{") && value.endsWith("}"),
      "Malformed token alias");
    names = value.slice(1, -1).split(".");
  } else if (record(value) && own(value, "$ref")) {
    const ref = value.$ref;
    requireThat(Object.keys(value).length === 1 && typeof ref === "string" &&
      ref.length <= MAX_PATH && ref.startsWith("#/"), "Expected a local $ref");
    const parts = ref.slice(2).split("/");
    const at = parts.indexOf("$value");
    requireThat(at > 0, "Pointer must address a token value");
    names = parts.slice(0, at);
    steps = parts.slice(at + 1);
  } else {
    return null;
  }
  requireThat(names.every(name => NAME.test(name)), "Invalid token reference path");
  return { target: names.join("."), steps };
}

function component(value, steps) {
  for (const key of steps) {
    const valid = Array.isArray(value)
      ? /^(0|[1-9][0-9]{0,8})$/.test(key) && Number(key) < value.length
      : record(value);
    requireThat(valid && own(value, key), "Unresolved component pointer");
    value = value[key];
  }
  requireThat(Number.isFinite(value), "Pointer must select a literal number");
  return value;
}

function color(raw, numeric) {
  fields(raw, ["colorSpace", "components"], ["alpha", "hex"]);
  const { colorSpace, components } = raw;
  requireThat(Array.isArray(components) && components.length === 3, "Expected three color components");
  let ranges;
  if (UNIT_SPACES.has(colorSpace)) ranges = [unit, unit, unit];
  else if (["hsl", "hwb"].includes(colorSpace)) ranges = [hue, percent, percent];
  else if (["lab", "oklab"].includes(colorSpace)) {
    ranges = [colorSpace === "lab" ? percent : unit, Number.isFinite, Number.isFinite];
  } else if (["lch", "oklch"].includes(colorSpace)) {
    ranges = [colorSpace === "lch" ? percent : unit, n => n >= 0, hue];
  } else throw new Error("Unknown color space");

  const result = {
    colorSpace,
    components: components.map((item, i) => {
      if (item === "none") return item;
      const n = numeric(item);
      requireThat(ranges[i](n), "Invalid color component");
      return n;
    })
  };
  if (own(raw, "alpha")) {
    result.alpha = numeric(raw.alpha);
    requireThat(unit(result.alpha), "Invalid alpha");
  }
  if (own(raw, "hex")) {
    requireThat(typeof raw.hex === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.hex), "Invalid hex fallback");
    result.hex = raw.hex;
  }
  return result;
}

function literal(type, raw, read) {
  function items(array) {
    requireThat(Array.isArray(array) && array.length, "Expected a nonempty array for " + type);
    return array;
  }
  function numeric(value) {
    requireThat(typeof value !== "string", "Expected a number or local numeric pointer");
    return read("number", value);
  }
  function composite(spec, optional) {
    fields(raw, Object.keys(spec), optional);
    return Object.fromEntries(Object.entries(spec).map(([key, kind]) => [key, read(kind, raw[key])]));
  }
  switch (type) {
    case "number":
      requireThat(Number.isFinite(raw), "Expected a finite number");
      return raw;
    case "dimension":
    case "duration": {
      fields(raw, ["value", "unit"]);
      const units = type === "dimension" ? ["px", "rem"] : ["s", "ms"];
      requireThat(units.includes(raw.unit), "Invalid " + type + " unit");
      const value = numeric(raw.value);
      requireThat(type !== "duration" || value >= 0, "Negative duration");
      return { value, unit: raw.unit };
    }
    case "fontFamily":
      for (const name of typeof raw === "string" ? [raw] : items(raw)) {
        requireThat(typeof name === "string" && name.trim() && !reference(name), "Invalid font name");
      }
      return raw.slice();
    case "fontWeight":
      requireThat((Number.isFinite(raw) && raw >= 1 && raw <= 1000) || WEIGHTS.has(raw),
        "Invalid font weight");
      return raw;
    case "cubicBezier":
      requireThat(items(raw).length === 4 && raw.every(Number.isFinite) && unit(raw[0]) && unit(raw[2]),
        "Invalid Bézier curve");
      return raw.slice();
    case "color":
      return color(raw, numeric);
    case "strokeStyle":
      if (typeof raw === "string") {
        requireThat(["solid", "dashed", "dotted", "double", "groove", "ridge", "outset", "inset"]
          .includes(raw), "Invalid stroke style");
        return raw;
      }
      fields(raw, ["dashArray", "lineCap"]);
      requireThat(["butt", "round", "square"].includes(raw.lineCap), "Invalid line cap");
      return { dashArray: items(raw.dashArray).map(dash => read("dimension", dash)), lineCap: raw.lineCap };
    case "border":
      return composite({ style: "strokeStyle", width: "dimension", color: "color" });
    case "transition":
      return composite({ duration: "duration", delay: "duration", timingFunction: "cubicBezier" });
    case "typography":
      return composite({
        fontFamily: "fontFamily", fontSize: "dimension", fontWeight: "fontWeight",
        letterSpacing: "dimension", lineHeight: "number"
      });
    case "shadow": {
      if (Array.isArray(raw)) {
        return items(raw).map(layer => {
          requireThat(record(layer) || reference(layer), "Invalid shadow layer");
          const result = read("shadow", layer);
          requireThat(record(result), "Nested shadow array");
          return result;
        });
      }
      const result = composite({
        color: "color", offsetX: "dimension", offsetY: "dimension", blur: "dimension", spread: "dimension"
      }, ["inset"]);
      if (own(raw, "inset")) {
        requireThat(typeof raw.inset === "boolean", "Invalid shadow inset");
        result.inset = raw.inset;
      }
      return result;
    }
    case "gradient":
      return items(raw).map(stop => {
        fields(stop, ["color", "position"]);
        const position = read("number", stop.position);
        requireThat(unit(position), "Invalid gradient stop position");
        return { color: read("color", stop.color), position };
      });
    default:
      throw new Error("Missing token type");
  }
}

function resolveDocument(part, document, output) {
  const entries = new Map();
  let budget = 100000;
  function collect(node, path, inherited, depth) {
    requireThat(--budget >= 0 && depth <= 64, "Token document exceeds JSON limits");
    requireThat(part.length + 1 + path.length <= MAX_PATH, "Token reference too long");
    requireThat(record(node), path + " expected a group or token");
    const type = own(node, "$type") ? node.$type : inherited;
    requireThat(!own(node, "$type") || TYPES.has(type), path + " invalid $type");
    requireThat(!own(node, "$description") || typeof node.$description === "string",
      path + " invalid $description");
    requireThat(!own(node, "$deprecated") || ["boolean", "string"].includes(typeof node.$deprecated),
      path + " invalid $deprecated");
    const keys = Object.keys(node).filter(key => !META.has(key));
    if (own(node, "$value") || own(node, "$ref")) {
      requireThat(path && keys.length === 1, path + " invalid token fields");
      requireThat(output.size + entries.size < MAX_TOKENS, "Too many tokens");
      const raw = own(node, "$value") ? node.$value : { $ref: node.$ref };
      entries.set(path, { type, node, raw, pending: 0, users: [] });
      return;
    }
    requireThat(keys.length, path + " empty token group");
    for (const key of keys) {
      requireThat(NAME.test(key), path + " invalid token or group name");
      collect(node[key], path ? path + "." + key : key, type, depth + 1);
    }
  }
  collect(document, "", undefined, 1);

  // The graph uses Maps for arbitrary names, including "__proto__" and "constructor".
  // Process each definition once, regardless of chain length or fan-out.
  const ready = [];
  for (const [path, entry] of entries) {
    const stack = [entry.raw];
    const targets = new Set();
    while (stack.length) {
      requireThat(--budget >= 0, "Token document exceeds JSON limits");
      const item = stack.pop();
      const ref = reference(item);
      if (ref) targets.add(ref.target);
      else if (item !== null && typeof item === "object") {
        for (const child of Object.values(item)) stack.push(child);
      }
    }
    for (const target of targets) {
      requireThat(entries.has(target), path + " unknown token " + target);
      entries.get(target).users.push(path);
    }
    entry.pending = targets.size;
    if (!entry.pending) ready.push(path);
  }

  function resolve(type, raw) {
    const ref = reference(raw);
    if (!ref) return { type, value: literal(type, raw, (kind, item) => resolve(kind, item).value) };
    const source = entries.get(ref.target);
    requireThat(own(source.node, "$value"), ref.target + " has no $value");
    const result = ref.steps.length
      ? { type: "number", value: component(source.raw, ref.steps) }
      : source.result;
    requireThat(type === undefined || result.type === type,
      ref.target + " has type " + result.type + ", expected " + type);
    return result;
  }

  for (let i = 0; i < ready.length; i++) {
    const path = ready[i], entry = entries.get(path);
    try {
      entry.result = resolve(entry.type, entry.raw);
    } catch (error) {
      throw new Error(path + ": " + error.message);
    }
    for (const user of entry.users) {
      if (--entries.get(user).pending === 0) ready.push(user);
    }
  }
  requireThat(ready.length === entries.size, "Token cycle detected");
  for (const [path, entry] of entries) output.set(part + "#" + path, entry.result);
}

/** Resolve token values without mutating source documents. Aliases share their results. */
export function resolveTokens(documents) {
  const output = new Map();
  for (const [part, document] of documents) {
    requireThat(typeof part === "string", "Invalid token part name");
    try {
      resolveDocument(part, document, output);
    } catch (error) {
      throw new Error(part + ": " + error.message);
    }
  }
  return output;
}

/** Return a Map from full package references to effective DTCG types. */
export function checkTokens(documents) {
  const types = new Map();
  for (const [ref, result] of resolveTokens(documents)) types.set(ref, result.type);
  return types;
}
