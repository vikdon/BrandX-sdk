"""Parse and validate BRANDX payloads using only local schemas."""

from datetime import date
from functools import lru_cache
from graphlib import CycleError, TopologicalSorter
import json
import math
from importlib.resources import files
from pathlib import PurePosixPath
import re

from jsonschema import Draft202012Validator

from .assets import MEDIA, check_asset
from .extensions import DEPENDENCIES, check_extensions
from .packaging_opc import validate_name
from .tokens import resolve_tokens


SCHEMAS = files(__package__) / "schemas"
VERSION = "1.0"
SLUG = r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*"
JSON_TYPE = "application/json"
TOKEN_TYPE = "application/design-tokens+json"


def _object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate key {key[:80]!r}")
        result[key] = value
    return result


def _parse(name, data):
    if len(data) > 2 * 1024**2:
        raise ValueError(f"{name}: JSON exceeds 2 MiB")
    try:
        doc = json.loads(data.decode("utf-8"), object_pairs_hook=_object)
        if not isinstance(doc, dict):
            raise ValueError("expected an object")
        pending = [(doc, 1)]
        count = 0
        while pending:
            value, depth = pending.pop()
            count += 1
            if count > 100_000 or depth > 64:
                raise ValueError("JSON value count or depth exceeds limit")
            if isinstance(value, dict):
                for key, child in value.items():
                    key.encode("utf-8")
                    pending.append((child, depth + 1))
            elif isinstance(value, list):
                pending.extend((child, depth + 1) for child in value)
            elif isinstance(value, str):
                value.encode("utf-8")
            elif type(value) is int and abs(value) > 2**53 - 1:
                raise ValueError("integer outside interoperable range")
            elif type(value) is float and not math.isfinite(value):
                raise ValueError("non-finite number")
    except (ValueError, RecursionError) as exc:
        raise ValueError(f"{name}: {exc}") from exc
    return doc


@lru_cache(maxsize=3)
def _schema(kind):
    raw = (SCHEMAS / f"{kind}.schema.json").read_text(encoding="utf-8")
    return Draft202012Validator(json.loads(raw))


def _validate(kind, name, doc):
    error = next(_schema(kind).iter_errors(doc), None)
    if error:
        raise ValueError(f"{name} {error.json_path}: {error.message[:300]}")


def _index(rows, field, label):
    result = {}
    for row in rows:
        key = row[field]
        if key in result:
            raise ValueError(f"{label}: duplicate {field} {key!r}")
        result[key] = row
    return result


def media_type(name):
    validate_name(name)
    if name in {"manifest.json", "core.json"}:
        return JSON_TYPE
    if name.startswith("assets/"):
        ext = name.rsplit(".", 1)[-1]
        if ext in MEDIA:
            return MEDIA[ext]
    for folder, suffix, mime in (("extensions/", ".json", JSON_TYPE),
                                 ("tokens/", ".tokens.json", TOKEN_TYPE)):
        if name.startswith(folder) and name.endswith(suffix):
            slug = name[len(folder):-len(suffix)]
            if len(slug) <= 64 and re.fullmatch(SLUG, slug):
                return mime
    raise ValueError(f"Unrecognized payload path: {name!r}")


def _core(doc, types, tokens):
    _validate("core", "core.json", doc)
    date.fromisoformat(doc["metadata"]["modified"])
    rows = doc.get("assets", [])
    assets = _index(rows, "id", "assets")
    if _index(rows, "path", "assets").keys() != {p for p in types if p.startswith("assets/")}:
        raise ValueError("Asset inventory does not match package")
    media = {key: types[row["path"]] for key, row in assets.items()}
    for group in ("logos", "colors", "fonts"):
        roles = _index(doc.get(group, []), "role", group)
        for role, item in roles.items():
            if "asset" in item:
                prefix = "image/" if group == "logos" else "font/"
                if not media.get(item["asset"], "").startswith(prefix):
                    raise ValueError(f"{group}/{role}: missing or mistyped asset")
            for key, kind in (("token", "color"), ("family", "fontFamily"), ("weight", "fontWeight")):
                if key in item and tokens.get(item[key]) != kind:
                    raise ValueError(f"{group}/{role}: expected {kind} token")
    return media


def _extensions(manifest, docs, tokens, assets):
    descriptors = _index(manifest["extensions"], "id", "extensions")
    paths = {f"extensions/{key}.json" for key in descriptors}
    if paths != {name for name in docs if name.startswith("extensions/")}:
        raise ValueError("Extension inventory does not match package")
    graph = {key: desc["dependencies"] for key, desc in descriptors.items()}
    try:
        order = list(TopologicalSorter(graph).static_order())
    except CycleError as exc:
        raise ValueError("Cyclic extension dependencies") from exc
    active, opaque = {}, []
    for key in order:
        if key not in descriptors:
            raise ValueError(f"Missing dependency: {key}")
        desc = descriptors[key]
        path = f"extensions/{key}.json"
        doc = docs[path]
        if doc.get("id") != key or doc.get("version") != desc["version"]:
            raise ValueError(f"{path}: id or version disagrees with manifest")
        known = key in DEPENDENCIES and desc["version"] == VERSION
        if known:
            if set(graph[key]) != set(DEPENDENCIES[key]):
                raise ValueError(f"{key}: incorrect dependency list")
            _validate("extensions", path, doc)
        if known and all(dep in active for dep in graph[key]):
            active[key] = doc
        elif desc["required"]:
            raise ValueError(f"Unsupported required extension or dependency: {key} {desc['version']}")
        else:
            opaque.append(key)
    check_extensions(active, tokens, assets)
    return sorted(opaque)


def validate(parts, types):
    """Return parsed documents, resolved tokens and opaque IDs after all checks."""
    expected = {name: media_type(name) for name in parts}
    if types != expected or not {"manifest.json", "core.json"} <= parts.keys():
        raise ValueError("Missing core part or incorrect content type")
    if sum(len(data) for name, data in parts.items() if name.endswith(".json")) > 16 * 1024**2:
        raise ValueError("Combined JSON exceeds 16 MiB")
    docs = {name: _parse(name, data) for name, data in parts.items() if name.endswith(".json")}
    manifest = docs["manifest.json"]
    _validate("manifest", "manifest.json", manifest)
    index = _index(manifest["parts"], "path", "manifest")
    if (index.keys() != parts.keys() - {"manifest.json"}
            or any(row["mediaType"] != types[name] for name, row in index.items())):
        raise ValueError("Manifest inventory disagrees with package")
    for name, data in parts.items():
        if name.startswith("assets/"):
            check_asset(name, data)
    tokens = resolve_tokens({n: doc for n, doc in docs.items() if n.startswith("tokens/")})
    kinds = {ref: token["type"] for ref, token in tokens.items()}
    assets = _core(docs["core.json"], types, kinds)
    opaque = _extensions(manifest, docs, kinds, assets)
    return docs, tokens, opaque


def make_manifest(types):
    """Infer a manifest containing optional catalog modules only."""
    modules = sorted(PurePosixPath(name).stem for name in types if name.startswith("extensions/"))
    if set(modules) - DEPENDENCIES.keys():
        raise ValueError("Supply manifest.json for third-party extensions")
    manifest = {
        "format": "BRANDX",
        "formatVersion": VERSION,
        "parts": [{"path": n, "mediaType": types[n]} for n in sorted(types) if n != "manifest.json"],
        "extensions": [{"id": key, "version": VERSION, "required": False,
                        "dependencies": DEPENDENCIES[key]} for key in modules],
    }
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
