# Developer & Agent Guidelines for nuxt-ui-scan

This document outlines architectural decisions, design patterns, testing strategies, and release workflows for AI assistants and developers contributing to `nuxt-ui-scan`.

---

## 🏗️ Architecture & Project Structure

- **`src/cli.ts`**: Command-line entry point (`cac` parser, `@clack/prompts` UI). `nuxt-ui-scan mcp` starts the MCP server.
- **`src/core/config.ts`**: `.scanrc.json` / `nuxt-ui-scan.config.json` loader shared by the CLI and the MCP server.
- **`src/mcp/server.ts`**: MCP server (stdio) with `scan_project`, `fix_project`, `list_rules`, `explain_rule`. Nothing may write to stdout here except the transport; log to stderr.
- **`src/core/project.ts`**: keeps each scanned project in memory for the life of a long process (ESLint in an editor, the Nuxt dev server), parses only the changed files again and runs each rule once per project state.
- **`src/eslint/`**: ESLint plugin (`nuxt-ui-scan/eslint`). `index.ts` wraps every scan rule as one ESLint rule (`A11Y_001` → `nuxt-ui-scan/a11y-001`) on top of `core/project.ts`. Rules are never rewritten for ESLint: the plugin reports the linted file's share of a whole-project run, so it cannot drift from the CLI. ESLint rules are synchronous, so rule `check` functions must stay synchronous (`runRuleSync` skips one that returns a promise).
- **`src/nuxt/module.ts`**: Nuxt module (`modules: ['nuxt-ui-scan']`, resolved through the `./nuxt` export). Adds the ESLint plugin to the config `@nuxt/eslint` generates (hook `eslint:config:addons`) and, in `nuxt dev`, prints the failing checks at start and what each save did to the findings (`report.ts` formats both; hook `builder:watch` triggers the re-scan). It must be useful without `@nuxt/eslint`. Keep it light: it loads the scan engine with a dynamic import.
- **`src/rules/notes.json`**: Per-rule `why` / `detects` / `bad` / `good` docs. Every rule needs an entry (enforced by `tests/mcp.test.ts`); it feeds `explain_rule`, `--prompt` docs links, the docs site, `llms.txt` and the per-rule `.md` pages.
- **`src/core/context.ts`**: Scans workspace files and performs **framework auto-detection** (`nuxt` vs `vue-spa`).
- **`src/core/baseline.ts`**: `--baseline` / `--update-baseline`. Fingerprint = `ruleId + project-relative path + whitespace-collapsed evidence` (no line number), counted per fingerprint; SARIF `partialFingerprints` use it plus the occurrence number (`<fp>:<n>`). Changing the fingerprint inputs invalidates every committed baseline: bump the `nuxtUiScan/v1` key and the baseline `version` if you must.
- **`src/core/runner.ts`**: Runs active audit rules, filters out framework-incompatible rules and ignored rule IDs.
- **`src/core/scoring.ts`**: Normalizes scores across 6 categories (Foundation, Forms, Interaction, States, Accessibility, Production).
- **`src/rules/`**: Deterministic static audit rules categorized by focus area.
- **`src/reporters/`**: Console, JSON, and AI remediation prompt generators.

**Performance**: facts derived from one file or script block go through `memoize()` (`src/core/script.ts`), keyed by the `ParsedFile` / `ScriptBlock` object. An unchanged file keeps its object, so a re-run after an edit only recomputes the edited file. Use it for any new per-file AST walk. `tsup` builds the four entries (`index`, `cli`, `eslint`, `nuxt`) with `splitting: true` so they share one copy of the engine.

---

## ⚙️ Framework Auto-Detection & Rule Filtering

`nuxt-ui-scan` supports both **Nuxt 3 applications** and **Vue 3 / Vite Single Page Applications (SPAs)** using `@nuxt/ui`:

1. **Detection Logic**:
   - Checks `package.json` for `nuxt`, `@nuxt/kit`, `@nuxt/module-builder` dependencies or presence of `nuxt.config.*`.
   - If not found, defaults to `vue-spa` if `vue` or `@nuxt/ui` dependencies exist.
2. **Framework-Specific Rules**:
   - Rules can specify `framework: 'nuxt'` or `framework: 'vue-spa'` in their `Rule` interface.
   - Nuxt-only rules (e.g. `PRODUCTION_004` for `<NuxtImg>` and `FOUNDATION_002` for `error.vue`) automatically adapt or skip on `vue-spa` projects to avoid false positives.

---

## 🛠️ Configuration & CLI Options

