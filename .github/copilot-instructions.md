# Docin contribution instructions

- Keep changes surgical and preserve surrounding formatting and line endings.
- Use the pinned Bun version from `.bun-version`; do not assume the global Bun matches.
- Follow `docs\testing.md` for test commands and current coverage. Use `bun run test`, not bare `bun test`.
- Preserve the 768x600 CSS-pixel minimum, unsupported-mobile policy, workspace data, production app identity, and release version unless explicitly asked to change them.

## UI completion gate

For changes to interactive UI, editor commands, rendering, navigation, composition, or
project import/save behavior, load `.github\skills\ui-regression-qa\SKILL.md` and complete
its applicable checks before reporting success. Do not wait for the user to request QA.

Every changed control needs an expected observable outcome and a justified disabled state.
A visible button, connected callback, successful build, DOM snapshot, or green unit suite
alone is not evidence that the user workflow works. Exercise real browser behavior and
leave focused regression tests for new/fixed behavior.

Use synthetic projects and isolated browser contexts. Never inspect personal profiles,
require a user's login for routine Docin QA, or modify global plugins, permissions, hooks,
or credentials without approval. Report unavailable validation as blocked, not passed.

Documentation-only changes do not need browser runs. For code changes that are pushed,
check GitHub Actions for the exact pushed commit, not an older green run. Do not publish a
release or change signing/app identity as part of routine QA.

See `docs\copilot-qa.md` for the rationale and optional tooling.
