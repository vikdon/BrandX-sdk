"""Print a local JSON handoff for a designer. Never send or execute kit contents."""
import json
from pathlib import Path
import sys

from brandx import Kit

path = sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "fixtures/studio.brandx"
kit = Kit.load(path)
core = kit.core
active = {entry["id"] for entry in kit.extensions} - set(kit.opaque)
sections = ["guidelines", "generative-ai", "brand-compliance"]
# Keep redirected output readable as UTF-8 on Windows, including in pipes.
if not sys.stdout.isatty():
    sys.stdout.reconfigure(encoding="utf-8")
print(json.dumps({
    "brand": kit.brand,
    "colors": {row["role"]: kit.color(row["role"]) for row in core.get("colors", [])},
    "fonts": {row["role"]: kit.font(row["role"]) for row in core.get("fonts", [])},
    "logos": core.get("logos", []),
    "rules": {key: kit.rules(key) for key in sections if key in active},
    "uninterpreted": kit.opaque,
}, ensure_ascii=False, indent=2))
