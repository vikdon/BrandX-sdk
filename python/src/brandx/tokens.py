"""Validate and resolve the BRANDX profile of DTCG 2025.10."""

from graphlib import CycleError, TopologicalSorter
from itertools import islice
import math
import re


TYPES = {
    "color", "dimension", "fontFamily", "fontWeight", "duration", "cubicBezier",
    "number", "strokeStyle", "border", "transition", "shadow", "gradient", "typography",
}
WEIGHTS = {
    "thin", "hairline", "extra-light", "ultra-light", "light", "normal", "regular",
    "book", "medium", "semi-bold", "demi-bold", "bold", "extra-bold", "ultra-bold",
    "black", "heavy", "extra-black", "ultra-black",
}
META = {"$description", "$type", "$deprecated"}
NAME = re.compile(r"[A-Za-z0-9_-]+")
MAX_TOKENS = 16_384
MAX_PATH = 1024
UNIT_SPACES = {"srgb", "srgb-linear", "display-p3", "a98-rgb", "prophoto-rgb",
               "rec2020", "xyz-d65", "xyz-d50"}


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _fields(obj, required, optional=()):
    _require(isinstance(obj, dict) and set(required) <= obj.keys() <= set(required).union(optional),
             f"expected fields {', '.join(required)}")


def _number(value):
    return type(value) is int or (type(value) is float and math.isfinite(value))


def _collect(node, path="", parent=None):
    """Index definitions without assuming that references point backwards."""
    _require(len(path) <= MAX_PATH, "token path too long")
    _require(isinstance(node, dict), f"{path}: expected group or token")
    kind = node.get("$type", parent)
    if "$type" in node:
        _require(isinstance(kind, str) and kind in TYPES, f"{path}: invalid $type")
    _require(isinstance(node.get("$description", ""), str), f"{path}: invalid $description")
    _require(isinstance(node.get("$deprecated", False), (bool, str)), f"{path}: invalid $deprecated")
    if "$value" in node or "$ref" in node:
        key = "$value" if "$value" in node else "$ref"
        _require(path and node.keys() <= META | {key}, f"{path}: invalid token fields")
        yield path, (kind, node)
        return
    children = node.keys() - META
    _require(children, f"{path}: empty group")
    for name in sorted(children):
        _require(NAME.fullmatch(name), f"{path}: invalid token or group name")
        yield from _collect(node[name], f"{path}.{name}" if path else name, kind)


def _reference(value):
    """Return a local token path and optional component path."""
    if isinstance(value, str) and ("{" in value or "}" in value):
        _require(len(value) <= MAX_PATH and value.startswith("{") and value.endswith("}"), "malformed alias")
        names = value[1:-1].split(".")
        steps = []
    elif isinstance(value, dict) and "$ref" in value:
        ref = value["$ref"]
        _require(len(value) == 1 and isinstance(ref, str) and len(ref) <= MAX_PATH and ref.startswith("#/"),
                 "expected a local $ref")
        parts = ref[2:].split("/")
        _require("$value" in parts, "pointer must address a token value")
        pos = parts.index("$value")
        names, steps = parts[:pos], parts[pos + 1:]
    else:
        return None
    _require(names and all(NAME.fullmatch(n) for n in names), "invalid reference path")
    return ".".join(names), steps


def _dependencies(raw):
    pending = [raw]
    while pending:
        item = pending.pop()
        ref = _reference(item)
        if ref:
            yield ref[0]
        elif isinstance(item, dict):
            pending.extend(item.values())
        elif isinstance(item, list):
            pending.extend(item)


def _component(value, steps):
    """Pointers below $value may only select literal numeric leaves."""
    for key in steps:
        if isinstance(value, dict) and key in value:
            value = value[key]
        elif (isinstance(value, list) and re.fullmatch(r"0|[1-9][0-9]{0,8}", key)
              and int(key) < len(value)):
            value = value[int(key)]
        else:
            raise ValueError("unresolved component pointer")
    _require(_number(value), "pointer must select a literal number")
    return value


def _unit(x):
    return 0 <= x <= 1


def _percent(x):
    return 0 <= x <= 100


def _hue(x):
    return 0 <= x < 360


def _color(obj, numeric):
    _fields(obj, ["colorSpace", "components"], ["alpha", "hex"])
    space, components = obj["colorSpace"], obj["components"]
    _require(isinstance(space, str) and isinstance(components, list) and len(components) == 3,
             "expected a color space and three components")
    if space in UNIT_SPACES:
        ranges = [_unit, _unit, _unit]
    elif space in ("hsl", "hwb"):
        ranges = [_hue, _percent, _percent]
    elif space in ("lab", "oklab"):
        ranges = [_unit if space == "oklab" else _percent, _number, _number]
    elif space in ("lch", "oklch"):
        ranges = [_unit if space == "oklch" else _percent, lambda x: x >= 0, _hue]
    else:
        raise ValueError("unknown color space")
    for component, valid in zip(components, ranges):
        _require(component == "none" or valid(numeric(component)), "invalid color component")
    _require(_unit(numeric(obj.get("alpha", 1))), "invalid alpha")
    if "hex" in obj:
        _require(isinstance(obj["hex"], str) and re.fullmatch("#[0-9a-fA-F]{6}", obj["hex"]),
                 "invalid hex fallback")


