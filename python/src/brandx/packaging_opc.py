"""Read and write the restricted BRANDX ZIP/OPC profile without extraction."""

import re
import stat
import struct
import zipfile
import zlib
from contextlib import nullcontext
from xml.etree import ElementTree as ET
from xml.parsers import expat

MAX_ENTRIES = 1024
MAX_PART = 64 * 1024**2
MAX_TOTAL = 256 * 1024**2
MAX_ARCHIVE = 260 * 1024**2
MAX_XML = 1024**2
MAX_RATIO = 100

CONTENT_TYPES = "[Content_Types].xml"
ROOT_RELS = "_rels/.rels"
MANIFEST_RELS = "_rels/manifest.json.rels"
METADATA = {CONTENT_TYPES, ROOT_RELS, MANIFEST_RELS}
CT_NS = "http://schemas.openxmlformats.org/package/2006/content-types"
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
REL_TYPE = "application/vnd.openxmlformats-package.relationships+xml"
MANIFEST_REL = "urn:uuid:9fb433ef-5486-43e3-8451-57d47d6552e4"
PAYLOAD_REL = "urn:uuid:80ea8490-d035-49fa-bedc-197223577871"
MEDIA_TYPE = re.compile(r"[a-z][a-z0-9.-]*/[a-z0-9][a-z0-9.+-]*")


def validate_name(name: str) -> None:
    """Check a payload path before it is used as a package key."""
    if not isinstance(name, str) or len(name) > 240 or name.lower().endswith(".rels"):
        raise ValueError(f"Invalid payload path: {name!r}")
    for segment in name.split("/"):
        if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", segment)
                or segment.endswith(".")
                or re.fullmatch(r"CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]",
                                segment.split(".")[0].upper())):
            raise ValueError(f"Unsafe payload path: {name!r}")


def _check_parts(parts, types):
    if len(parts) + len(METADATA) > MAX_ENTRIES or parts.keys() != types.keys():
        raise ValueError("Too many parts or incomplete content type mapping")
    for name in ("manifest.json", "core.json"):
        if types.get(name) != "application/json":
            raise ValueError(f"Missing or mistyped {name}")
    names = set()
    for name, mime in types.items():
        validate_name(name)
        if name.lower() in names:
            raise ValueError(f"Case-insensitive path collision: {name}")
        names.add(name.lower())
        if (not isinstance(mime, str) or len(mime) > 127
                or mime == REL_TYPE or not MEDIA_TYPE.fullmatch(mime)):
            raise ValueError(f"Invalid content type for {name}")
        if not isinstance(parts[name], bytes) or len(parts[name]) > MAX_PART:
            raise ValueError(f"Invalid or oversized part: {name}")
    for name in names:
        if any(name[:i] in names for i, char in enumerate(name) if char == "/"):
            raise ValueError(f"Part also used as directory: {name}")


# Only the fixed ZIP32 records from APPNOTE sections 4.3.7, 4.3.12 and
# 4.3.16 are accepted. Bound the directory before allocating any entries.
_END = struct.Struct("<4s4H2IH")
_CENTRAL = struct.Struct("<4s6H3I5H2I")
_LOCAL = struct.Struct("<4s5H3I2H")


