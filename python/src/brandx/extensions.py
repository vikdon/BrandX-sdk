"""Semantic checks for schema-valid BRANDX 1.0 extension documents."""

DEPENDENCIES = {
    "guidelines": [],
    "typography": [],
    "color-system": [],
    "layout": [],
    "imagery": [],
    "brand-strategy": [],
    "verbal-identity": [],
    "motion": [],
    "audio": [],
    "video": [],
    "generative-ai": [],
    "examples": [],
    "legal": [],
    "sources": [],
    "ai-video": [
        "audio", "brand-compliance", "generative-ai", "motion", "verbal-identity", "video"
    ],
    "digital-ui-ux": [],
    "social-media": [],
    "print-packaging": [],
    "spatial-3d": [],
    "e-commerce": [],
    "environmental-branding": [],
    "ai-agents": [],
    "brand-compliance": [],
    "accessibility": [],
    "brand-governance": [],
}


def _index(items, label, key="id"):
    result = {}
    for item in items:
        name = item[key]
        if name in result:
            raise ValueError(f"{label}: duplicate {key} {name!r}")
        result[name] = item
    return result


def _lookup(index, name, label):
    if name not in index:
        raise ValueError(f"{label}: unresolved reference {name!r}")
    return index[name]


def _range(item, low, high, label):
    if item[low] > item[high]:
        raise ValueError(f"{label}: {low} exceeds {high}")


