"""Integration and rejection tests for the installed Python package."""

from io import BytesIO
import json
from pathlib import Path
import unittest
from zipfile import ZIP_DEFLATED, ZipFile

from brandx import Kit

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"
DATE = "2026-12-23"
TOKENS = "tokens/brand.tokens.json"


def encode(document):
    return json.dumps(document, ensure_ascii=False).encode("utf-8")


def payloads(kit):
    paths = ["manifest.json"] + [part["path"] for part in kit.manifest["parts"]]
    return {path: kit.part(path) for path in paths}


def archive(items):
    stream = BytesIO()
    with ZipFile(stream, "w", compression=ZIP_DEFLATED) as writer:
        for name, data in items.items():
            writer.writestr(name, data)
    return stream.getvalue()


class PublicApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.brandx = Kit.load(FIXTURES / "brandx.brandx")
        cls.studio = Kit.from_bytes((FIXTURES / "studio.brandx").read_bytes())

    def test_identity(self):
        kit = self.brandx
        self.assertEqual(kit.brand["name"], "BRANDX")
        self.assertEqual(kit.metadata["author"], "Viktor Donner")
        self.assertEqual(kit.manifest["formatVersion"], "1.0")
        self.assertEqual(kit.logo(), kit.asset("brandx-mark"))
        self.assertEqual(kit.logo(), kit.part("assets/brandx-mark.svg"))
        self.assertEqual(kit.color("primary")["hex"], "#FF601F")
        self.assertEqual(kit.font("heading")["family"][0], "DM Sans")
        self.assertEqual(kit.font("heading")["weight"], 700)

    def test_create_and_update(self):
        kit = Kit.create("s-studio", "S Studio", "Sam", DATE)
        self.assertEqual(kit.assets, [])
        self.assertEqual(kit.tokens, {})
        changes = {"name": "Étude", "revision": "R2", "description": "A study."}
        edited = kit.with_brand(changes, "2028-02-29")
        changes["name"] = "Discarded"
        self.assertEqual(kit.brand["name"], "S Studio")
        self.assertEqual(kit.metadata["modified"], DATE)
        saved = Kit.from_bytes(edited.to_bytes())
        self.assertEqual(saved.brand["name"], "Étude")
        self.assertEqual(saved.metadata["modified"], "2028-02-29")
        self.assertEqual(saved.brand["revision"], "R2")
        self.assertEqual(saved.to_bytes(), edited.to_bytes())

    def test_invalid_edits(self):
        for fields in [{}, {"id": "a"}, {"name": " "}, {"revision": 0}, {"description": None}]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.studio.with_brand(fields, DATE)
        with self.assertRaises(ValueError):
            self.studio.with_brand({"name": "Draft"}, "2026-02-29")

    def test_missing(self):
        for method in ("asset", "logo", "font", "color", "token", "extension", "rules", "part"):
            with self.subTest(method=method), self.assertRaises(KeyError):
                getattr(self.brandx, method)("absent")

    def test_copies(self):
        kit = self.studio
        for field in ("brand", "assets", "metadata", "extensions", "core", "tokens", "manifest"):
            getattr(kit, field).clear()
        kit.core["brand"]["name"] = "Discarded"
        kit.tokens[TOKENS + "#palette.ink"]["value"]["components"][0] = 999
        kit.font("heading")["family"].clear()
        kit.rules("video").clear()
        self.assertEqual(kit.brand["name"], "Fold Studio")
        self.assertEqual(kit.color("foreground")["components"][0], 0.078431)
        self.assertEqual(kit.font("heading")["family"][0], "Arial")
        self.assertTrue(kit.rules("video"))
        self.assertEqual(kit.to_bytes(), (FIXTURES / "studio.brandx").read_bytes())

    def test_composite_tokens(self):
        def token(key):
            return self.studio.token(TOKENS + "#" + key)["value"]

        self.assertEqual(len({t["type"] for t in self.studio.tokens.values()}), 13)
        self.assertEqual(token("brand.outline")["color"], self.studio.color("foreground"))
        self.assertEqual(token("brand.shadow")["color"]["components"], token("palette.ink")["components"])
        self.assertEqual(token("brand.wash")[1]["color"]["hex"], "#E65A37")
        self.assertEqual(token("type.title")["fontWeight"], 700)
        self.assertEqual(token("motion.fade")["duration"], {"value": 240, "unit": "ms"})

    def test_catalog(self):
        kit = self.studio
        self.assertEqual(len(kit.extensions), 25)
        self.assertEqual(kit.opaque, [])
        self.assertEqual(kit.rules("brand-compliance")[0]["check"]["metric"], "captions-present")
        self.assertEqual(kit.extension("ai-video")["version"], "1.0")
        parts = payloads(kit)
        edited = kit.with_brand({"revision": "3"}, DATE)
        parts["core.json"] = edited.part("core.json")
        self.assertEqual(payloads(edited), parts)

    def test_explicit_and_inferred_manifest(self):
        parts = payloads(self.studio)
        self.assertEqual(Kit.from_parts(parts).to_bytes(), self.studio.to_bytes())
        del parts["manifest.json"]
        inferred = Kit.from_parts(parts)
        self.assertEqual(inferred.extensions, self.studio.extensions)
        parts.clear()
        self.assertEqual(inferred.assets, self.studio.assets)

    def test_required_and_optional(self):
        path = FIXTURES / "unsupported-required.brandx"
        with self.assertRaisesRegex(ValueError, "Unsupported required"):
            Kit.load(path)
        with ZipFile(path) as reader:
            parts = {k: reader.read(k) for k in ("manifest.json", "core.json", "extensions/future.json")}
        manifest = json.loads(parts["manifest.json"])
        manifest["extensions"][0]["required"] = False
        parts["manifest.json"] = encode(manifest)
        kit = Kit.from_parts(parts)
        self.assertEqual(kit.opaque, ["future"])
        self.assertEqual(payloads(Kit.from_bytes(kit.to_bytes())), parts)
        kit.opaque.clear()
        with self.assertRaises(ValueError):
            kit.with_brand({"name": "Change"}, DATE)
        with self.assertRaises(ValueError):
            kit.extension("future")
        del parts["manifest.json"]
        with self.assertRaises(ValueError):
            Kit.from_parts(parts)

    def test_opaque_dependency(self):
        parts = payloads(self.studio)
        manifest = self.studio.manifest
        for desc in manifest["extensions"]:
            if desc["id"] == "audio":
                desc["version"] = "2.0"
        parts["extensions/audio.json"] = b'{"id":"audio","version":"2.0"}'
        parts["manifest.json"] = encode(manifest)
        self.assertEqual(Kit.from_parts(parts).opaque, ["ai-video", "audio"])

    def test_bad_payloads(self):
        parts = payloads(self.studio)
        for key, data in (
            ("core.json", b'{"k":true,"k":false}'),
            ("core.json", parts["core.json"].replace(b'"Fold Studio"', b'NaN')),
            ("manifest.json", parts["manifest.json"].replace(b'"1.0"', b'"1.1"', 1)),
            ("extensions/guidelines.json", b'{}'),
            ("assets/mark.svg", parts["assets/mark.svg"].replace(b"<path", b'<path onclick="x"')),
            (TOKENS, parts[TOKENS].replace(b"{palette.ink}", b"{semantic.foreground}")),
            (TOKENS, parts[TOKENS].replace(b"{space.hairline}", b"{type.title}")),
            (TOKENS, parts[TOKENS].replace(b"components/0", b"components/9")),
        ):
            with self.subTest(path=key), self.assertRaises(ValueError):
                Kit.from_parts({**parts, key: data})

    def test_deflate_and_container_rejections(self):
        original = self.brandx.to_bytes()
        with ZipFile(BytesIO(original)) as reader:
            items = {name: reader.read(name) for name in reader.namelist()}
        self.assertEqual(Kit.from_bytes(archive(items)).to_bytes(), original)
        external = items["_rels/.rels"].replace(b'Target="', b'TargetMode="External" Target="')
        for variant in (
            original[:-1], original + b"x", original.replace(b"Viktor", b"Victor"),
            archive({**items, "_rels/.rels": external}),
            archive({**items, "../bad": b"data"}),
            archive({**items, "core.json": items["core.json"] + b" " * 200_000}),
        ):
            with self.assertRaises(ValueError):
                Kit.from_bytes(variant)


if __name__ == "__main__":
    unittest.main()