def _read_zip(stream):
    size = stream.seek(0, 2)
    if not _END.size <= size <= MAX_ARCHIVE:
        raise ValueError("Invalid archive length")
    stream.seek(size - _END.size)
    sig, disk, first, entries, count, length, start, comment = _END.unpack(stream.read(_END.size))
    if (sig != b"PK\x05\x06" or disk or first or comment or entries != count
            or not 5 <= count <= MAX_ENTRIES or length > count * (_CENTRAL.size + 240)
            or start + length != size - _END.size):
        raise ValueError("Invalid or unsupported ZIP directory")

    stream.seek(start)
    directory = stream.read(length)
    items = {}
    cursor = offset = total = 0
    stream.seek(0)
    for _ in range(count):
        fields = _CENTRAL.unpack_from(directory, cursor)
        sig, _, version, flags, method, _, _, crc, packed, raw, n, extra = fields[:12]
        comment, disk, _, attrs, local = fields[12:]
        cursor += _CENTRAL.size
        if (sig != b"PK\x01\x02" or extra or comment or disk or local != offset
                or not 1 <= n <= 240 or method not in (0, 8)
                or version not in (10, 20) or (method == 8 and version != 20)
                or flags & ~(0x806 if method == 8 else 0x800)
                or attrs & 0x18 or stat.S_IFMT(attrs >> 16) not in (0, stat.S_IFREG)):
            raise ValueError("Unsupported ZIP entry or inconsistent offset")
        encoded = directory[cursor:cursor + n]
        cursor += n
        name = encoded.decode("ascii")
        if name in items:
            raise ValueError(f"Duplicate ZIP entry: {name}")
        if name not in METADATA:
            validate_name(name)
        total += raw
        offset += _LOCAL.size + n + packed
        if (offset > start or raw > (MAX_XML if name in METADATA else MAX_PART)
                or total > MAX_TOTAL or raw > packed * MAX_RATIO
                or packed > MAX_PART or (method == 0 and packed != raw)):
            raise ValueError(f"Invalid ZIP size or compression ratio: {name}")
        expected = _LOCAL.pack(b"PK\x03\x04", *fields[2:12]) + encoded
        if stream.read(len(expected)) != expected:
            raise ValueError(f"ZIP header mismatch: {name}")
        data = stream.read(packed)
        if method == 8:
            decoder = zlib.decompressobj(-15)
            data = decoder.decompress(data, raw + 1)
            if not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
                raise ValueError(f"Invalid DEFLATE stream: {name}")
        if len(data) != raw or zlib.crc32(data) != crc:
            raise ValueError(f"Size or CRC mismatch: {name}")
        items[name] = data
    if offset != start or cursor != length or not METADATA.issubset(items):
        raise ValueError("Missing OPC metadata or unexpected ZIP bytes")
    return items


def _xml_rows(data, namespace, root):
    """Read two-level metadata only. Reject DTDs before processing declarations."""
    if b"\x00" in data:  # Expat can auto-detect UTF-16 even with an explicit encoding.
        raise ValueError(f"Expected UTF-8 OPC {root}")
    parser = expat.ParserCreate("UTF-8", " ")
    rows = []
    depth = 0

    def reject(*args):
        raise ValueError(f"Disallowed XML in OPC {root}")

    def declaration(version, encoding, standalone):
        if version != "1.0" or (encoding and encoding.lower() != "utf-8"):
            reject()

    def declare_ns(prefix, uri):
        if uri != namespace:
            reject()

    def start(tag, attrs):
        nonlocal depth
        ns, _, local = tag.partition(" ")
        if ns != namespace or depth > 1 or len(rows) >= MAX_ENTRIES:
            reject()
        if depth:
            rows.append((local, attrs))
        elif local != root or attrs:
            reject()
        depth += 1

    def end(tag):
        nonlocal depth
        depth -= 1

    def text(value):
        if depth > 1 or value.strip(" \t\r\n"):
            reject()

    parser.XmlDeclHandler = declaration
    parser.StartNamespaceDeclHandler = declare_ns
    parser.StartDoctypeDeclHandler = parser.ProcessingInstructionHandler = reject
    parser.CommentHandler = parser.StartCdataSectionHandler = reject
    parser.StartElementHandler, parser.EndElementHandler = start, end
    parser.CharacterDataHandler = text
    parser.Parse(data, True)
    return rows