- `--framework <nuxt|vue-spa>`: Overrides automatic framework detection.
- `--ignore <ruleIds>`: Ignores specific rules by comma-separated IDs (e.g. `--ignore PRODUCTION_004,FOUNDATION_002`).
- `.scanrc.json` or `nuxt-ui-scan.config.json`: Allows persistent configuration in project root:
  ```json
  {
    "framework": "vue-spa",
    "ignoreRules": ["PRODUCTION_004", "FOUNDATION_002"],
    "rules": { "FORMS_006": "warn" },
    "overrides": [{ "files": ["docs/**"], "rules": { "A11Y_003": "off" } }]
  }
  ```
- Severity (`src/core/severity.ts`) is applied once, in `runAudit` (`applyRuleConfig`), so the CLI, MCP, Nuxt module and fixer agree. A check passes when it has no `error` finding; a check at `warn` is not scored. `RuleResult.severity` / `RuleViolation.severity` are set only when they differ from the default, so the JSON shape doesn't change without config. Reporters must split findings with `errorFindings` / `warnFindings`, not by `kind`.

---

## 🤖 Agent Distribution

- **MCP Registry**: `package.json#mcpName` must equal `server.json#name` (`io.github.cnkbekir/nuxt-ui-scan`). The `publish-mcp-registry` job in `publish.yml` syncs the version and publishes after npm; `ci.yml` validates `server.json` on every PR. Keep `server.json#description` ≤ 100 chars.
- **Claude Code plugin**: lives in `plugin/` (not the repo root: a top-level `bin/` would be put on PATH and blocks claude.ai/Cowork installs). Marketplace manifest is `.claude-plugin/marketplace.json` (source `./plugin`); MCP server in `plugin/.mcp.json`. `plugin/skills/` is a copy of `skills/`: after editing the skill run `pnpm sync:plugin` (CI checks it). Validate with `claude plugin validate plugin --strict` and `claude plugin validate .`.
- **Skill**: `skills/nuxt-ui-scan/SKILL.md` is installable with `npx skills add cnkbekir/nuxt-ui-scan`.
- **LLM docs**: `docs/scripts/export-rules.mjs` generates `llms.txt`, `llms-full.txt` and `rules/<slug>.md` from `dist/`.
- **Context7**: library `/cnkbekir/nuxt-ui-scan` (verified). `context7.json` limits indexing to the README, `RULES.md` and the skill; keep contributor-only content in CONTRIBUTING.md (excluded). `context7-refresh.yml` re-indexes on pushes to `main` that touch those files (needs the `CONTEXT7_API_KEY` secret).
- **Glama** (claimed, [listing](https://glama.ai/mcp/servers/cnkbekir/nuxt-ui-scan)): Glama builds and runs the server from the repo using a build spec set in its admin UI (not in the repo): build steps `pnpm install --frozen-lockfile`, `pnpm build`; CMD `node bin/nuxt-ui-scan.js mcp` (Glama wraps it with `mcp-proxy`); env schema `{"type":"object","properties":{},"required":[]}` (an empty `{}` is rejected). **If the MCP start command, `bin/` path or build script changes, update that spec too**, or the Glama build test and score break. `glama.json` (repo root) declares the maintainer. Glama's own release numbering (0.1.0…) is unrelated to npm versions.
- **mcprush** (claimed): auto-ingested from the MCP Registry; nothing to maintain.
- **awesome-mcp-servers** (punkpeye): listed under Developer Tools. Its maintainers require a Glama backlink in our README. Keep the Glama link/badge in the README's "Listed on" block.
- **npm download counts**: since Dec 2026 they're mostly registry mirrors and security scanners (downloads spread evenly across every version). To gauge real use, look at the latest version's share during a week with no releases.

## 🚀 Releasing & CI/CD Workflows

Releases are published to NPM via GitHub Actions OIDC Trusted Publishing ([`.github/workflows/publish.yml`](.github/workflows/publish.yml)).

### Key Trusted Publisher Requirements:
1. **Node & NPM Version**: Uses Node.js `22.x` and installs `npm@11` (`npm install -g npm@11`) for native OIDC token handshake support.
2. **Registry Configuration**: `registry-url: 'https://registry.npmjs.org'` must be set in `actions/setup-node@v4`.
3. **No Auth Token Secret**: `NODE_AUTH_TOKEN` secret MUST NOT be passed when using Trusted Publisher OIDC.
4. **Permissions**: Job permissions must include `id-token: write` and `contents: read`.
5. **Publish Command**: Uses `npm publish --provenance --access public`.

---

## 🧪 Testing

All rules and core utilities must have corresponding Vitest unit tests in `tests/`:
```bash
pnpm test
pnpm build
pnpm test:package
```

`pnpm test:package` (`scripts/smoke-package.mjs`) packs the build, installs the tarball in an empty project and runs the CLI, MCP server, ESLint plugin, Nuxt module and library. The package supports Node 18 but Vitest 4 needs Node 20, so CI runs the unit tests on 20/22 and only this script on 18 (job `package-node-18`): it is the only Node 18 check, so add new entry points to it. Vitest 5 drops Node 20.
