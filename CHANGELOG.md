# Release history

## 1.0.1 · 24 December 2026

PHP only. The JavaScript and Python packages stay at 1.0.0 and are unchanged.

- PHP: `Kit::load` reads the file in blocks. It reserved 260 MiB for every kit and failed with the default memory limit of 128 MB.
- PHP: the tests run with that limit.

## 1.0.0 · 23 December 2026

Initial PHP, JavaScript and Python SDKs for BRANDX 1.0.

- Added local reading, validation, minimal creation, assembly from payloads, identity edits and deterministic export.
- Added accessors for the 13 supported DTCG token types, assets, logo roles, typography and 25 extension profiles.
- Preserved unknown optional payloads and blocked edits when their references cannot be verified.
- Included shared fixtures, three JSON handoff examples, TypeScript declarations and cross-language tests.
