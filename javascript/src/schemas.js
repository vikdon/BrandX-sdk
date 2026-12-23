// Bundled BRANDX 1.0 schemas from vikdon/brandx v1.0.0. No runtime network access.
function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export const schemas = freeze({
  core: {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "BRANDX 1.0 core brand data",
    "type": "object",
    "additionalProperties": false,
    "required": ["brand", "metadata"],
    "properties": {
      "brand": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "name", "revision"],
        "properties": {
          "id": { "$ref": "#/$defs/id" },
          "name": { "$ref": "#/$defs/text" },
          "revision": { "$ref": "#/$defs/text" },
          "description": { "$ref": "#/$defs/text" }
        }
      },
      "metadata": {
        "type": "object",
        "additionalProperties": false,
        "required": ["author", "modified"],
        "properties": {
          "author": { "$ref": "#/$defs/text" },
          "modified": {
            "type": "string",
            "format": "date",
            "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}(?![\\s\\S])"
          }
        }
      },
      "assets": {
        "type": "array",
        "maxItems": 1019,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["id", "path", "source", "rights"],
          "properties": {
            "id": { "$ref": "#/$defs/id" },
            "path": { "type": "string", "maxLength": 240, "pattern": "^assets/[A-Za-z0-9][A-Za-z0-9._/-]*(?![\\s\\S])" },
            "source": { "$ref": "#/$defs/text" },
            "rights": {
              "type": "object",
              "additionalProperties": false,
              "required": ["holder", "license"],
              "properties": {
                "holder": { "$ref": "#/$defs/text" },
                "license": { "$ref": "#/$defs/text" },
                "restrictions": { "$ref": "#/$defs/text" }
              }
            }
          }
        }
      },
      "logos": {
        "type": "array",
        "maxItems": 256,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["role", "asset"],
          "properties": {
            "role": { "$ref": "#/$defs/id" },
            "asset": { "$ref": "#/$defs/id" }
          }
        }
      },
      "colors": {
        "type": "array",
        "maxItems": 256,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["role", "token"],
          "properties": {
            "role": { "$ref": "#/$defs/id" },
            "token": { "$ref": "#/$defs/token" }
          }
        }
      },
      "fonts": {
        "type": "array",
        "maxItems": 256,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["role", "family"],
          "properties": {
            "role": { "$ref": "#/$defs/id" },
            "family": { "$ref": "#/$defs/token" },
            "weight": { "$ref": "#/$defs/token" },
            "asset": { "$ref": "#/$defs/id" }
          }
        }
      }
    },
    "$defs": {
      "text": { "type": "string", "maxLength": 4096, "pattern": "\\S" },
      "id": { "type": "string", "maxLength": 64, "pattern": "^[a-z][a-z0-9]*(-[a-z0-9]+)*(?![\\s\\S])" },
      "token": {
        "type": "string",
        "maxLength": 1024,
        "pattern": "^tokens/[a-z][a-z0-9-]*\\.tokens\\.json#[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*(?![\\s\\S])"
      }
    }
  },
  manifest: {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "BRANDX 1.0 package manifest",
    "type": "object",
    "additionalProperties": false,
    "required": ["format", "formatVersion", "parts", "extensions"],
    "properties": {
      "format": { "const": "BRANDX" },
      "formatVersion": { "const": "1.0" },
      "parts": {
        "type": "array",
        "minItems": 1,
        "maxItems": 1020,
        "contains": { "properties": { "path": { "const": "core.json" } } },
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["path", "mediaType"],
          "properties": {
            "path": {
              "type": "string",
              "maxLength": 240,
              "pattern": "^(core\\.json|tokens/[a-z][a-z0-9-]*\\.tokens\\.json|extensions/[a-z][a-z0-9-]*\\.json|assets/[A-Za-z0-9][A-Za-z0-9._/-]*)(?![\\s\\S])"
            },
            "mediaType": {
              "type": "string",
              "maxLength": 127,
              "pattern": "^[a-z][a-z0-9.-]*/[a-z0-9][a-z0-9.+-]*(?![\\s\\S])"
            }
          }
        }
      },
      "extensions": {
        "type": "array",
        "maxItems": 128,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["id", "version", "required", "dependencies"],
          "properties": {
            "id": { "$ref": "#/$defs/id" },
            "version": { "$ref": "#/$defs/version" },
            "required": { "type": "boolean" },
            "dependencies": {
              "type": "array",
              "uniqueItems": true,
              "maxItems": 127,
              "items": { "$ref": "#/$defs/id" }
            }
          }
        }
      }
    },
    "$defs": {
      "id": {
        "type": "string",
        "maxLength": 64,
        "pattern": "^[a-z][a-z0-9]*(-[a-z0-9]+)*(?![\\s\\S])"
      },
      "version": {
        "type": "string",
        "pattern": "^(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})(?![\\s\\S])"
      }
    }
  },
  extensions: {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "BRANDX 1.0 extensions",
    "type": "object",
    "properties": {
      "id": {
        "enum": [
          "guidelines",
          "typography",
          "color-system",
          "layout",
          "imagery",
          "brand-strategy",
          "verbal-identity",
          "motion",
          "audio",
          "video",
          "generative-ai",
          "examples",
          "legal",
          "sources",
          "ai-video",
          "digital-ui-ux",
          "social-media",
          "print-packaging",
          "spatial-3d",
          "e-commerce",
          "environmental-branding",
          "ai-agents",
          "brand-compliance",
          "accessibility",
          "brand-governance"
        ]
      },
      "version": {"const": "1.0"},
      "rules": {"type": "array", "items": {"$ref": "#/$defs/rule"}, "minItems": 1, "maxItems": 256}
    },
    "required": ["id", "version", "rules"],
    "allOf": [
      {
        "if": {"properties": {"id": {"const": "guidelines"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["usage", "permission", "restriction", "exception"]}}
              }
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "typography"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {"properties": {"topic": {"enum": ["family", "hierarchy", "setting", "fallback"]}}}
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "color-system"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {"properties": {"topic": {"enum": ["palette", "semantics", "space", "pairing"]}}}
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "layout"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["grid", "spacing", "composition", "breakpoint"]}}
              }
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "imagery"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {"properties": {"topic": {"enum": ["photography", "illustration", "treatment"]}}}
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "brand-strategy"}}},
        "then": {
          "properties": {
            "rules": {"items": {"properties": {"topic": {"enum": ["positioning", "value", "audience"]}}}}
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "verbal-identity"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["tone", "terminology", "language", "call-to-action"]}}
              }
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "motion"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {
                  "topic": {
                    "enum": ["animation", "transition", "timing", "synchronization", "reduced-motion"]
                  }
                }
              }
            },
            "animations": {
              "type": "array",
              "items": {"$ref": "#/$defs/animation"},
              "minItems": 1,
              "maxItems": 128
            }
          },
          "required": ["animations"]
        }
      },
      {
        "if": {"properties": {"id": {"const": "audio"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {
                  "topic": {"enum": ["music", "sound", "voice", "mix", "synchronization", "rights"]}
                }
              }
            },
            "cues": {"type": "array", "items": {"$ref": "#/$defs/cue"}, "minItems": 1, "maxItems": 128},
            "mix": {"$ref": "#/$defs/mix"}
          },
          "required": ["cues", "mix"]
        }
      },
      {
        "if": {"properties": {"id": {"const": "video"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {
                  "topic": {
                    "enum": [
                      "framing",
                      "camera",
                      "lighting",
                      "focus",
                      "editing",
                      "effects",
                      "captions",
                      "overlay"
                    ]
                  }
                }
              }
            },
            "profiles": {
              "type": "array",
              "items": {"$ref": "#/$defs/profile"},
              "minItems": 1,
              "maxItems": 128
            },
            "effects": {"type": "array", "items": {"$ref": "#/$defs/effect"}, "minItems": 0, "maxItems": 128},
            "components": {
              "type": "array",
              "items": {"$ref": "#/$defs/component"},
              "minItems": 0,
              "maxItems": 128
            },
            "editing": {"$ref": "#/$defs/editing"}
          },
          "required": ["profiles", "effects", "components", "editing"]
        }
      },
      {
        "if": {"properties": {"id": {"const": "generative-ai"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {
                  "topic": {"enum": ["style", "semantics", "exclusion", "provenance", "rights", "review"]}
                }
              }
            },
            "prompts": {"type": "array", "items": {"$ref": "#/$defs/prompt"}, "minItems": 1, "maxItems": 128}
          },
          "required": ["prompts"]
        }
      },
      {
        "if": {"properties": {"id": {"const": "examples"}}},
        "then": {
          "properties": {"rules": {"items": {"properties": {"topic": {"enum": ["positive", "negative"]}}}}}
        }
      },
      {
        "if": {"properties": {"id": {"const": "legal"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {"properties": {"topic": {"enum": ["license", "restriction", "permission"]}}}
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "sources"}}},
        "then": {
          "properties": {
            "rules": {"items": {"properties": {"topic": {"enum": ["provenance", "citation", "revision"]}}}}
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "ai-video"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {
                  "topic": {
                    "enum": [
                      "brief",
                      "story",
                      "scene",
                      "direction",
                      "orchestration",
                      "generation",
                      "delivery",
                      "acceptance"
                    ]
                  }
                }
              }
            },
            "brief": {"$ref": "#/$defs/brief"},
            "storytelling": {"$ref": "#/$defs/storytelling"},
            "scenes": {"type": "array", "items": {"$ref": "#/$defs/scene"}, "minItems": 1, "maxItems": 128},
            "cinematography": {
              "type": "array",
              "items": {
                "type": "string",
                "maxLength": 100,
                "pattern": "^video#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
              },
              "minItems": 1,
              "maxItems": 128
            },
            "visuals": {"$ref": "#/$defs/visuals"},
            "motion": {
              "type": "array",
              "items": {"$ref": "#/$defs/motionBinding"},
              "minItems": 1,
              "maxItems": 128
            },
            "audio": {
              "type": "array",
              "items": {"$ref": "#/$defs/audioBinding"},
              "minItems": 1,
              "maxItems": 128
            },
            "generation": {"$ref": "#/$defs/generation"},
            "outputs": {"type": "array", "items": {"$ref": "#/$defs/output"}, "minItems": 1, "maxItems": 128},
            "compliance": {
              "type": "array",
              "items": {
                "type": "string",
                "maxLength": 100,
                "pattern": "^brand-compliance#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
              },
              "minItems": 1,
              "maxItems": 128
            }
          },
          "required": [
            "brief",
            "storytelling",
            "scenes",
            "cinematography",
            "visuals",
            "motion",
            "audio",
            "generation",
            "outputs",
            "compliance"
          ]
        }
      },
      {
        "if": {"properties": {"id": {"const": "digital-ui-ux"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {"properties": {"topic": {"enum": ["component", "state", "theme", "interaction"]}}}
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "social-media"}}},
        "then": {
          "properties": {
            "rules": {"items": {"properties": {"topic": {"enum": ["format", "composition", "platform"]}}}}
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "print-packaging"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {"properties": {"topic": {"enum": ["printing", "material", "packaging", "finish"]}}}
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "spatial-3d"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["model", "material", "augmented-reality", "virtual-reality"]}}
              }
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "e-commerce"}}},
        "then": {
          "properties": {
            "rules": {"items": {"properties": {"topic": {"enum": ["card", "photography", "storefront"]}}}}
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "environmental-branding"}}},
        "then": {
          "properties": {
            "rules": {"items": {"properties": {"topic": {"enum": ["signage", "interior", "wayfinding"]}}}}
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "ai-agents"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["behavior", "personality", "communication", "escalation"]}}
              }
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "brand-compliance"}}},
        "then": {
          "properties": {
            "rules": {"items": {"properties": {"topic": {"enum": ["measurement", "review", "exception"]}}}}
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "accessibility"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["contrast", "captions", "motion", "alternative"]}}
              }
            }
          }
        }
      },
      {
        "if": {"properties": {"id": {"const": "brand-governance"}}},
        "then": {
          "properties": {
            "rules": {
              "items": {
                "properties": {"topic": {"enum": ["authority", "approval", "status", "exception"]}}
              }
            }
          }
        }
      }
    ],
    "unevaluatedProperties": false,
    "$defs": {
      "id": {"type": "string", "maxLength": 64, "pattern": "^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"},
      "text": {"type": "string", "minLength": 1, "maxLength": 4096, "pattern": "\\S"},
      "token": {
        "type": "string",
        "maxLength": 1024,
        "pattern": "^tokens/[a-z][a-z0-9-]*[.]tokens[.]json#[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*(?![\\s\\S])"
      },
      "binding": {
        "type": "object",
        "properties": {
          "type": {
            "enum": [
              "color",
              "dimension",
              "fontFamily",
              "fontWeight",
              "duration",
              "cubicBezier",
              "number",
              "strokeStyle",
              "border",
              "transition",
              "shadow",
              "gradient",
              "typography"
            ]
          },
          "ref": {"$ref": "#/$defs/token"}
        },
        "required": ["type", "ref"],
        "additionalProperties": false
      },
      "check": {
        "oneOf": [
          {
            "type": "object",
            "properties": {"mode": {"const": "review"}, "instructions": {"$ref": "#/$defs/text"}},
            "required": ["mode", "instructions"],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "mode": {"const": "measure"},
              "metric": {
                "enum": [
                  "width-px",
                  "height-px",
                  "duration-ms",
                  "rate-fps",
                  "contrast-ratio",
                  "true-peak-dbtp",
                  "loudness-lufs"
                ]
              },
              "operator": {"enum": ["eq", "le", "ge"]},
              "value": {"type": "number"}
            },
            "required": ["mode", "metric", "operator", "value"],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "mode": {"const": "measure"},
              "metric": {"enum": ["captions-present", "transcript-present"]},
              "operator": {"const": "eq"},
              "value": {"type": "boolean"}
            },
            "required": ["mode", "metric", "operator", "value"],
            "additionalProperties": false
          }
        ]
      },
      "rule": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "topic": {"$ref": "#/$defs/id"},
          "scope": {"$ref": "#/$defs/text"},
          "obligation": {"enum": ["must", "must-not", "should", "may"]},
          "source": {"$ref": "#/$defs/text"},
          "when": {"$ref": "#/$defs/text"},
          "statement": {"$ref": "#/$defs/text"},
          "check": {"$ref": "#/$defs/check"},
          "tokens": {"type": "array", "items": {"$ref": "#/$defs/binding"}, "minItems": 1, "maxItems": 32},
          "assets": {"type": "array", "items": {"$ref": "#/$defs/id"}, "minItems": 1, "maxItems": 32}
        },
        "required": ["id", "topic", "scope", "obligation", "source", "when", "statement", "check"],
        "additionalProperties": false
      },
      "adapter": {
        "type": "object",
        "properties": {
          "name": {"$ref": "#/$defs/id"},
          "settings": {
            "type": "object",
            "minProperties": 1,
            "maxProperties": 32,
            "propertyNames": {"$ref": "#/$defs/id"},
            "additionalProperties": {"oneOf": [{"$ref": "#/$defs/text"}, {"type": "number"}, {"type": "boolean"}]}
          }
        },
        "required": ["name", "settings"],
        "additionalProperties": false
      },
      "keyframe": {
        "type": "object",
        "properties": {
          "at": {"type": "number", "minimum": 0, "maximum": 1},
          "opacity": {"type": "number", "minimum": 0, "maximum": 1},
          "x": {"type": "number", "minimum": -4, "maximum": 4},
          "y": {"type": "number", "minimum": -4, "maximum": 4},
          "scale": {"type": "number", "minimum": 0, "maximum": 20},
          "rotationDeg": {"type": "number", "minimum": -3600, "maximum": 3600}
        },
        "required": ["at"],
        "additionalProperties": false,
        "minProperties": 2
      },
      "animation": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "kind": {"enum": ["logo", "text", "enter", "exit", "transition"]},
          "asset": {"$ref": "#/$defs/id"},
          "trigger": {"$ref": "#/$defs/id"},
          "after": {"$ref": "#/$defs/id"},
          "duration": {"$ref": "#/$defs/token"},
          "delay": {"$ref": "#/$defs/token"},
          "easing": {"$ref": "#/$defs/token"},
          "repeat": {"type": "integer", "minimum": 1, "maximum": 100},
          "reducedMotion": {"enum": ["skip", "show-start", "show-end"]},
          "keyframes": {"type": "array", "items": {"$ref": "#/$defs/keyframe"}, "minItems": 2, "maxItems": 128}
        },
        "required": ["id", "kind", "trigger", "duration", "easing", "repeat", "reducedMotion", "keyframes"],
        "additionalProperties": false,
        "if": {"properties": {"kind": {"const": "logo"}}},
        "then": {"required": ["asset"]}
      },
      "cue": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "kind": {"enum": ["audio-logo", "music", "effect", "voice"]},
          "event": {"$ref": "#/$defs/id"},
          "asset": {"$ref": "#/$defs/id"},
          "character": {"$ref": "#/$defs/text"},
          "tempoBpm": {"type": "number", "minimum": 1, "maximum": 500},
          "rhythm": {"$ref": "#/$defs/text"},
          "instruments": {"type": "array", "items": {"$ref": "#/$defs/text"}, "minItems": 1, "maxItems": 32},
          "pronunciation": {"$ref": "#/$defs/text"},
          "usage": {"enum": ["reference-only", "playback-after-clearance"]},
          "synthesis": {"enum": ["prohibited", "separate-approval"]}
        },
        "required": ["id", "kind", "event", "character", "usage", "synthesis"],
        "additionalProperties": false
      },
      "mix": {
        "type": "object",
        "properties": {
          "targetLufs": {"type": "number", "minimum": -100, "maximum": 0},
          "maxTruePeakDbtp": {"type": "number", "minimum": -100, "maximum": 0},
          "duckDb": {"type": "number", "minimum": 0, "maximum": 100},
          "fadeIn": {"$ref": "#/$defs/token"},
          "fadeOut": {"$ref": "#/$defs/token"}
        },
        "required": ["targetLufs", "maxTruePeakDbtp", "duckDb", "fadeIn", "fadeOut"],
        "additionalProperties": false
      },
      "profile": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "width": {"type": "integer", "minimum": 1, "maximum": 65536},
          "height": {"type": "integer", "minimum": 1, "maximum": 65536},
          "fps": {
            "type": "object",
            "properties": {
              "numerator": {"type": "integer", "minimum": 1, "maximum": 1000000},
              "denominator": {"type": "integer", "minimum": 1, "maximum": 1000000}
            },
            "required": ["numerator", "denominator"],
            "additionalProperties": false
          },
          "dynamicRange": {"enum": ["sdr", "hdr-pq", "hdr-hlg"]},
          "primaries": {"enum": ["bt709", "bt2020", "display-p3"]},
          "safeArea": {
            "type": "object",
            "properties": {
              "top": {"type": "number", "minimum": 0, "maximum": 1},
              "right": {"type": "number", "minimum": 0, "maximum": 1},
              "bottom": {"type": "number", "minimum": 0, "maximum": 1},
              "left": {"type": "number", "minimum": 0, "maximum": 1}
            },
            "required": ["top", "right", "bottom", "left"],
            "additionalProperties": false
          },
          "captions": {"enum": ["required", "optional"]}
        },
        "required": ["id", "width", "height", "fps", "dynamicRange", "primaries", "safeArea", "captions"],
        "additionalProperties": false
      },
      "parameter": {
        "type": "object",
        "properties": {
          "name": {"$ref": "#/$defs/id"},
          "value": {"type": "number"},
          "unit": {"enum": ["px", "deg", "ratio", "percent", "ev"]},
          "min": {"type": "number"},
          "max": {"type": "number"}
        },
        "required": ["name", "value", "unit", "min", "max"],
        "additionalProperties": false
      },
      "effect": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "type": {
            "enum": ["shadow", "glow", "blur", "mask", "particles", "texture", "lut", "color-grade"]
          },
          "parameters": {"type": "array", "items": {"$ref": "#/$defs/parameter"}, "minItems": 1, "maxItems": 32},
          "reference": {
            "type": "string",
            "maxLength": 100,
            "pattern": "^video#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
          },
          "asset": {"$ref": "#/$defs/id"},
          "fallback": {"enum": ["omit", "reject"]},
          "adapter": {"$ref": "#/$defs/adapter"}
        },
        "required": ["id", "type", "parameters", "reference", "fallback"],
        "additionalProperties": false
      },
      "slot": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "kind": {"enum": ["text", "image", "video", "color"]},
          "required": {"type": "boolean"}
        },
        "required": ["id", "kind", "required"],
        "additionalProperties": false
      },
      "component": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "kind": {
            "enum": ["intro", "outro", "lower-third", "title", "captions", "watermark", "call-to-action"]
          },
          "slots": {"type": "array", "items": {"$ref": "#/$defs/slot"}, "minItems": 1, "maxItems": 32},
          "effects": {"type": "array", "items": {"$ref": "#/$defs/id"}, "minItems": 1, "maxItems": 32},
          "typography": {"$ref": "#/$defs/token"},
          "color": {"$ref": "#/$defs/token"}
        },
        "required": ["id", "kind", "slots"],
        "additionalProperties": false
      },
      "editing": {
        "type": "object",
        "properties": {
          "minShotFrames": {"type": "integer", "minimum": 1, "maximum": 10000000},
          "maxShotFrames": {"type": "integer", "minimum": 1, "maximum": 10000000},
          "rhythm": {"$ref": "#/$defs/text"},
          "transition": {"$ref": "#/$defs/token"},
          "cutOnEvent": {"$ref": "#/$defs/id"}
        },
        "required": ["minShotFrames", "maxShotFrames", "rhythm"],
        "additionalProperties": false
      },
      "prompt": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "modality": {"enum": ["text", "image", "audio", "video"]},
          "template": {"$ref": "#/$defs/text"},
          "references": {"type": "array", "items": {"$ref": "#/$defs/id"}, "minItems": 1, "maxItems": 32},
          "adapter": {"$ref": "#/$defs/adapter"}
        },
        "required": ["id", "modality", "template"],
        "additionalProperties": false
      },
      "brief": {
        "type": "object",
        "properties": {
          "goal": {"$ref": "#/$defs/text"},
          "audience": {"$ref": "#/$defs/text"},
          "channel": {"$ref": "#/$defs/text"},
          "maxFrames": {"type": "integer", "minimum": 1, "maximum": 10000000},
          "profile": {"$ref": "#/$defs/id"},
          "callToAction": {
            "type": "string",
            "maxLength": 100,
            "pattern": "^verbal-identity#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
          }
        },
        "required": ["goal", "audience", "channel", "maxFrames", "profile", "callToAction"],
        "additionalProperties": false
      },
      "storytelling": {
        "type": "object",
        "properties": {
          "arc": {"$ref": "#/$defs/text"},
          "beats": {"type": "array", "items": {"$ref": "#/$defs/text"}, "minItems": 1, "maxItems": 32},
          "emotion": {"$ref": "#/$defs/text"},
          "exclusions": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 100,
              "pattern": "^generative-ai#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
            },
            "minItems": 1,
            "maxItems": 128
          }
        },
        "required": ["arc", "beats", "emotion", "exclusions"],
        "additionalProperties": false
      },
      "scene": {
        "type": "object",
        "properties": {
          "id": {"$ref": "#/$defs/id"},
          "subject": {"$ref": "#/$defs/text"},
          "minFrames": {"type": "integer", "minimum": 1, "maximum": 10000000},
          "maxFrames": {"type": "integer", "minimum": 1, "maximum": 10000000},
          "continuity": {"$ref": "#/$defs/text"},
          "component": {"$ref": "#/$defs/id"}
        },
        "required": ["id", "subject", "minFrames", "maxFrames", "continuity"],
        "additionalProperties": false
      },
      "visuals": {
        "type": "object",
        "properties": {
          "colors": {"type": "array", "items": {"$ref": "#/$defs/token"}, "minItems": 1, "maxItems": 32},
          "typography": {"$ref": "#/$defs/token"},
          "logo": {"$ref": "#/$defs/id"},
          "effects": {"type": "array", "items": {"$ref": "#/$defs/id"}, "minItems": 1, "maxItems": 32},
          "lut": {"$ref": "#/$defs/id"}
        },
        "required": ["colors", "typography", "logo"],
        "additionalProperties": false
      },
      "motionBinding": {
        "type": "object",
        "properties": {"scene": {"$ref": "#/$defs/id"}, "animation": {"$ref": "#/$defs/id"}},
        "required": ["scene", "animation"],
        "additionalProperties": false
      },
      "audioBinding": {
        "type": "object",
        "properties": {
          "scene": {"$ref": "#/$defs/id"},
          "cue": {"$ref": "#/$defs/id"},
          "syncTo": {"$ref": "#/$defs/id"}
        },
        "required": ["scene", "cue"],
        "additionalProperties": false
      },
      "generation": {
        "type": "object",
        "properties": {
          "prompt": {"$ref": "#/$defs/id"},
          "policies": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 100,
              "pattern": "^generative-ai#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
            },
            "minItems": 1,
            "maxItems": 128
          }
        },
        "required": ["prompt", "policies"],
        "additionalProperties": false
      },
      "output": {
        "type": "object",
        "properties": {
          "profile": {"$ref": "#/$defs/id"},
          "accessibility": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 100,
              "pattern": "^brand-compliance#[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?![\\s\\S])"
            },
            "minItems": 1,
            "maxItems": 128
          }
        },
        "required": ["profile", "accessibility"],
        "additionalProperties": false
      }
    }
  },
});
