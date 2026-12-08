// Generates the docs site's data and agent-facing files from the built package (../dist):
//   app/data/rules.json, app/data/rule-notes.json   (used by the Nuxt pages)
//   public/llms.txt, public/llms-full.txt            (https://llmstxt.org)
//   public/rules/<slug>.md                           (Markdown twin of every rule page)
//   public/sitemap.xml, public/robots.txt
//   ../RULES.md                                      (committed; CI fails if stale)
// Run `pnpm build` at the repo root first.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const docsRoot = resolve(here, '..');
const repoRoot = resolve(docsRoot, '..');
const { rules, ruleNotes, ruleSlug } = await import(pathToFileURL(resolve(repoRoot, 'dist/index.js')).href);
const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));

const SITE_URL = (process.env.NUXT_PUBLIC_SITE_URL || 'https://cnkbekir.github.io/nuxt-ui-scan').replace(/\/$/, '');
const REPO = 'https://github.com/cnkbekir/nuxt-ui-scan';
const CATEGORIES = ['foundation', 'forms', 'interaction', 'states', 'accessibility', 'production'];
const label = (c) => c[0].toUpperCase() + c.slice(1);

const write = (rel, content) => {
  const file = resolve(docsRoot, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

// --- Page data -------------------------------------------------------------
const data = rules.map((r) => ({
  id: r.id,
  slug: ruleSlug(r.id),
  name: r.name,
  category: r.category,
  kind: r.kind,
  weight: r.weight,
  framework: r.framework ?? 'all',
  description: r.description,
  minNuxtUi: r.minNuxtUi ?? null,
}));
write('app/data/rules.json', JSON.stringify(data, null, 2) + '\n');
write('app/data/rule-notes.json', JSON.stringify(ruleNotes, null, 2) + '\n');

// --- Markdown for agents ---------------------------------------------------
const SETUP = `## Use it from an AI coding agent

nuxt-ui-scan ships an MCP server (stdio) with four tools: \`scan_project\` (score + file:line findings as a remediation plan or JSON), \`fix_project\` (safe auto-fixes, dry run by default), \`list_rules\` and \`explain_rule\`.

Claude Code:

\`\`\`bash
claude mcp add nuxt-ui-scan -- npx -y nuxt-ui-scan@latest mcp
# or install the plugin (MCP server + skill):
/plugin install nuxt-ui-scan --marketplace cnkbekir/nuxt-ui-scan
\`\`\`

Cursor, VS Code, Windsurf and other MCP clients (\`mcp.json\`):

\`\`\`json
{ "mcpServers": { "nuxt-ui-scan": { "command": "npx", "args": ["-y", "nuxt-ui-scan@latest", "mcp"] } } }
\`\`\`

Agent skill (Claude Code, Cursor, Codex, and other agents that read SKILL.md):

\`\`\`bash
npx skills add cnkbekir/nuxt-ui-scan
\`\`\`

Without MCP, run the CLI directly:

\`\`\`bash
npx nuxt-ui-scan --prompt          # Markdown remediation plan for an agent
npx nuxt-ui-scan --json            # machine-readable report
npx nuxt-ui-scan --fix --dry-run   # preview safe fixes, then --fix to apply
npx nuxt-ui-scan --fail-under 80   # CI gate
\`\`\`

Ignore rules with \`--ignore RULE_ID\` or \`.scanrc.json\`: \`{ "ignoreRules": ["PRODUCTION_004"], "ignorePaths": ["playground/**"] }\`.`;

const OVERVIEW = `# nuxt-ui-scan

> ${pkg.description}. Deterministic static analysis (Vue template and Babel script ASTs) of Nuxt and Vue + Vite projects that use Nuxt UI (ui.nuxt.com), with ${rules.length} rules in 6 categories.

Run it after creating or editing \`.vue\` components, forms, overlays (UModal, UDrawer, USlideover) or data fetching (useFetch, useAsyncData, useQuery) in a Nuxt UI project. Fix the "Required fixes" (scored checks) first; "suggestions" never lower the score.`;

// Wrap bare component tags (<UApp>, <UFormField required>) in backticks so Markdown renderers don't treat them as HTML.
// Text already inside `code spans` is left alone.
const codeTags = (text) =>
  text
    .split(/(`[^`]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/<\/?[A-Za-z][\w.:-]*(?:\s[^<>]*)?>/g, (tag) => `\`${tag}\``)))
    .join('');

