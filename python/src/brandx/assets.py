"""Asset types and bounded format probes. These checks do not decode media."""

import io
import math
import re
from xml.parsers import expat


MEDIA = {
    "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg",
    "jpeg": "image/jpeg", "webp": "image/webp", "mp3": "audio/mpeg",
    "wav": "audio/wav", "flac": "audio/flac", "mp4": "video/mp4",
    "woff": "font/woff", "woff2": "font/woff2", "otf": "font/otf",
    "ttf": "font/ttf", "cube": "application/octet-stream", "json": "application/json",
}
SIGNATURES = {
    "png": (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR",),
    "jpg": (b"\xff\xd8\xff",), "jpeg": (b"\xff\xd8\xff",),
    "webp": (b"RIFF",), "wav": (b"RIFF",), "flac": (b"fLaC",),
    "woff": (b"wOFF",), "woff2": (b"wOF2",),
    "otf": (b"OTTO",), "ttf": (b"\x00\x01\x00\x00",),
}


def _svg(data):
    """Allow only flat, self-contained geometric marks in the SVG namespace."""
    if len(data) > 2**20 or b"\0" in data:
        raise ValueError("Invalid SVG length or encoding")
    data.decode("utf-8")
    ns = "http://www.w3.org/2000/svg"
    parser = expat.ParserCreate("UTF-8", " ")
    depth = count = 0

    def reject(*_):
        raise ValueError("SVG outside the static mark profile")

    def start(tag, attrs):
        nonlocal depth, count
        if not tag.startswith(ns + " "):
            reject()
        name = tag.split(" ", 1)[1]
        if depth == 0:
            if name != "svg" or set(attrs) != {"viewBox"}:
                reject()
            box = attrs["viewBox"].split()
            if (len(box) != 4 or any(not re.fullmatch(r"-?[0-9]{1,6}", x) for x in box)
                    or min(map(int, box[2:])) <= 0):
                reject()
        else:
            if depth != 1 or name != "path" or set(attrs) != {"d", "fill"}:
                reject()
            if (not re.fullmatch(r"#[a-fA-F0-9]{6}", attrs["fill"])
                    or not re.fullmatch(r"[Mm][MmZzLlHhVvCcSsQqTtAa0-9Ee.,+\s-]+", attrs["d"])):
                reject()
            count += 1
        depth += 1

    def end(tag):
        nonlocal depth
        depth -= 1

    def text(value):
        if value.strip():
            reject()

    def declaration(version, encoding, _):
        if version != "1.0" or (encoding and encoding.lower() != "utf-8"):
            reject()

    parser.StartElementHandler, parser.EndElementHandler = start, end
    parser.StartDoctypeDeclHandler = parser.ProcessingInstructionHandler = reject
    parser.StartCdataSectionHandler = parser.CommentHandler = reject
    parser.XmlDeclHandler, parser.CharacterDataHandler = declaration, text
    try:
        parser.Parse(data, True)
    except expat.ExpatError as exc:
        raise ValueError("Invalid SVG XML") from exc
    if not count:
        reject()


def _lut(data):
    size = rows = 0
    for line in io.BytesIO(data):
        if re.search(rb"\r(?!\n)", line):
            raise ValueError("Expected LF or CRLF in LUT")
        if len(line) > 1024:
            raise ValueError("LUT line exceeds 1024 bytes")
        fields = line.decode("ascii").split("#", 1)[0].split()
        if not fields:
            continue
        if not size:
            if (len(fields) != 2 or fields[0] != "LUT_3D_SIZE"
                    or not fields[1].isdigit() or not 2 <= int(fields[1]) <= 65):
                raise ValueError("Expected LUT_3D_SIZE between 2 and 65")
            size = int(fields[1])
        elif (len(fields) != 3 or any(not re.fullmatch(r"[0-9Ee.+-]+", v)
                                      or not math.isfinite(float(v)) for v in fields)):
            raise ValueError("Expected three finite LUT values")
        else:
            rows += 1
    if not size or rows != size**3:
        raise ValueError("Wrong number of LUT samples")


def check_asset(name, data):
    """JSON templates go through the same parser as the other JSON parts."""
    ext = name.rsplit(".", 1)[-1]
    if ext == "svg":
        return _svg(data)
    if ext == "cube":
        return _lut(data)
    if ext == "json":
        return
    if ext == "mp4":
        ok = len(data) >= 16 and data[4:8] == b"ftyp" and 16 <= int.from_bytes(data[:4], "big") <= len(data)
    elif ext == "mp3":
        ok = len(data) >= 10 and (data.startswith(b"ID3") or data[0] == 255 and data[1] & 224 == 224)
    else:
        ok = data.startswith(SIGNATURES[ext]) and len(data) > len(SIGNATURES[ext][0])
        if ext in ("wav", "webp"):
            ok = ok and data[8:12] == (b"WAVE" if ext == "wav" else b"WEBP")
    if not ok:
        raise ValueError(f"{name}: file signature disagrees with asset type")