def check_extensions(documents: dict[str, dict], tokens: dict[str, str],
                     assets: dict[str, str]) -> None:
    """Check links, bounds and ordering after schema and dependency checks."""
    def token(name, expected):
        actual = _lookup(tokens, name, "token")
        if actual != expected:
            raise ValueError(f"{name}: expected {expected}, found {actual}")

    def asset(name, family=None):
        media_type = _lookup(assets, name, "asset")
        if family and not media_type.startswith(family + "/"):
            raise ValueError(f"{name}: expected {family} asset, found {media_type}")

    rules = {
        module: _index(doc["rules"], module)
        for module, doc in documents.items()
    }

    def rule(name, *topics):
        module, local = name.split("#", 1)
        entry = _lookup(_lookup(rules, module, "module"), local, module)
        if topics and entry["topic"] not in topics:
            raise ValueError(f"{name}: expected topic in {topics}")

    for entries in rules.values():
        for entry in entries.values():
            _index(entry.get("tokens", []), entry["id"], "ref")
            for binding in entry.get("tokens", []):
                token(binding["ref"], binding["type"])
            for name in entry.get("assets", []):
                asset(name)

    motion = documents.get("motion", {})
    animations = _index(motion.get("animations", []), "motion")
    previous = set()
    for name, animation in animations.items():
        token(animation["duration"], "duration")
        token(animation["easing"], "cubicBezier")
        if "delay" in animation:
            token(animation["delay"], "duration")
        if "asset" in animation:
            asset(animation["asset"], "image")
        if "after" in animation and animation["after"] not in previous:
            raise ValueError(f"{name}: 'after' must name an earlier animation")
        previous.add(name)
        frames = animation["keyframes"]
        if frames[0]["at"] != 0 or frames[-1]["at"] != 1:
            raise ValueError(f"{name}: keyframes must start at 0 and end at 1")
        for left, right in zip(frames, frames[1:]):
            if left.keys() != right.keys() or left["at"] >= right["at"]:
                raise ValueError(f"{name}: inconsistent or unordered keyframes")

    audio = documents.get("audio", {})
    cues = _index(audio.get("cues", []), "audio")
    if audio:
        for field in ("fadeIn", "fadeOut"):
            token(audio["mix"][field], "duration")
        for cue in cues.values():
            if "asset" in cue:
                asset(cue["asset"], "audio")

    video = documents.get("video", {})
    profiles = _index(video.get("profiles", []), "video profiles")
    effects = _index(video.get("effects", []), "video effects")
    components = _index(video.get("components", []), "video components")
    if video:
        editing = video["editing"]
        _range(editing, "minShotFrames", "maxShotFrames", "video editing")
        if "transition" in editing:
            token(editing["transition"], "transition")
    for name, profile in profiles.items():
        area = profile["safeArea"]
        if area["left"] + area["right"] >= 1 or area["top"] + area["bottom"] >= 1:
            raise ValueError(f"{name}: safe area must have positive width and height")
    for name, effect in effects.items():
        rule(effect["reference"], "effects")
        if "asset" in effect:
            if effect["type"] == "lut":
                if _lookup(assets, effect["asset"], name) != "application/octet-stream":
                    raise ValueError(f"{name}: LUT asset must use the .cube profile")
            else:
                asset(effect["asset"], "image")
        _index(effect["parameters"], name, "name")
        for param in effect["parameters"]:
            if not param["min"] <= param["value"] <= param["max"]:
                raise ValueError(f"{name}: effect parameter {param['name']} out of range")
    for name, component in components.items():
        _index(component["slots"], name)
        for field in ("typography", "color"):
            if field in component:
                token(component[field], field)
        for effect in component.get("effects", []):
            _lookup(effects, effect, name)

    prompts = _index(documents.get("generative-ai", {}).get("prompts", []), "prompts")
    for prompt in prompts.values():
        for reference in prompt.get("references", []):
            asset(reference)

    plan = documents.get("ai-video")
    if plan is None:
        return
    brief = plan["brief"]
    rule(brief["callToAction"], "call-to-action")
    for reference in plan["storytelling"]["exclusions"]:
        rule(reference, "exclusion")
    for reference in plan["cinematography"]:
        rule(reference, "camera", "framing", "lighting", "focus")
    scenes = _index(plan["scenes"], "scenes")
    for name, scene in scenes.items():
        _range(scene, "minFrames", "maxFrames", name)
        if "component" in scene:
            _lookup(components, scene["component"], name)
    if sum(s["minFrames"] for s in scenes.values()) > brief["maxFrames"]:
        raise ValueError("ai-video: minimum scene lengths exceed the brief")
    visuals = plan["visuals"]
    for color in visuals["colors"]:
        token(color, "color")
    token(visuals["typography"], "typography")
    asset(visuals["logo"], "image")
    for name in visuals.get("effects", []):
        _lookup(effects, name, "visuals")
    if "lut" in visuals and _lookup(effects, visuals["lut"], "visuals")["type"] != "lut":
        raise ValueError("ai-video: lut must resolve to a LUT effect")

    bindings = set()
    for binding in plan["motion"]:
        scene, name = binding["scene"], binding["animation"]
        _lookup(scenes, scene, "motion")
        _lookup(animations, name, "motion")
        if (scene, name) in bindings:
            raise ValueError(f"{scene}: duplicate animation {name}")
        bindings.add((scene, name))
    audio_bindings = set()
    for binding in plan["audio"]:
        scene = binding["scene"]
        _lookup(scenes, scene, "audio")
        cue = _lookup(cues, binding["cue"], "audio")
        pair = (scene, binding["cue"])
        if pair in audio_bindings:
            raise ValueError(f"{scene}: duplicate cue {binding['cue']}")
        audio_bindings.add(pair)
        if "syncTo" in binding:
            name = binding["syncTo"]
            if (scene, name) not in bindings or cue["event"] != animations[name]["trigger"]:
                raise ValueError(f"{scene}: audio sync needs a bound animation with the same event")

    generation = plan["generation"]
    if _lookup(prompts, generation["prompt"], "generation")["modality"] != "video":
        raise ValueError("ai-video: prompt must be for video")
    for reference in generation["policies"] + plan["compliance"]:
        rule(reference)
    outputs = _index(plan["outputs"], "outputs", "profile")
    _lookup(outputs, brief["profile"], "brief")
    for name, output in outputs.items():
        _lookup(profiles, name, "outputs")
        for reference in output["accessibility"]:
            rule(reference)
