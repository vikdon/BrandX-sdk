"""Run after installing the Python SDK. Optionally pass a directory of valid kits."""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from brandx import Kit

HERE = Path(__file__).resolve().parent
FIXTURES = HERE.parent / "fixtures"
ADAPTERS = {
    "javascript": ["node", HERE / "interop.mjs"],
    "php": [os.environ.get("PHP_BIN", "php"), HERE / "interop.php"],
}
DATE = "2026-12-23"


def run(language, action, source, output):
    command = [*ADAPTERS[language], action, source, output]
    return subprocess.check_output(command)


def payloads(kit):
    names = ["manifest.json"] + [part["path"] for part in kit.manifest["parts"]]
    return {path: kit.part(path) for path in names}


def compare(path, work):
    """Compare decoded JSON by value, and compare every re-exported payload by bytes."""
    kit = Kit.load(path)
    expected = {
        "core": kit.core,
        "tokens": kit.tokens,
        "assets": {item["id"]: sha256(kit.asset(item["id"])).hexdigest() for item in kit.assets},
        "extensions": kit.extensions,
        "opaque": kit.opaque,
    }
    source = payloads(kit)
    for language in ("python", *ADAPTERS):
        if language == "python":
            result = Kit.from_bytes(kit.to_bytes())
        else:
            output = work / "roundtrip.brandx"
            actual = json.loads(run(language, "read", path, output))
            for key, value in expected.items():
                if value != actual[key]:
                    raise AssertionError(f"{path}: {language} differs on {key}")
            result = Kit.load(output)
            output.unlink()
        if payloads(result) != source:
            raise AssertionError(f"{path}: {language} changed payloads")
    return kit


def compatibility(work):
    """The same future extension must be rejected when required and preserved otherwise."""
    path = FIXTURES / "unsupported-required.brandx"
    try:
        Kit.load(path)
    except ValueError as exc:
        if "unsupported required" not in str(exc).lower():
            raise
    else:
        raise AssertionError("Python accepted incompatible document")
    for language in ADAPTERS:
        run(language, "reject", path, "-")

    with ZipFile(path) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        parts = {item["path"]: archive.read(item["path"]) for item in manifest["parts"]}
    manifest["extensions"][0]["required"] = False
    parts["manifest.json"] = json.dumps(manifest).encode()
    optional = work / "optional.brandx"
    optional.write_bytes(Kit.from_parts(parts).to_bytes())
    if compare(optional, work).opaque != ["future"]:
        raise AssertionError("Future module should be opaque")


def exchange(work):
    """Each SDK creates a kit. Both other SDKs independently edit it."""
    languages = ("python", *ADAPTERS)
    for creator in languages:
        source = work / f"{creator}.brandx"
        if creator == "python":
            source.write_bytes(Kit.create("sample", "Café", "A. Designer", DATE).to_bytes())
        else:
            run(creator, "create", "-", source)
        original = compare(source, work)
        if original.brand != {"id": "sample", "name": "Café", "revision": "1"}:
            raise AssertionError(f"{creator} created an unexpected brand record")
        for editor in languages:
            if editor == creator:
                continue
            target = work / f"{creator}-{editor}.brandx"
            if editor == "python":
                edited = original.with_brand({"name": "Fjord", "revision": "2"}, DATE)
                target.write_bytes(edited.to_bytes())
            else:
                run(editor, "edit", source, target)
            result = compare(target, work)
            if result.brand != {"id": "sample", "name": "Fjord", "revision": "2"}:
                raise AssertionError(f"{creator} to {editor}: identity edit failed")
            if result.metadata != {"author": "A. Designer", "modified": DATE}:
                raise AssertionError(f"{creator} to {editor}: metadata changed")


def compressed(work):
    """Use a DEFLATE fixture generated at test time and compare the example briefs."""
    source = FIXTURES / "studio.brandx"
    path = work / "compressed.brandx"
    with ZipFile(source) as src, ZipFile(path, "w", compression=ZIP_DEFLATED) as out:
        for name in src.namelist():
            out.writestr(name, src.read(name))
    compare(path, work)
    examples = HERE.parent / "examples"
    import sys
    briefs = [
        json.loads(subprocess.check_output([binary, examples / filename, path]))
        for binary, filename in [
            (sys.executable, "brief.py"),
            ("node", "brief.mjs"),
            (os.environ.get("PHP_BIN", "php"), "brief.php"),
        ]
    ]
    if briefs[0] != briefs[1] or briefs[1] != briefs[2] or "brand-compliance" not in briefs[0]["rules"]:
        raise AssertionError("Inconsistent JSON handoff")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path, help="Additional valid .brandx kits")
    extra = parser.parse_args().directory
    paths = [FIXTURES / "brandx.brandx", FIXTURES / "studio.brandx"]
    if extra is not None:
        files = sorted(extra.rglob("*.brandx"))
        if not files:
            parser.error(f"No .brandx files in {extra}")
        paths.extend(files)
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        for path in paths:
            compare(path, work)
        compatibility(work)
        exchange(work)
        compressed(work)
    print(f"OK  {len(paths)} kits, required and optional extensions, 6 cross-language edits, DEFLATE, JSON briefs")


if __name__ == "__main__":
    main()
