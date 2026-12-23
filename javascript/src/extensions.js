// BRANDX 1.0 extension dependencies and semantic checks.
const modules = [
  'guidelines', 'typography', 'color-system', 'layout', 'imagery',
  'brand-strategy', 'verbal-identity', 'motion', 'audio', 'video',
  'generative-ai', 'examples', 'legal', 'sources', 'ai-video',
  'digital-ui-ux', 'social-media', 'print-packaging', 'spatial-3d',
  'e-commerce', 'environmental-branding', 'ai-agents', 'brand-compliance',
  'accessibility', 'brand-governance',
];

const DEPENDENCIES = new Map(modules.map(id => [id, []]));
DEPENDENCIES.set('ai-video', [
  'audio', 'brand-compliance', 'generative-ai', 'motion', 'verbal-identity', 'video',
]);

export function dependenciesFor(id) {
  return DEPENDENCIES.get(id)?.slice();
}

function index(items, label, key = 'id') {
  const result = new Map();
  for (const item of items) {
    const name = item[key];
    if (result.has(name)) throw new Error(`${label} has a duplicate ${key} "${name}".`);
    result.set(name, item);
  }
  return result;
}

function lookup(map, key, label) {
  if (!map.has(key)) throw new Error(`${label} has an unresolved reference "${key}".`);
  return map.get(key);
}

function checkRange(item, low, high, label) {
  if (item[low] > item[high]) throw new Error(`${label} has ${low} greater than ${high}.`);
}

