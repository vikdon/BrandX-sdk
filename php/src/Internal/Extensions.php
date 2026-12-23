<?php

declare(strict_types=1);

namespace Vikdon\BrandX\Internal;

use InvalidArgumentException;
use stdClass;

/** Cross-document constraints for supported BRANDX 1.0 extensions. */
final class Extensions
{
    public const DEPENDENCIES = [
        'guidelines' => [],
        'typography' => [],
        'color-system' => [],
        'layout' => [],
        'imagery' => [],
        'brand-strategy' => [],
        'verbal-identity' => [],
        'motion' => [],
        'audio' => [],
        'video' => [],
        'generative-ai' => [],
        'examples' => [],
        'legal' => [],
        'sources' => [],
        'ai-video' => ['audio', 'brand-compliance', 'generative-ai', 'motion', 'verbal-identity', 'video'],
        'digital-ui-ux' => [],
        'social-media' => [],
        'print-packaging' => [],
        'spatial-3d' => [],
        'e-commerce' => [],
        'environmental-branding' => [],
        'ai-agents' => [],
        'brand-compliance' => [],
        'accessibility' => [],
        'brand-governance' => [],
    ];

    private array $rules = [];
    private array $animations = [];
    private array $cues = [];
    private array $profiles = [];
    private array $effects = [];
    private array $components = [];
    private array $prompts = [];

    private function __construct(private readonly array $types, private readonly array $assets)
    {
    }

    /**
     * @param array<string, stdClass> $active Schema-validated modules after dependency checks.
     * @param array<string, string> $types Effective token types indexed by full reference.
     * @param array<string, string> $assets Asset ID to media type.
     */
    public static function check(array $active, array $types, array $assets): void
    {
        $check = new self($types, $assets);
        foreach ($active as $id => $doc) {
            $check->rules[$id] = self::index($doc->rules, $id);
            foreach ($doc->rules as $rule) {
                $bindings = self::index($rule->tokens ?? [], $rule->id, 'ref');
                foreach ($bindings as $binding) {
                    $check->token($binding->ref, $binding->type);
                }
                foreach ($rule->assets ?? [] as $asset) {
                    $check->asset($asset);
                }
            }
        }
        if (isset($active['motion'])) {
            $check->motion($active['motion']);
        }
        if (isset($active['audio'])) {
            $check->audio($active['audio']);
        }
        if (isset($active['video'])) {
            $check->video($active['video']);
        }
        $check->prompts = self::index($active['generative-ai']->prompts ?? [], 'prompts');
        foreach ($check->prompts as $prompt) {
            foreach ($prompt->references ?? [] as $reference) {
                $check->asset($reference);
            }
        }
        if (isset($active['ai-video'])) {
            $check->plan($active['ai-video']);
        }
    }

    /** @return array<string, stdClass> */
    private static function index(array $items, string $label, string $key = 'id'): array
    {
        $result = [];
        foreach ($items as $item) {
            $name = $item->{$key};
            if (isset($result[$name])) {
                throw new InvalidArgumentException("$label: duplicate $key $name");
            }
            $result[$name] = $item;
        }
        return $result;
    }

    private static function lookup(array $index, string $name, string $label): mixed
    {
        return $index[$name] ?? throw new InvalidArgumentException("$label: unresolved reference $name");
    }

    private static function range(stdClass $item, string $low, string $high, string $label): void
    {
        if ($item->{$low} > $item->{$high}) {
            throw new InvalidArgumentException("$label: $low exceeds $high");
        }
    }

    private function token(string $name, string $expected): void
    {
        $type = self::lookup($this->types, $name, 'token');
        if ($type !== $expected) {
            throw new InvalidArgumentException("$name: expected $expected, found $type");
        }
    }

    private function asset(string $name, ?string $family = null): void
    {
        $type = self::lookup($this->assets, $name, 'asset');
        if ($family !== null && !str_starts_with($type, $family . '/')) {
            throw new InvalidArgumentException("$name: expected a $family asset, found $type");
        }
    }

    private function rule(string $name, string ...$topics): void
    {
        [$module, $local] = explode('#', $name, 2);
        $entries = self::lookup($this->rules, $module, 'module');
        $rule = self::lookup($entries, $local, $module);
        if ($topics && !in_array($rule->topic, $topics, true)) {
            throw new InvalidArgumentException("$name: expected topic in " . implode(', ', $topics));
        }
    }

    private function motion(stdClass $motion): void
    {
        $this->animations = self::index($motion->animations ?? [], 'motion');
        $previous = [];
        foreach ($this->animations as $animation) {
            $name = $animation->id;
            $this->token($animation->duration, 'duration');
            $this->token($animation->easing, 'cubicBezier');
            if (isset($animation->delay)) {
                $this->token($animation->delay, 'duration');
            }
            if (isset($animation->asset)) {
                $this->asset($animation->asset, 'image');
            }
            if (isset($animation->after) && !isset($previous[$animation->after])) {
                throw new InvalidArgumentException("$name: after must name an earlier animation");
            }
            $previous[$name] = true;
            $frames = $animation->keyframes;
            if ($frames[0]->at != 0 || $frames[count($frames) - 1]->at != 1) {
                throw new InvalidArgumentException("$name: keyframes must start at 0 and end at 1");
            }
            $keys = (array) $frames[0];
            for ($i = 1; $i < count($frames); ++$i) {
                $frame = (array) $frames[$i];
                if (count($frame) !== count($keys) || array_diff_key($keys, $frame)
                    || $frames[$i - 1]->at >= $frames[$i]->at) {
                    throw new InvalidArgumentException("$name: inconsistent or unordered keyframes");
                }
            }
        }
    }

