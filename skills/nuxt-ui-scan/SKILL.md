---
name: nuxt-ui-scan
description: Run deterministic AST-based UI/UX, accessibility, forms, states, and Nuxt UI v4 audits on Nuxt or Vue projects using nuxt-ui-scan, apply safe auto-fixes, and remediate remaining checks.
---

# Nuxt UI Scan Workflow

Use `nuxt-ui-scan` to verify UI/UX quality, accessibility, forms, async states, and Nuxt UI v4 patterns after creating or editing `.vue` components, forms, overlays, or data-fetching logic.

## 0. Prefer the MCP tools when available

If the `nuxt-ui-scan` MCP server is connected (`claude mcp add nuxt-ui-scan -- npx -y nuxt-ui-scan@latest mcp`), use its tools instead of the shell commands below: `scan_project` (plan or JSON), `fix_project` (call with `dryRun: true` first, then `dryRun: false`), `explain_rule` for any rule ID you do not recognise, and `list_rules`.

## 1. Scan the Project

Run the machine-readable JSON output or AI remediation prompt:

```bash
npx nuxt-ui-scan --json
```

Or generate a Markdown remediation plan grouped into **Required fixes** (`check` rules that affect the 0–100 score) and **Optional improvements** (`suggestion` rules that do not affect the score):

```bash
npx nuxt-ui-scan --prompt
```

## 2. Preview & Apply Safe Auto-Fixes

For mechanical issues (`INTERACTION_006` overlay `v-model:open`, `PRODUCTION_006` semantic `color`, `FORMS_003` semantic `<UInput>` `type`, and `PRODUCTION_001` debug `console.*` statements), preview first and then apply:

```bash
npx nuxt-ui-scan --fix --dry-run
npx nuxt-ui-scan --fix
```

## 3. Remediate Remaining Checks

Fix remaining **Required fixes** (`kind: "check"`) file by file, prioritizing:

1. **Accessibility (`A11Y_*`)**: Add `aria-label` or `label` to icon-only `<UButton>`, `alt` to images/`<UAvatar :src>`, `<UFormField label="…">` around form controls, `title="…"` (or `#title`/`#header`) on `<UModal>`/`<UDrawer>`/`<USlideover>`, and keyboard handlers (`<UButton>` or `tabindex="0"` + `@keydown`) on clickable elements.
2. **Forms (`FORMS_*`)**: Bind `:schema` or `:validate` on `<UForm>`, add matching `name="…"` on `<UFormField>`, pair `@submit` with a submit button, and avoid placeholder-only inputs.
3. **States (`STATES_*`)**: Read `pending`/`status`/`asyncStatus` for non-blocking `useFetch`/`useAsyncData`/`useQuery`, handle `error`, and add `loading-auto` or `:loading` on async buttons.
4. **Foundation & Production**: Ensure `<UApp>` wraps the root template, `@import "@nuxt/ui"` is in CSS, error boundaries/404 routes exist, and API URLs live in runtime config.

## 4. Verify

For details and flagged/passing examples of any rule, see `https://cnkbekir.github.io/nuxt-ui-scan/rules/<rule-id-lowercase-with-dash>.md` (e.g. `a11y-002.md`).

Re-run the scan to confirm the score improves and no new check violations remain:

```bash
npx nuxt-ui-scan --json
```

## 5. ESLint Warnings From The Same Rules

Projects that use the Nuxt module (`modules: ['nuxt-ui-scan']` with `@nuxt/eslint`) or the ESLint plugin (`nuxt-ui-scan/eslint`) report the same findings through ESLint. The module also prints the failing checks in the `nuxt dev` terminal, and after each save the findings that save added or fixed. A warning from `nuxt-ui-scan/a11y-001` is rule `A11Y_001`: look it up with `explain_rule` (or the rule's docs page) and fix it the same way. ESLint only shows findings that belong to a file; run the scan as well for project-level findings such as a missing `error.vue`.