def _literal(kind, value, check):
    def composite(obj, fields, optional=()):
        _fields(obj, fields, optional)
        for key, expected in fields.items():
            check(expected, obj[key])

    def items(array):
        _require(isinstance(array, list) and array, f"{kind}: expected nonempty array")
        return array

    def numeric(item):
        _require(not isinstance(item, str), "expected number or local numeric pointer")
        return check("number", item)

    if kind == "number":
        _require(_number(value), "expected a finite number")
    elif kind in ("dimension", "duration"):
        _fields(value, ["value", "unit"])
        units = ("px", "rem") if kind == "dimension" else ("s", "ms")
        _require(value["unit"] in units, f"invalid {kind} unit")
        amount = numeric(value["value"])
        _require(kind != "duration" or amount >= 0, "negative duration")
    elif kind == "fontFamily":
        for name in [value] if isinstance(value, str) else items(value):
            _require(isinstance(name, str) and name.strip() and not _reference(name), "invalid font name")
    elif kind == "fontWeight":
        _require((_number(value) and 1 <= value <= 1000)
                 or (isinstance(value, str) and value in WEIGHTS), "invalid font weight")
    elif kind == "cubicBezier":
        _require(len(items(value)) == 4 and all(_number(x) for x in value)
                 and 0 <= value[0] <= 1 and 0 <= value[2] <= 1, "invalid Bézier curve")
    elif kind == "color":
        _color(value, numeric)
    elif kind == "strokeStyle":
        if isinstance(value, str):
            _require(value in ("solid", "dashed", "dotted", "double", "groove", "ridge",
                               "outset", "inset"), "invalid stroke style")
        else:
            _fields(value, ["dashArray", "lineCap"])
            _require(value["lineCap"] in ("butt", "round", "square"), "invalid line cap")
            for dash in items(value["dashArray"]):
                check("dimension", dash)
    elif kind == "border":
        composite(value, {"style": "strokeStyle", "width": "dimension", "color": "color"})
    elif kind == "transition":
        composite(value, {"duration": "duration", "delay": "duration", "timingFunction": "cubicBezier"})
    elif kind == "typography":
        composite(value, {"fontFamily": "fontFamily", "fontSize": "dimension", "fontWeight": "fontWeight",
                          "letterSpacing": "dimension", "lineHeight": "number"})
    elif kind == "shadow":
        if isinstance(value, list):
            for layer in items(value):
                _require(isinstance(layer, dict) or _reference(layer), "invalid shadow layer")
                _require(isinstance(check("shadow", layer), dict), "nested shadow array")
        else:
            composite(value, {"color": "color", "offsetX": "dimension", "offsetY": "dimension",
                              "blur": "dimension", "spread": "dimension"}, ["inset"])
            _require(type(value.get("inset", False)) is bool, "invalid shadow inset")
    elif kind == "gradient":
        for stop in items(value):
            _fields(stop, ["color", "position"])
            check("color", stop["color"])
            _require(0 <= check("number", stop["position"]) <= 1, "invalid gradient stop position")
    else:
        raise ValueError("missing token type")


def _document(document, remaining):
    entries = dict(islice(_collect(document), remaining + 1))
    _require(len(entries) <= remaining, "too many tokens")
    resolved = {}

    def resolve(kind, value):
        ref = _reference(value)
        if ref is None:
            _literal(kind, value, lambda k, v: resolve(k, v)[1])
            return kind, value
        target, steps = ref
        raw = entries[target][1]
        _require("$value" in raw, f"{target} has no $value")
        actual, result = resolved[target]
        if steps:
            actual, result = "number", _component(raw["$value"], steps)
        _require(kind is None or actual == kind, f"{target} has type {actual}, expected {kind}")
        return actual, result

    def materialize(raw):
        # Resolve references in typed fields, including stops, layers and numeric
        # component pointers. Never traverse a cached result a second time.
        if _reference(raw):
            return resolve(None, raw)[1]
        if isinstance(raw, list):
            return [materialize(item) for item in raw]
        if isinstance(raw, dict):
            return {k: materialize(v) for k, v in raw.items()}
        return raw

    # Validate in dependency order. Keep shared values by reference, never expand alias trees.
    order = TopologicalSorter()
    for path, (_, node) in entries.items():
        raw = node["$value"] if "$value" in node else {"$ref": node["$ref"]}
        targets = set(_dependencies(raw))
        for target in targets:
            _require(target in entries, f"{path}: unknown token {target}")
        order.add(path, *targets)
    try:
        for path in order.static_order():
            kind, node = entries[path]
            raw = node["$value"] if "$value" in node else {"$ref": node["$ref"]}
            try:
                actual, _ = resolve(kind, raw)
                resolved[path] = actual, materialize(raw)
            except ValueError as exc:
                raise ValueError(f"{path}: {exc}") from exc
    except CycleError as exc:
        raise ValueError("token cycle: " + " -> ".join(exc.args[1])) from exc
    return resolved


def resolve_tokens(documents: dict[str, dict]) -> dict[str, dict]:
    """Return resolved token records indexed by full BRANDX references. Never change the inputs."""
    result = {}
    for part, document in documents.items():
        try:
            for path, (kind, value) in _document(document, MAX_TOKENS - len(result)).items():
                ref = f"{part}#{path}"
                _require(len(ref) <= MAX_PATH, "token reference too long")
                result[ref] = {"type": kind, "value": value}
        except ValueError as exc:
            raise ValueError(f"{part}: {exc}") from exc
        except RecursionError as exc:
            raise ValueError(f"{part}: token nesting too deep") from exc
    return result
