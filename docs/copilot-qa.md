# Copilot QA workflow and tooling

## What changed

The earlier failures were not caused by a lack of browser access. Placeholder controls
and shallow assertions were accepted without checking the intended user outcome. A green
test that expects Undo to remain disabled does not prove that editing works.

`.github\copilot-instructions.md` now directs UI work through the repository-local
`ui-regression-qa` skill before completion. It calls for an action/outcome inventory, real
browser interaction, failure/cancellation checks, and durable regressions. It also
distinguishes browser recovery from disk saves, actual output from control presence,
and synthetic native fixtures from installed-user migration.

This improves the agent's workflow; it is not a deterministic policy engine or a promise
of zero bugs. Executable behavioral tests in CI remain the repeatable backstop. Exploratory
QA still needs intent/specification: a browser tool cannot infer what Save should mean.

## Loading and verifying

Copilot CLI 1.0.109 discovers repository instructions and skills from these locations.
New sessions can discover the files without a global installation. In a running session,
use `/skills reload` to refresh skills and `/instructions` to inspect instruction sources.

From the repository, inspect discovery with:

```powershell
copilot skill list --json
copilot instruction list --json
```

The skill intentionally has no blanket `allowed-tools` grant, global hook, server, or
account dependency. Existing permissions still apply. Documentation-only work does not
trigger a full browser matrix through these instructions.

## Tools worth adding

| Tool | What it adds | Recommendation |
| --- | --- | --- |
| Existing Chrome DevTools tools / faster CDP skill | Browser inspection, screenshots, console/network investigation and interaction | Already available in this setup. Use isolated synthetic sessions; another browser plugin is not the first missing piece. |
| [Playwright CLI + skills](https://github.com/microsoft/playwright-cli) | Token-efficient exploratory browser automation for coding agents; CLI sessions use in-memory profiles by default | Useful alternative if standardizing browser tooling. Microsoft recommends evaluating CLI + skills for coding agents. It does not replace committed Playwright tests. |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Accessibility-tree browser tools with persistent agent/browser interaction | Alternative when MCP integration is preferred. Avoid adding both browser stacks without a concrete need; explicitly isolate profiles and do not attach personal logged-in sessions. |
| [`@axe-core/playwright`](https://playwright.dev/docs/accessibility-testing) | Automated checks for missing labels, invalid accessibility markup, contrast and similar violations in each scanned UI state | Best next test dependency to evaluate. Scan opened menus/dialogs as well as the initial page. It does not detect no-op business actions or prove complete accessibility. |
| [Context7](https://github.com/upstash/context7) | Current, version-specific library documentation through CLI/skills or MCP | Useful for avoiding obsolete APIs, not a QA replacement. Only send public documentation questions, never private code, documents, credentials, or internal URLs. Authentication/setup requires a separate decision. |
| [Awesome Copilot](https://github.com/github/awesome-copilot) | A catalog of reusable skills, agents and plugins | Browse for focused workflows, review the actual files and permissions, and avoid stacking overlapping instructions or blindly trusting marketplace entries. |

No third-party tool, package, global plugin, MCP server, or hook was installed by this
change. The safest immediate improvement is the local QA workflow plus existing test CI.
An end-of-turn hook that reruns tests is not proof that buttons perform the right actions;
it can also repeat expensive checks on unrelated work.

## Sources

- [GitHub: adding Copilot CLI skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) documents `SKILL.md`, required `name`/`description`, discovery directories, and permission caveats.
- This CLI build's documentation (`copilot skill`, `copilot instruction list`, `/skills`, `/instructions`, and `copilot plugin`) was checked before choosing repository-local configuration.
- Microsoft's [MCP/CLI comparison](https://github.com/microsoft/playwright-mcp#playwright-mcp-vs-playwright-cli) explains the browser-tool tradeoff.
- Playwright's [accessibility guide](https://playwright.dev/docs/accessibility-testing) explicitly notes the limits of automated accessibility checks.