    private function audio(stdClass $audio): void
    {
        $this->cues = self::index($audio->cues ?? [], 'audio');
        $this->token($audio->mix->fadeIn, 'duration');
        $this->token($audio->mix->fadeOut, 'duration');
        foreach ($this->cues as $cue) {
            if (isset($cue->asset)) {
                $this->asset($cue->asset, 'audio');
            }
        }
    }

    private function video(stdClass $video): void
    {
        $this->profiles = self::index($video->profiles ?? [], 'video profiles');
        $this->effects = self::index($video->effects ?? [], 'video effects');
        $this->components = self::index($video->components ?? [], 'video components');
        self::range($video->editing, 'minShotFrames', 'maxShotFrames', 'video editing');
        if (isset($video->editing->transition)) {
            $this->token($video->editing->transition, 'transition');
        }
        foreach ($this->profiles as $profile) {
            $area = $profile->safeArea;
            if ($area->left + $area->right >= 1 || $area->top + $area->bottom >= 1) {
                throw new InvalidArgumentException("$profile->id: safe area must have positive width and height");
            }
        }
        foreach ($this->effects as $effect) {
            $this->rule($effect->reference, 'effects');
            if (isset($effect->asset)) {
                if ($effect->type === 'lut') {
                    if (self::lookup($this->assets, $effect->asset, $effect->id) !== 'application/octet-stream') {
                        throw new InvalidArgumentException("$effect->id: LUT asset must use the .cube profile");
                    }
                } else {
                    $this->asset($effect->asset, 'image');
                }
            }
            $parameters = self::index($effect->parameters, $effect->id, 'name');
            foreach ($parameters as $param) {
                if ($param->value < $param->min || $param->value > $param->max) {
                    throw new InvalidArgumentException("$effect->id: parameter $param->name out of range");
                }
            }
        }
        foreach ($this->components as $component) {
            self::index($component->slots, $component->id);
            foreach (['typography', 'color'] as $field) {
                if (isset($component->{$field})) {
                    $this->token($component->{$field}, $field);
                }
            }
            foreach ($component->effects ?? [] as $effect) {
                self::lookup($this->effects, $effect, $component->id);
            }
        }
    }

    private function plan(stdClass $plan): void
    {
        $brief = $plan->brief;
        $this->rule($brief->callToAction, 'call-to-action');
        foreach ($plan->storytelling->exclusions as $ref) {
            $this->rule($ref, 'exclusion');
        }
        foreach ($plan->cinematography as $ref) {
            $this->rule($ref, 'camera', 'framing', 'lighting', 'focus');
        }
        $scenes = self::index($plan->scenes, 'scenes');
        $minimum = 0;
        foreach ($scenes as $scene) {
            self::range($scene, 'minFrames', 'maxFrames', $scene->id);
            if (isset($scene->component)) {
                self::lookup($this->components, $scene->component, $scene->id);
            }
            $minimum += $scene->minFrames;
        }
        if ($minimum > $brief->maxFrames) {
            throw new InvalidArgumentException('ai-video: minimum scene lengths exceed the brief');
        }

        $visuals = $plan->visuals;
        foreach ($visuals->colors as $color) {
            $this->token($color, 'color');
        }
        $this->token($visuals->typography, 'typography');
        $this->asset($visuals->logo, 'image');
        foreach ($visuals->effects ?? [] as $effect) {
            self::lookup($this->effects, $effect, 'visuals');
        }
        if (isset($visuals->lut) && self::lookup($this->effects, $visuals->lut, 'visuals')->type !== 'lut') {
            throw new InvalidArgumentException('ai-video: lut must resolve to a LUT effect');
        }
        $this->bindings($plan, $scenes);

        $generation = $plan->generation;
        if (self::lookup($this->prompts, $generation->prompt, 'generation')->modality !== 'video') {
            throw new InvalidArgumentException('ai-video: prompt must be for video');
        }
        foreach ($generation->policies as $ref) {
            $this->rule($ref);
        }
        foreach ($plan->compliance as $ref) {
            $this->rule($ref);
        }
        $outputs = self::index($plan->outputs, 'outputs', 'profile');
        self::lookup($outputs, $brief->profile, 'brief');
        foreach ($outputs as $output) {
            self::lookup($this->profiles, $output->profile, 'outputs');
            foreach ($output->accessibility as $ref) {
                $this->rule($ref);
            }
        }
    }

    private function bindings(stdClass $plan, array $scenes): void
    {
        $motion = [];
        foreach ($plan->motion as $binding) {
            $scene = $binding->scene;
            $animation = $binding->animation;
            self::lookup($scenes, $scene, 'motion');
            self::lookup($this->animations, $animation, 'motion');
            if (isset($motion[$scene][$animation])) {
                throw new InvalidArgumentException("$scene: duplicate animation $animation");
            }
            $motion[$scene][$animation] = true;
        }
        $audio = [];
        foreach ($plan->audio as $binding) {
            $scene = $binding->scene;
            self::lookup($scenes, $scene, 'audio');
            $cue = self::lookup($this->cues, $binding->cue, 'audio');
            if (isset($audio[$scene][$binding->cue])) {
                throw new InvalidArgumentException("$scene: duplicate cue $binding->cue");
            }
            $audio[$scene][$binding->cue] = true;
            if (isset($binding->syncTo)) {
                $sync = $binding->syncTo;
                if (!isset($motion[$scene][$sync]) || $cue->event !== $this->animations[$sync]->trigger) {
                    throw new InvalidArgumentException("$scene: audio sync needs a bound animation with the same event");
                }
            }
        }
    }
}
