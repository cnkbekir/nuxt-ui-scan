# Contributing to nuxt-ui-scan

Thank you for your interest in contributing to `nuxt-ui-scan`! We welcome contributions of all kinds, including bug fixes, new audit rules, documentation improvements, and feature requests.

---

## 🛠️ Development Setup

1. **Fork and Clone the Repository**
   ```bash
   git clone https://github.com/cnkbekir/nuxt-ui-scan.git
   cd nuxt-ui-scan
   ```

2. **Install Dependencies**
   We use [`pnpm`](https://pnpm.io/) as our package manager.
   ```bash
   pnpm install
   ```

3. **Build the Project**
   ```bash
   pnpm build
   ```

4. **Run Unit Tests**
   ```bash
   pnpm test
   ```

5. **Try the CLI and MCP server locally**
   ```bash
   node bin/nuxt-ui-scan.js .     # scan this repo
   node bin/nuxt-ui-scan.js mcp   # stdio MCP server
   ```
   Run `npx nuxt-ui-scan mcp` from outside this repo: inside it, npx resolves the local package and fails with `command not found`.

6. **Docs site** (Nuxt UI, deployed to GitHub Pages from `main`)
   ```bash
   pnpm build && cd docs && pnpm install && pnpm dev
   ```
   Rule pages, `llms.txt`, `llms-full.txt`, the per-rule `.md` files and `RULES.md` are generated from `src/rules/` and `src/rules/notes.json` by `docs/scripts/export-rules.mjs`. After changing rules or notes run `pnpm build && pnpm --dir docs export-rules` and commit `RULES.md` (CI fails if it is stale).

---

## 📐 Adding a New Audit Rule

`nuxt-ui-scan` uses deterministic AST parsing (`@vue/compiler-sfc`) and file-level static checks to evaluate Nuxt UI & Vue projects.

### Step-by-Step Guide:

1. **Create the Rule File**: Add your rule in the appropriate category under `src/rules/`:
   - `src/rules/foundation/`
   - `src/rules/forms/`
   - `src/rules/interaction/`
   - `src/rules/states/`
   - `src/rules/a11y/`
   - `src/rules/production/`

2. **Implement the `Rule` Interface**:
   ```typescript
   import type { Rule, RuleResult } from '../../types/rule.js';
   import type { AuditContext } from '../../types/context.js';

   export const myNewRule: Rule = {
     id: 'CATEGORY_00X',
     name: 'Human Readable Name',
     category: 'Foundation', // 'Foundation' | 'Forms' | 'Interaction' | 'States' | 'Accessibility' | 'Production'
     description: 'Short description of what this rule verifies.',
     weight: 10,
     check(ctx: AuditContext): RuleResult {
       // Perform AST or string check on ctx.files or ctx.vueFiles
       const passed = true; // your logic here

       return {
         ruleId: 'CATEGORY_00X',
         name: 'Human Readable Name',
         category: 'Foundation',
         passed,
         score: passed ? 10 : 0,
         maxScore: 10,
         weight: 10,
         evidence: passed ? 'Check succeeded.' : 'Missing required component/pattern.',
         fixSuggestion: 'How the developer can fix this issue.',
       };
     },
   };
   ```

3. **Register the Rule**: Export and add your rule to `src/rules/index.ts`.

4. **Add Unit Tests**: Write unit tests in `tests/` covering both passing and failing scenarios using `vitest`.

---

## 🧪 Testing Guidelines

- Run all unit tests before submitting a Pull Request:
  ```bash
  pnpm test
  ```
- Ensure CLI execution works locally:
  ```bash
  node bin/nuxt-ui-scan.js .
  ```
- After changing dependencies, `exports`, `bin` or the build, check the package as users install it:
  ```bash
  pnpm build && pnpm test:package
  ```
- The package supports Node.js 18; the unit tests need Node.js 20 or newer (Vitest 4). CI runs the unit tests on 20 and 22, and `test:package` on 18.

---

## 📜 Commit Messages & Pull Requests

- Keep commit messages concise and descriptive.
- Ensure your branch is up-to-date with `main`.
- Open a Pull Request on GitHub with a summary of changes and reference any related issues.

---

## 📦 Release & Versioning

Releases are automated via GitHub Actions and **NPM Trusted Publishers (OIDC)**.

### NPM Trusted Publisher (OIDC) Setup:
- **Registry Settings**: On npmjs.com, configure Trusted Publisher for repository `cnkbekir/nuxt-ui-scan` with workflow `publish.yml`.
- **Workflow Requirements**: Requires Node.js `22.x`, `npm@11`, `id-token: write` permission, and `registry-url: 'https://registry.npmjs.org'`. No `NPM_TOKEN` secret is needed.

### How to Publish a New Version:

1. **Bump the version on a branch and open a PR**:
   ```bash
   git checkout -b chore/release-x.y.z
   npm version minor --no-git-tag-version   # or patch / major; also syncs plugin/ via the "version" script
   ```
   Set the same version in `server.json` (`version` and `packages[0].version`), commit as `chore(release): prepare vX.Y.Z`, and merge the PR once CI is green.

2. **Publish a GitHub Release** with tag `vX.Y.Z` targeting `main`:
   ```bash
   gh release create vX.Y.Z --target main --title vX.Y.Z --notes-file notes.md
   ```

[`publish.yml`](.github/workflows/publish.yml) then tests, builds and publishes to npm with `--provenance`, publishes `server.json` to the official MCP Registry (`io.github.cnkbekir/nuxt-ui-scan`, GitHub OIDC), and moves the major tag (`v0`) used by the GitHub Action.

---

Thank you for helping build a better UI/UX audit tool for the Nuxt ecosystem! 🚀