def _read_types(data):
    types = {}
    default = False
    for tag, attrs in _xml_rows(data, CT_NS, "Types"):
        if tag == "Default" and not default and attrs == {"Extension": "rels", "ContentType": REL_TYPE}:
            default = True
        elif tag == "Override" and attrs.keys() == {"PartName", "ContentType"}:
            path = attrs["PartName"]
            if not path.startswith("/") or path[1:] in types:
                raise ValueError("Duplicate or invalid OPC Override")
            types[path[1:]] = attrs["ContentType"]
        else:
            raise ValueError("Invalid OPC content type declaration")
    if not default:
        raise ValueError("Missing rels default content type")
    return types


def _check_rels(data, relation, targets):
    ids, seen = set(), set()
    for tag, attrs in _xml_rows(data, REL_NS, "Relationships"):
        if (tag != "Relationship" or attrs.pop("TargetMode", "Internal") != "Internal"
                or attrs.keys() != {"Type", "Target", "Id"} or attrs["Type"] != relation):
            raise ValueError("Invalid or external OPC relationship")
        rid, target = attrs["Id"], attrs["Target"]
        if (not re.fullmatch(r"[A-Za-z_][A-Za-z0-9._-]{0,63}", rid)
                or rid in ids or target in seen or target not in targets):
            raise ValueError("Duplicate or invalid OPC relationship ID or target")
        ids.add(rid)
        seen.add(target)
    if seen != targets:
        raise ValueError("Incomplete OPC relationships")


def read_package(path) -> tuple[dict[str, bytes], dict[str, str]]:
    """Return payloads and declared media types keyed by exact ZIP item name."""
    try:
        with (nullcontext(path) if hasattr(path, "read") else open(path, "rb")) as stream:
            parts = _read_zip(stream)
        types = _read_types(parts.pop(CONTENT_TYPES))
        root, manifest = parts.pop(ROOT_RELS), parts.pop(MANIFEST_RELS)
        _check_parts(parts, types)
        _check_rels(root, MANIFEST_REL, {"manifest.json"})
        _check_rels(manifest, PAYLOAD_REL, parts.keys() - {"manifest.json"})
        return parts, types
    except (struct.error, zlib.error, expat.ExpatError) as exc:
        raise ValueError(f"Malformed ZIP or OPC metadata: {exc}") from exc


def _relationships(relation, targets):
    root = ET.Element("Relationships", xmlns=REL_NS)
    for i, target in enumerate(sorted(targets), 1):
        ET.SubElement(root, "Relationship", Id=f"rId{i}", Type=relation, Target=target)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def write_package(path, parts: dict[str, bytes], types: dict[str, str]) -> None:
    """Generate OPC metadata and write deterministic, uncompressed ZIP records."""
    _check_parts(parts, types)
    root = ET.Element("Types", xmlns=CT_NS)
    ET.SubElement(root, "Default", Extension="rels", ContentType=REL_TYPE)
    for name in sorted(parts):
        ET.SubElement(root, "Override", PartName="/" + name, ContentType=types[name])
    items = {
        CONTENT_TYPES: ET.tostring(root, encoding="utf-8", xml_declaration=True),
        ROOT_RELS: _relationships(MANIFEST_REL, {"manifest.json"}),
        MANIFEST_RELS: _relationships(PAYLOAD_REL, parts.keys() - {"manifest.json"}),
    }
    if any(len(data) > MAX_XML for data in items.values()):
        raise ValueError("Oversized OPC metadata")
    items.update((name, parts[name]) for name in sorted(parts))
    if sum(map(len, items.values())) > MAX_TOTAL:
        raise ValueError("Total uncompressed size exceeds limit")
    if hasattr(path, "write") and path.seek(0, 2):
        raise ValueError("Output stream must be empty")
    with zipfile.ZipFile(path, "w", allowZip64=False) as archive:
        for name, data in items.items():
            entry = zipfile.ZipInfo(name, (2026, 12, 23, 0, 0, 0))
            entry.create_system = 0
            entry.external_attr = 0x20
            archive.writestr(entry, data)
