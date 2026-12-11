# nuxt-ui-scan 🔍

> **UI/UX audit CLI and MCP server for Nuxt UI & Vue: scores your app 0–100 and finds accessibility, form, loading-state and production issues in seconds. Built for AI coding agents.**

[![npm version](https://img.shields.io/npm/v/nuxt-ui-scan.svg?color=green)](https://www.npmjs.com/package/nuxt-ui-scan)
[![npm downloads](https://img.shields.io/npm/dm/nuxt-ui-scan.svg)](https://www.npmjs.com/package/nuxt-ui-scan)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D18.0.0-blue.svg)](https://nodejs.org)

**📖 Docs & full rule reference: [cnkbekir.github.io/nuxt-ui-scan](https://cnkbekir.github.io/nuxt-ui-scan/)** · for LLMs: [`llms.txt`](https://cnkbekir.github.io/nuxt-ui-scan/llms.txt) / [`llms-full.txt`](https://cnkbekir.github.io/nuxt-ui-scan/llms-full.txt)

`nuxt-ui-scan` performs static AST-based and structural audits on any codebase using **Nuxt UI** — including **Vue (Vite)** and **Nuxt** applications. It computes a normalized **0–100 UI/UX quality score** with letter grades (A–F), applies safe auto-fixes, and can generate paste-ready **AI remediation plans** for AI Coding Agents (Claude, Cursor, Copilot).

```text
$ npx nuxt-ui-scan
┌   nuxt-ui-scan
◇  Scanned 14 files (nuxt)
◇  Categories
│    Foundation     ████████████████ 100%  7/7 checks
│    Interaction    n/a — no applicable checks
│    States         n/a — no applicable checks
│    Accessibility  ████████████████ 100%  6/6 checks
│    Forms          ████████████████ 100%  1/1 checks
│    Production     ████████████████ 100%  4/4 checks
◆  All applicable checks passed.
●  💡 2 suggestion(s) (not scored)
│    • INTERACTION_002 Toast Feedback
│    • STATES_003 Lists Have Empty States (3)
└  Score: 100/100 — Grade A
```
<sub>Real output from scanning this repo's own docs site (`docs/`), which is built with Nuxt UI and checked in CI.</sub>

---

## 🤖 Use with AI coding agents

`nuxt-ui-scan` is designed to be run by agents (Claude Code, Cursor, Copilot, Codex, Windsurf…) after they create or edit Nuxt UI components. Pick one:

**MCP server** (recommended): tools `scan_project`, `fix_project` (dry run by default), `list_rules`, `explain_rule`.

```bash
# Claude Code
claude mcp add nuxt-ui-scan -- npx -y nuxt-ui-scan@latest mcp
```

```jsonc
// Cursor (.cursor/mcp.json), VS Code (.vscode/mcp.json uses "servers"), Windsurf, any MCP client
{ "mcpServers": { "nuxt-ui-scan": { "command": "npx", "args": ["-y", "nuxt-ui-scan@latest", "mcp"] } } }
```

**Claude Code plugin** (MCP server + skill in one step):

```bash
/plugin install nuxt-ui-scan --marketplace cnkbekir/nuxt-ui-scan
```

**Agent skill** for any agent that reads `SKILL.md` ([`skills/nuxt-ui-scan`](skills/nuxt-ui-scan/SKILL.md)):

```bash
npx skills add cnkbekir/nuxt-ui-scan
```

**No setup**: tell the agent to run `npx nuxt-ui-scan --prompt` and follow the plan it prints. Docs for LLMs: [`llms.txt`](https://cnkbekir.github.io/nuxt-ui-scan/llms.txt).

**Listed on**: [Official MCP Registry](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.cnkbekir/nuxt-ui-scan) (`io.github.cnkbekir/nuxt-ui-scan`) · [Context7](https://context7.com/cnkbekir/nuxt-ui-scan) (`/cnkbekir/nuxt-ui-scan`) · [Glama](https://glama.ai/mcp/servers/cnkbekir/nuxt-ui-scan) · [mcprush](https://mcprush.com/to/nuxt-ui-scan-mcp?ref=badge)

[![nuxt-ui-scan MCP server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/cnkbekir/nuxt-ui-scan/badges/card.svg)](https://glama.ai/mcp/servers/cnkbekir/nuxt-ui-scan)
[![Nuxt UI Scan MCP server](https://mcprush.com/badge/nuxt-ui-scan-mcp/card.svg)](https://mcprush.com/to/nuxt-ui-scan-mcp?ref=badge)

---

## ✨ Features

- ⚡ **Deterministic Static Audits**: Real Vue template AST (`@vue/compiler-dom`) and JS/TS script AST (`@babel/parser`) analysis across `.vue`, `.ts`, and `.js` files.
- 🎯 **Checks vs. Suggestions**: Separates concrete, scored defects (`check`) from unscored UX recommendations (`suggestion`), excluding non-applicable rules automatically.
- 📊 **Normalized 0–100 Scoring Math**: Category-weighted scoring with dynamic re-normalization across applicable categories (`A`, `B`, `C`, `D`, `F`).
- 🎨 **Beautiful Terminal UI**: Interactive prompts and visual progress bars powered by `@clack/prompts` and `picocolors`.
- 🔌 **MCP Server (`nuxt-ui-scan mcp`)**: Lets AI agents scan, auto-fix and look up rules as tools, with a Claude Code plugin and an agent skill.
- 🤖 **AI Remediation Mode (`--prompt`)**: Generates structured Markdown prompts designed for AI coding assistants to automatically fix reported violations.
- 🧩 **Nuxt Module & ESLint Plugin**: Shows findings in your editor and in `eslint .`, one ESLint rule per scan rule. The module also prints the failing checks in the `nuxt dev` terminal, with or without ESLint.
- ⚙️ **CI/CD Ready**: GitHub Action, SARIF for code scanning, inline pull request annotations, `--json` output and strict exit codes via `--fail-under <score>`.

---

## 🚀 Quick Start

Run directly without installation via `npx`:

```bash
npx nuxt-ui-scan
```

Or target a specific project directory:

```bash
npx nuxt-ui-scan /path/to/your/nuxt-project
```

### Installation

Install globally or as a dev dependency:

```bash
# npm
npm install -D nuxt-ui-scan

# pnpm
pnpm add -D nuxt-ui-scan

# yarn
yarn add -D nuxt-ui-scan
```

---

## 🛠️ CLI Usage & Flags

```text
Usage:
  $ nuxt-ui-scan [dir]

Options:
  --json                 Output results as machine-readable JSON
  --prompt               Generate an AI remediation prompt (Markdown)
  --verbose              Show every issue and suggestion detail
  --sarif <file>         Also write a SARIF 2.1.0 report (GitHub code scanning) to <file>
  --annotations          Also print GitHub Actions annotations (findings on the pull request diff)
  --fail-under <score>   Exit with code 1 if score is below specified threshold
  --fail-on <severity>   Exit with code 1 on any finding at this severity: error or warn (see "rules" below)
  --baseline <file>      Exit with code 1 only on findings that are not in the baseline file
  --update-baseline      Write the current findings to the baseline (--baseline <file>, default .nuxt-ui-scan-baseline.json)
  --framework <type>     Specify target framework: 'nuxt' or 'vue-spa' (auto-detected by default)
  --ignore <rules>       Comma-separated list of rule IDs to ignore (e.g. PRODUCTION_005,A11Y_004)
  --ignore-paths <globs> Comma-separated globs to exclude from scanning (e.g. "playground/**")
  --fix                  Automatically apply safe fixes (v-model:open, semantic colors, input types, debug console calls)
  --dry-run              Preview fixes without writing files (used with --fix)
  -h, --help             Display help information
  -v, --version          Display version number
```

### Configuration File (`.scanrc.json`)

You can also place a `.scanrc.json` or `nuxt-ui-scan.config.json` in your project root:

```json
{
  "framework": "vue-spa",
  "ignoreRules": ["PRODUCTION_005", "A11Y_004"],
  "ignorePaths": ["playground/**"],
  "rules": { "FORMS_006": "warn", "PRODUCTION_004": "off", "A11Y_005": "error" },
  "overrides": [
    { "files": ["app/components/content/examples/**"], "rules": { "FORMS_006": "off", "A11Y_003": "warn" } }
  ]
}
```

`rules` sets a severity per rule:

| Severity | Effect |
| :--- | :--- |
| `off` | Not reported. Off everywhere means the rule doesn't run (same as `ignoreRules`). |
| `warn` | Reported, but not scored and never fails the run. Default for suggestions. |
| `error` | Scored (checks) and fails `--fail-on error`. Default for checks. A suggestion set to `error` fails `--fail-on error` too, but still doesn't move the score. |

`overrides` sets severities for some paths only, without dropping those files for every other rule (as `ignorePaths` does). `files` are globs relative to the project root; when several overrides match a file, the last one wins. A check passes when it has no `error` finding left, so relaxing it for docs demos stops them from lowering the score.

`--fail-on error` fails the run on any `error` finding; `--fail-on warn` on any finding at all. With `--baseline`, only new findings count. In ESLint, `off` (per rule and per path) applies, while `warn` / `error` come from the ESLint config as usual.

### Examples

#### Standard Console Audit (Auto-detects Nuxt vs Vue SPA)
```bash
npx nuxt-ui-scan
```

#### Specify Framework & Ignore Rules
```bash
npx nuxt-ui-scan --framework vue-spa --ignore PRODUCTION_004,FOUNDATION_002
```

#### Generate AI Remediation Plan
```bash
npx nuxt-ui-scan --prompt
```

#### Preview & Apply Safe Auto-Fixes
```bash
npx nuxt-ui-scan --fix --dry-run
npx nuxt-ui-scan --fix
```

#### AI Agent Skill
A ready-to-use agent workflow skill is included at [`skills/nuxt-ui-scan/SKILL.md`](skills/nuxt-ui-scan/SKILL.md) for AI coding assistants (Claude Code, Cursor, Antigravity).

#### CI/CD Pipeline Check
```bash
npx nuxt-ui-scan --fail-under 80
```

See [GitHub Actions](#-github-actions) for pull request annotations and code scanning.

#### JSON Output for Custom Tooling
```bash
npx nuxt-ui-scan --json > audit-report.json
```

---

## 🧩 Nuxt Module & ESLint

Add the module to see findings in your editor as you type, next to your other ESLint warnings:

```bash
npx nuxt module add nuxt-ui-scan
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', 'nuxt-ui-scan'],
})
```

The module works on its own. When `nuxt dev` starts it prints the score and the failing checks, each with the file and line of its first finding. After a save it prints what the change did: the findings it added, with the fix for each, and the number it fixed. A save that changes no finding prints nothing.

```text
[nuxt-ui-scan] ℹ UI score 52/100 (F): 3 checks fail
  STATES_002  Fetch Errors Are Handled  app/pages/index.vue:2
  A11Y_001    Icon-only Buttons Have Accessible Names  app/pages/index.vue:9 +1 more
  A11Y_002    Images Have Alt Text  app/pages/index.vue:10
  Full report: npx nuxt-ui-scan

[nuxt-ui-scan] ℹ UI score 58/100 (F), was 52
  ✓ app/pages/index.vue: 1 fixed, 3 left
```

With [`@nuxt/eslint`](https://eslint.nuxt.com) installed, the module also adds the scan rules to the ESLint config it generates, so the findings show up in the editor and in `eslint .`. No change to `eslint.config.mjs` is needed.

```text
app/pages/index.vue
  8:5  warning  Icon-only Buttons Have Accessible Names: Add aria-label="…" (or a label prop / visible text)  nuxt-ui-scan/a11y-001
  9:5  warning  Images Have Alt Text: Add alt="description" (or alt="" for purely decorative images)          nuxt-ui-scan/a11y-002
```

| Option | Default | Description |
| --- | --- | --- |
| `uiScan.eslint` | `true` | Add the scored checks to the ESLint config. `'all'` adds the suggestions too, `false` leaves ESLint alone. |
| `uiScan.report` | `true` | Print the score and the failing checks when the dev server starts, and what each save did to the findings. |

Each scan rule is one ESLint rule, named after its ID: `A11Y_001` is `nuxt-ui-scan/a11y-001`. Change a severity or turn a rule off like any other ESLint rule, or with `ignoreRules` / `"rules": { "ID": "off" }` / `overrides` in `.scanrc.json`, which the CLI, the MCP server and ESLint all read:

```js
// eslint.config.mjs
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  rules: {
    'nuxt-ui-scan/a11y-002': 'error',
    'nuxt-ui-scan/production-001': 'off',
  },
})
```

### Vue (Vite) projects

Use the plugin directly in a flat config. It needs a parser for `.vue` files, which [`eslint-plugin-vue`](https://eslint.vuejs.org) sets up:

```js
// eslint.config.mjs
import vue from 'eslint-plugin-vue'
import nuxtUiScan from 'nuxt-ui-scan/eslint'

export default [
  ...vue.configs['flat/recommended'],
  nuxtUiScan.configs.recommended, // or nuxtUiScan.configs.all for the suggestions too
]
```

In a CommonJS config (`eslint.config.cjs`) use `const nuxtUiScan = require('nuxt-ui-scan/eslint').default`. This needs Node 20.19 or newer; the package is ESM.

The plugin scans the nearest folder with a `package.json`. Set `settings: { 'nuxt-ui-scan': { root: 'apps/web' } }` to name another one.

### What ESLint shows and what it does not

The rules run on the whole project, exactly as the CLI runs them, so a finding that depends on another file (a focus style in your global CSS, a toast shown elsewhere) is the same in both. ESLint reports the findings that belong to a file it lints. Findings about something missing from the project, such as no `error.vue` or no favicon, have no file to attach to: the CLI, the MCP server and the dev-server score cover those.

The project is read once per ESLint process and only an edited file is parsed again: on a project with 400 components, a full `eslint .` adds about a second and a lint after an edit adds about 40 ms.

---

## 🤖 GitHub Actions

Add the action to a workflow. Findings show up as annotations on the pull request diff, and the job fails when the score drops below `fail-under`:

```yaml
# .github/workflows/ui-audit.yml
name: UI audit
on: [pull_request]

jobs:
  nuxt-ui-scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: cnkbekir/nuxt-ui-scan@v0
        with:
          fail-under: 80
```

| Input | Default | Description |
| :--- | :--- | :--- |
| `directory` | `.` | Project directory to scan (for monorepos, e.g. `apps/web`). |
| `fail-under` | – | Fail when the score (0–100) is below this value. |
| `ignore` | – | Comma-separated rule IDs to skip. |
| `ignore-paths` | – | Comma-separated globs to exclude. |
| `framework` | auto | `nuxt` or `vue-spa`. |
| `fail-on` | – | `error` or `warn`: fail on any finding at that severity (see [`rules`](#configuration-file-scanrcjson)). |
| `baseline` | – | Baseline file: fail only on new findings and annotate only those. See [Adopting on an existing codebase](#adopting-on-an-existing-codebase). |
| `annotations` | `true` | Show findings on the pull request diff. |
| `sarif-file` | `nuxt-ui-scan.sarif` | Where to write the SARIF report. |
| `upload-sarif` | `false` | Upload the report to GitHub code scanning. |
| `version` | `latest` | `nuxt-ui-scan` version from npm. |

Outputs: `score`, `grade`, `new-findings` (with `baseline`), `sarif-file`.

GitHub shows at most 10 warning annotations per step on the diff; the heaviest checks come first. To keep every finding as a code scanning alert in the **Security** tab, set `upload-sarif: true` and grant the permission. Private repositories need GitHub Advanced Security for this.

```yaml
    permissions:
      contents: read
      security-events: write
    steps:
      # …
      - uses: cnkbekir/nuxt-ui-scan@v0
        with:
          upload-sarif: true
```

Other CI systems can run the CLI directly: `npx nuxt-ui-scan --sarif nuxt-ui-scan.sarif --fail-under 80`.

### Adopting on an existing codebase

An existing app usually starts with a low score, and a `fail-under` above it breaks every pull request. Record the current findings in a baseline instead, commit it, and fail only on new ones:

```bash
npx nuxt-ui-scan --update-baseline   # writes .nuxt-ui-scan-baseline.json in the project directory
```

```yaml
      - uses: cnkbekir/nuxt-ui-scan@v0
        with:
          baseline: .nuxt-ui-scan-baseline.json   # relative to the repository root, e.g. apps/web/.nuxt-ui-scan-baseline.json
```

- A finding is matched by rule, file and the offending code, not by line number, so edits elsewhere in a file don't make it new.
- Only new findings are annotated on the diff. New suggestions are annotated but never fail the job.
- The run reports how many baseline findings were fixed. Run `--update-baseline` again to drop them, so they can't come back unnoticed.
- `--baseline` can be combined with `--fail-under`.

---

## 📋 Audit Rules

`nuxt-ui-scan` includes **39 deterministic rules** (**28 scored checks** + **11 unscored suggestions**) across 6 core audit categories:

| Category | Rules | Description & Focus |
| :--- | :---: | :--- |
| **Foundation** | 8 (7 checks, 1 suggestion) | `<UApp>` wrapper presence, error boundary/handler, `@nuxt/ui` registration, `@import "@nuxt/ui"` CSS check, favicon, 404 handling, metadata, color mode toggle suggestion. |
| **Forms** | 6 (5 checks, 1 suggestion) | `<UForm>` validation schema, error surfacing (`<UFormField name>` / `@error`), semantic input types, placeholder vs label, submit controls, required indicators. |
| **Interaction** | 6 (2 checks, 4 suggestions) | `<UCommandPalette>` shortcuts (`defineShortcuts`), overlay `v-model:open`, `useToast()` feedback, mobile navigation, breadcrumbs for nested pages, destructive action confirmation. |
| **States** | 5 (3 checks, 2 suggestions) | Non-blocking fetch loading states (`useFetch`/`useAsyncData`/`useQuery`), fetch error handling, empty states for lists, async button pending state, submit success feedback. |
| **Accessibility** | 8 (7 checks, 1 suggestion) | Icon-only button labels, image `alt` text, form control labels, heading hierarchy (`h1`–`h6`), skip link suggestion, focus indicator preservation, keyboard click accessibility, overlay accessible title. |
| **Production** | 6 (4 checks, 2 suggestions) | Debug `console.*` calls, hardcoded API URLs, static inline styles (excluding CSS custom properties), semantic Nuxt UI `color` props, `@nuxt/image` suggestion, responsive layout suggestion. |

Rules that rely on Nuxt UI v3+ APIs (`<UApp>`, `v-model:open`, semantic colors, `@import "@nuxt/ui"`, overlay `title`) are skipped automatically, and never auto-fixed, when `package.json` pins Nuxt UI v2. Templates under `components/OgImage/` (rendered to images by nuxt-og-image) are not audited.

---

## 💯 Scoring Algorithm

Only applicable **checks** contribute to the 0–100 score. Unscored **suggestions** and **not-applicable** rules/categories never affect the score; remaining applicable categories are dynamically re-normalized to 100:

| Category | Max Normalized Points |
| :--- | :---: |
| **Accessibility** | 25 |
| **Foundation** | 20 |
| **States** | 20 |
| **Forms** | 15 |
| **Interaction** | 10 |
| **Production** | 10 |

### Letter Grades

- **90 – 100**: Grade **A**
- **80 – 89**: Grade **B**
- **70 – 79**: Grade **C**
- **60 – 69**: Grade **D**
- **< 60**: Grade **F**

---

## 💻 Programmatic API

You can also use `nuxt-ui-scan` programmatically in Node.js or build scripts:

```typescript
import { createContext, runAudit, calculateScore } from 'nuxt-ui-scan';

// Create audit context for a directory
const ctx = await createContext('/path/to/project');

// Run all built-in rules
const summary = await runAudit(ctx);

console.log(`Total Score: ${summary.totalScore}/100 (Grade ${summary.grade})`);
```

---

## 🧱 Contributing

Development setup, adding rules and the release process are in [CONTRIBUTING.md](CONTRIBUTING.md).

---

## 🙏 Credits & Acknowledgements

This project was inspired by **[`TheOrcDev/shadscan`](https://github.com/TheOrcDev/shadscan)** — a UI/UX audit CLI tool for Shadcn UI and Next.js applications. `nuxt-ui-scan` adapts these audit concepts specifically for the **Nuxt UI & Vue** ecosystem.

---

## 📄 License

[MIT](LICENSE) © 2026 nuxt-ui-scan

