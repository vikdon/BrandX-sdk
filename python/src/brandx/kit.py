"""Immutable snapshots of validated BRANDX packages."""

from collections.abc import Mapping
from copy import deepcopy
from io import BytesIO
import json
from os import PathLike
from pathlib import Path
from typing import Any

from ._validation import JSON_TYPE, make_manifest, media_type, validate
from .packaging_opc import MAX_ENTRIES, read_package, write_package


def _encode(document: dict) -> bytes:
    text = json.dumps(document, allow_nan=False, ensure_ascii=False, indent=2)
    return (text + "\n").encode("utf-8")


class Kit:
    """Load a package through load, from_bytes, create or from_parts.

    All public JSON values are detached snapshots. Binary payloads are immutable.
    Edits produce a separately validated kit.
    """

    __slots__ = ("__parts", "__types", "__docs", "__tokens", "__opaque")

    def __init__(self, source: bytes | Path):
        if isinstance(source, bytes):
            source = BytesIO(source)
        elif not isinstance(source, Path):
            raise TypeError("Use Kit.load(path) or Kit.from_bytes(data)")
        parts, types = read_package(source)
        docs, tokens, opaque = validate(parts, types)
        self.__parts, self.__types = parts, types
        self.__docs, self.__tokens, self.__opaque = docs, tokens, opaque

    @classmethod
    def from_bytes(cls, data: bytes) -> "Kit":
        """Validate an in-memory archive before exposing any payloads."""
        if not isinstance(data, bytes):
            raise TypeError("Expected bytes")
        return cls(data)

    @classmethod
    def load(cls, path: str | PathLike[str]) -> "Kit":
        """Read a local file without extracting it or following payload URLs."""
        return cls(Path(path))

    @classmethod
    def from_parts(cls, parts: Mapping[str, bytes]) -> "Kit":
        """Build from payloads without OPC metadata. A supplied manifest is authoritative.

        If omitted, infer a manifest with optional catalog modules only.
        """
        if not isinstance(parts, Mapping):
            raise TypeError("Expected a mapping of payload paths to bytes")
        if len(parts) > MAX_ENTRIES - 3:
            raise ValueError("Too many parts")
        payloads = dict(parts)
        types = {name: media_type(name) for name in payloads}
        if "manifest.json" not in payloads:
            payloads["manifest.json"] = make_manifest(types)
            types["manifest.json"] = JSON_TYPE
        result = BytesIO()
        write_package(result, payloads, types)
        return cls.from_bytes(result.getvalue())

    @classmethod
    def create(cls, id: str, name: str, author: str, modified: str,
               revision: str = "1") -> "Kit":
        """Create a minimal brand record. The modification date is YYYY-MM-DD."""
        core = {
            "brand": {"id": id, "name": name, "revision": revision},
            "metadata": {"author": author, "modified": modified},
        }
        return cls.from_parts({"core.json": _encode(core)})

    def to_bytes(self) -> bytes:
        """Write deterministic, stored ZIP entries and regenerate OPC metadata."""
        result = BytesIO()
        write_package(result, self.__parts, self.__types)
        return result.getvalue()

    def with_brand(self, changes: Mapping[str, str], modified: str) -> "Kit":
        """Update selected identity fields while keeping the brand ID stable."""
        if self.__opaque:
            raise ValueError("Cannot edit a kit with opaque extensions")
        if not isinstance(changes, Mapping):
            raise TypeError("Expected a mapping of brand fields")
        fields = dict(changes)
        if not fields or not fields.keys() <= {"name", "revision", "description"}:
            raise ValueError("Supply one or more of name, revision and description")
        core = self.core
        core["brand"].update(fields)
        core["metadata"]["modified"] = modified
        return type(self).from_parts({**self.__parts, "core.json": _encode(core)})

    @property
    def core(self) -> dict:
        return deepcopy(self.__docs["core.json"])

    @property
    def brand(self) -> dict:
        return deepcopy(self.__docs["core.json"]["brand"])

    @property
    def metadata(self) -> dict:
        return deepcopy(self.__docs["core.json"]["metadata"])

    @property
    def manifest(self) -> dict:
        return deepcopy(self.__docs["manifest.json"])

    @property
    def assets(self) -> list[dict]:
        """Return the asset records including provenance and rights."""
        return deepcopy(self.__docs["core.json"].get("assets", []))

    @property
    def extensions(self) -> list[dict]:
        """Return all manifest descriptors, including opaque modules."""
        return deepcopy(self.__docs["manifest.json"]["extensions"])

    @property
    def opaque(self) -> list[str]:
        """Return IDs preserved without interpretation, in sorted order."""
        return self.__opaque.copy()

    @property
    def tokens(self) -> dict[str, dict]:
        """Map full references to resolved records with type and value."""
        return deepcopy(self.__tokens)

    def part(self, path: str) -> bytes:
        """Read original uncompressed payload bytes using an exact archive path."""
        return self.__parts[path]

    def __record(self, group: str, field: str, key: str) -> dict:
        for record in self.__docs["core.json"].get(group, []):
            if record[field] == key:
                return record
        raise KeyError(key)

    def asset(self, id: str) -> bytes:
        """Read a single asset by its case-sensitive ID."""
        return self.part(self.__record("assets", "id", id)["path"])

    def logo(self, role: str = "primary") -> bytes:
        """Return the original image payload assigned to a logo role."""
        return self.asset(self.__record("logos", "role", role)["asset"])

    def token(self, full_ref: str) -> dict:
        """Look up a token such as tokens/brand.tokens.json#palette.ink."""
        return deepcopy(self.__tokens[full_ref])

    def color(self, role: str) -> dict:
        """Return a resolved DTCG color object in its original color space."""
        return self.token(self.__record("colors", "role", role)["token"])["value"]

    def font(self, role: str) -> dict[str, Any]:
        """Resolve the family and optional weight without loading a font."""
        record = self.__record("fonts", "role", role)
        return {key: self.token(record[key])["value"]
                for key in ("family", "weight") if key in record}

    def extension(self, id: str) -> dict:
        """Read an active, supported extension. Use part for opaque bytes."""
        if id in self.__opaque:
            raise ValueError(f"Opaque extension: {id}")
        return deepcopy(self.__docs[f"extensions/{id}.json"])

    def rules(self, id: str) -> list[dict]:
        """Return an active module's rule records in document order."""
        return self.extension(id)["rules"]