// Inputs are Maps of active schema-validated modules, resolved token types
// and asset media types. The caller has already checked the dependency graph.
export function checkExtensions(documents, tokens, assets) {
  function token(name, expected) {
    const actual = lookup(tokens, name, 'Token binding');
    if (actual !== expected) throw new Error(`Expected ${expected} at ${name}, found ${actual}.`);
  }

  function asset(name, family) {
    const type = lookup(assets, name, 'Asset binding');
    if (family && !type.startsWith(family + '/')) {
      throw new Error(`Expected an asset of type ${family} at ${name}, found ${type}.`);
    }
  }

  const rules = new Map();
  for (const [module, doc] of documents) rules.set(module, index(doc.rules, module));

  function rule(name, ...topics) {
    const [module, local] = name.split('#');
    const entry = lookup(lookup(rules, module, 'Rule module'), local, module);
    if (topics.length && !topics.includes(entry.topic)) {
      throw new Error(`${name} requires a topic from ${topics.join(', ')}.`);
    }
  }

  for (const entries of rules.values()) {
    for (const entry of entries.values()) {
      const bindings = index(entry.tokens ?? [], entry.id, 'ref');
      for (const [name, binding] of bindings) token(name, binding.type);
      for (const name of entry.assets ?? []) asset(name);
    }
  }

  const animations = index(documents.get('motion')?.animations ?? [], 'Motion');
  const previous = new Set();
  for (const [name, animation] of animations) {
    token(animation.duration, 'duration');
    token(animation.easing, 'cubicBezier');
    if (animation.delay) token(animation.delay, 'duration');
    if (animation.asset) asset(animation.asset, 'image');
    if (animation.after && !previous.has(animation.after)) {
      throw new Error(`${name} must refer to an earlier animation in "after".`);
    }
    previous.add(name);
    const frames = animation.keyframes;
    if (frames[0].at !== 0 || frames[frames.length - 1].at !== 1) {
      throw new Error(`${name} keyframes must start at 0 and end at 1.`);
    }
    const keys = Object.keys(frames[0]);
    for (let i = 1; i < frames.length; i++) {
      const frame = frames[i];
      if (frames[i - 1].at >= frame.at || Object.keys(frame).length !== keys.length ||
          keys.some(key => !Object.hasOwn(frame, key))) {
        throw new Error(`${name} has inconsistent or unordered keyframes.`);
      }
    }
  }

  const audio = documents.get('audio');
  const cues = index(audio?.cues ?? [], 'Audio');
  if (audio) {
    token(audio.mix.fadeIn, 'duration');
    token(audio.mix.fadeOut, 'duration');
    for (const cue of cues.values()) {
      if (cue.asset) asset(cue.asset, 'audio');
    }
  }

  const video = documents.get('video');
  const profiles = index(video?.profiles ?? [], 'Video profiles');
  const effects = index(video?.effects ?? [], 'Video effects');
  const components = index(video?.components ?? [], 'Video components');
  if (video) {
    checkRange(video.editing, 'minShotFrames', 'maxShotFrames', 'Video editing');
    if (video.editing.transition) token(video.editing.transition, 'transition');
  }
  for (const [name, profile] of profiles) {
    const area = profile.safeArea;
    if (area.left + area.right >= 1 || area.top + area.bottom >= 1) {
      throw new Error(`${name} safe area must have positive width and height.`);
    }
  }
  for (const [name, effect] of effects) {
    rule(effect.reference, 'effects');
    if (effect.asset) {
      if (effect.type === 'lut') {
        if (lookup(assets, effect.asset, name) !== 'application/octet-stream') {
          throw new Error(`${name} LUT asset must use the .cube profile.`);
        }
      } else {
        asset(effect.asset, 'image');
      }
    }
    const parameters = index(effect.parameters, name, 'name');
    for (const param of parameters.values()) {
      if (param.value < param.min || param.value > param.max) {
        throw new Error(`${name} effect parameter ${param.name} is out of range.`);
      }
    }
  }
  for (const [name, component] of components) {
    index(component.slots, name);
    if (component.typography) token(component.typography, 'typography');
    if (component.color) token(component.color, 'color');
    for (const effect of component.effects ?? []) lookup(effects, effect, name);
  }

  const prompts = index(documents.get('generative-ai')?.prompts ?? [], 'Prompts');
  for (const prompt of prompts.values()) {
    for (const reference of prompt.references ?? []) asset(reference);
  }

  const plan = documents.get('ai-video');
  if (!plan) return;
  const {brief, visuals, generation} = plan;
  rule(brief.callToAction, 'call-to-action');
  for (const ref of plan.storytelling.exclusions) rule(ref, 'exclusion');
  for (const ref of plan.cinematography) rule(ref, 'camera', 'framing', 'lighting', 'focus');
  const scenes = index(plan.scenes, 'Scenes');
  let minimumFrames = 0;
  for (const [name, scene] of scenes) {
    checkRange(scene, 'minFrames', 'maxFrames', name);
    if (scene.component) lookup(components, scene.component, name);
    minimumFrames += scene.minFrames;
  }
  if (minimumFrames > brief.maxFrames) throw new Error('Minimum scene lengths exceed the AI Video brief.');

  for (const color of visuals.colors) token(color, 'color');
  token(visuals.typography, 'typography');
  asset(visuals.logo, 'image');
  for (const name of visuals.effects ?? []) lookup(effects, name, 'Visuals');
  if (visuals.lut && lookup(effects, visuals.lut, 'Visuals').type !== 'lut') {
    throw new Error('The AI Video LUT must resolve to a LUT effect.');
  }

  // The ID grammar excludes "#", so these composite keys are unambiguous.
  const bindings = new Set();
  for (const {scene, animation} of plan.motion) {
    lookup(scenes, scene, 'Motion');
    lookup(animations, animation, 'Motion');
    const pair = scene + '#' + animation;
    if (bindings.has(pair)) throw new Error(`${scene} has a duplicate animation "${animation}".`);
    bindings.add(pair);
  }
  const audioBindings = new Set();
  for (const {scene, cue, syncTo} of plan.audio) {
    lookup(scenes, scene, 'Audio');
    const entry = lookup(cues, cue, 'Audio');
    const pair = scene + '#' + cue;
    if (audioBindings.has(pair)) throw new Error(`${scene} has a duplicate cue "${cue}".`);
    audioBindings.add(pair);
    if (syncTo && (!bindings.has(scene + '#' + syncTo) || entry.event !== animations.get(syncTo).trigger)) {
      throw new Error(`${scene} audio sync requires an animation in this scene with the same event.`);
    }
  }

  if (lookup(prompts, generation.prompt, 'Generation').modality !== 'video') {
    throw new Error('AI Video requires a prompt for video.');
  }
  for (const ref of generation.policies) rule(ref);
  for (const ref of plan.compliance) rule(ref);
  const outputs = index(plan.outputs, 'Outputs', 'profile');
  lookup(outputs, brief.profile, 'Brief');
  for (const [name, output] of outputs) {
    lookup(profiles, name, 'Outputs');
    for (const ref of output.accessibility) rule(ref);
  }
}