function ruleMarkdown(r, headingLevel = 1) {
  const h = '#'.repeat(headingLevel);
  const n = ruleNotes[r.id];
  const kind = r.kind === 'check' ? `scored check (weight ${r.weight})` : 'suggestion (not scored)';
  const lines = [
    `${h} ${r.id}: ${r.name}`,
    '',
    `Category: ${label(r.category)} · Kind: ${kind} · Framework: ${r.framework ?? 'all'}${r.minNuxtUi ? ` · Nuxt UI: v${r.minNuxtUi}+` : ''} · Page: ${SITE_URL}/rules/${ruleSlug(r.id)}`,
    '',
    codeTags(r.description),
  ];
  if (n) {
    lines.push('', `${h}# Why it matters`, '', codeTags(n.why), '', `${h}# What it detects`, '', codeTags(n.detects));
    lines.push('', `${h}# Flagged`, '', '```vue', n.bad, '```', '', `${h}# Passes`, '', '```vue', n.good, '```');
  }
  lines.push('', `Ignore: \`npx nuxt-ui-scan --ignore ${r.id}\` or \`"ignoreRules": ["${r.id}"]\` in .scanrc.json.`, '');
  return lines.join('\n');
}

for (const r of rules) write(`public/rules/${ruleSlug(r.id)}.md`, ruleMarkdown(r));

const ruleIndex = CATEGORIES.map((c) => {
  const items = rules
    .filter((r) => r.category === c)
    .map((r) => `- [${r.id}: ${r.name}](${SITE_URL}/rules/${ruleSlug(r.id)}.md): ${r.kind === 'suggestion' ? '(suggestion) ' : ''}${r.description}`);
  return `## ${label(c)} rules\n\n${items.join('\n')}`;
}).join('\n\n');

write(
  'public/llms.txt',
  `${OVERVIEW}

${SETUP}

${ruleIndex}

## Optional

- [Full documentation in one file](${SITE_URL}/llms-full.txt): every rule with rationale and flagged/passing examples
- [README](${REPO}#readme)
- [npm package](https://www.npmjs.com/package/nuxt-ui-scan)
`
);

write(
  'public/llms-full.txt',
  `${OVERVIEW}

${SETUP}

## Scoring

Only applicable scored checks count. Category weights (re-normalised to 100 across applicable categories): Accessibility 25, Foundation 20, States 20, Forms 15, Interaction 10, Production 10. Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F < 60.

${rules.map((r) => ruleMarkdown(r, 2)).join('\n')}`
);

// --- RULES.md in the repo root (indexed by GitHub, Context7 and agents browsing the repo; CI checks it is current)
writeFileSync(
  resolve(repoRoot, 'RULES.md'),
  `<!-- Generated by docs/scripts/export-rules.mjs from src/rules. Do not edit by hand: run \`pnpm build && pnpm --dir docs export-rules\`. -->

# nuxt-ui-scan rules

${rules.length} rules that nuxt-ui-scan checks in Nuxt and Vue projects using Nuxt UI. Scored **checks** affect the 0–100 score; **suggestions** do not. Every rule also has a page at ${SITE_URL}/rules.

${CATEGORIES.map((c) => `- [${label(c)}](#${c}-rules)`).join('\n')}

${CATEGORIES.map((c) => `## ${label(c)} rules\n\n${rules.filter((r) => r.category === c).map((r) => ruleMarkdown(r, 3)).join('\n')}`).join('\n')}`
);

// --- Sitemap & robots ------------------------------------------------------
const today = new Date().toISOString().slice(0, 10);
const paths = ['/', '/rules', ...data.map((r) => `/rules/${r.slug}`)];
write(
  'public/sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `  <url><loc>${SITE_URL}${p}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`
);
write('public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);

console.log(`Exported ${data.length} rules, llms.txt, llms-full.txt, ${rules.length} Markdown pages, sitemap with ${paths.length} URLs.`);
