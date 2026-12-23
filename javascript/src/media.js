// Minimum checks for BRANDX 1.0 assets. These probes never decode or execute media.
import { readRows } from './xml.js';

export const MEDIA = Object.freeze({
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", webp: "image/webp", mp3: "audio/mpeg",
  wav: "audio/wav", flac: "audio/flac", mp4: "video/mp4",
  woff: "font/woff", woff2: "font/woff2", otf: "font/otf",
  ttf: "font/ttf", cube: "application/octet-stream", json: "application/json"
});
const HEADERS = {
  png: "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", jpg: "\xff\xd8\xff", jpeg: "\xff\xd8\xff",
  webp: "RIFF", wav: "RIFF", flac: "fLaC", woff: "wOFF", woff2: "wOF2",
  otf: "OTTO", ttf: "\x00\x01\x00\x00"
};
const ext = name => name.slice(name.lastIndexOf(".") + 1);
const viewOf = data => new DataView(data.buffer, data.byteOffset, data.byteLength);

function matches(data, offset, text) {
  for (let i = 0; i < text.length; i++) {
    if (data[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function checkMark(data) {
  const { attrs, rows } = readRows(data, 'http://www.w3.org/2000/svg', 'svg', true);
  function requireMark(condition) {
    if (!condition) throw new Error("SVG outside the static mark profile");
  }
  requireMark(attrs.size === 1 && attrs.has("viewBox") && rows.length);
  const box = attrs.get("viewBox").split(/\p{White_Space}+/u).filter(Boolean);
  requireMark(box.length === 4 && box.every(x => /^-?[0-9]{1,6}$/.test(x)) &&
    Number(box[2]) > 0 && Number(box[3]) > 0);
  for (const [tag, path] of rows) {
    requireMark(tag === "path" && path.size === 2 && path.has("fill") && path.has("d") &&
      /^#[a-fA-F0-9]{6}$/.test(path.get("fill")) &&
      /^[Mm][MmZzLlHhVvCcSsQqTtAa0-9Ee.,+\p{White_Space}-]+$/u.test(path.get("d")));
  }
}

function checkLut(data) {
  let size = 0, rows = 0;
  const separator = /[\x09-\x0d\x1c-\x20]+/;
  for (let start = 0; start < data.length;) {
    let end = start;
    while (end < data.length) {
      if (end - start >= 1024) throw new Error("LUT line exceeds 1024 bytes");
      if (data[end] > 127) throw new Error("LUT must use ASCII");
      if (data[end++] === 10) break;
    }
    const line = String.fromCharCode(...data.subarray(start, end));
    if (/\r(?!\n)/.test(line)) throw new Error("Expected LF or CRLF in LUT");
    start = end;
    const fields = line.split("#", 1)[0].split(separator).filter(Boolean);
    if (!fields.length) continue;
    if (!size) {
      if (fields.length !== 2 || fields[0] !== "LUT_3D_SIZE" || !/^[0-9]+$/.test(fields[1]) ||
          Number(fields[1]) < 2 || Number(fields[1]) > 65) {
        throw new Error("Expected LUT_3D_SIZE between 2 and 65");
      }
      size = Number(fields[1]);
    } else {
      if (fields.length !== 3 || !fields.every(v => /^[0-9Ee.+-]+$/.test(v) && Number.isFinite(Number(v)))) {
        throw new Error("Expected three finite LUT values");
      }
      rows++;
    }
  }
  if (!size || rows !== size ** 3) throw new Error("Wrong number of LUT samples");
}

/** Validate a byte array against its lowercase suffix. JSON is validated by the package reader. */
export function checkAsset(name, data) {
  if (typeof name !== "string" || !(data instanceof Uint8Array)) throw new Error("Invalid asset input");
  const type = ext(name);
  if (!Object.prototype.hasOwnProperty.call(MEDIA, type)) throw new Error("Unsupported asset type");
  if (type === "svg") return checkMark(data);
  if (type === "cube") return checkLut(data);
  if (type === "json") return;
  let ok;
  if (type === "mp4") {
    const size = data.length >= 16 ? viewOf(data).getUint32(0) : 0;
    ok = matches(data, 4, "ftyp") && size >= 16 && size <= data.length;
  } else if (type === "mp3") {
    ok = data.length >= 10 && (matches(data, 0, "ID3") || (data[0] === 255 && (data[1] & 224) === 224));
  } else {
    ok = data.length > HEADERS[type].length && matches(data, 0, HEADERS[type]);
    if (type === "wav" || type === "webp") ok = ok && matches(data, 8, type === "wav" ? "WAVE" : "WEBP");
  }
  if (!ok) throw new Error(name + ": file signature disagrees with asset type");
}
