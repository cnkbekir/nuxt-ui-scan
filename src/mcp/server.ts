import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadConfig } from '../core/config.js';
import { createContext } from '../core/context.js';
import { applyFixes, computeFixes } from '../core/fixer.js';
import { runAudit } from '../core/runner.js';
import { generateAIPrompt } from '../reporters/ai-prompt.js';
import { reportJSON } from '../reporters/json.js';
import { rules } from '../rules/index.js';
import { ruleDocsUrl, ruleNotes } from '../rules/notes.js';
import type { FrameworkType } from '../types/context.js';

const CATEGORIES = ['foundation', 'forms', 'interaction', 'states', 'accessibility', 'production'] as const;

const scanOptions = {
  dir: z
    .string()
    .optional()
    .describe('Absolute path to the project root (the folder with package.json). Defaults to the server working directory.'),
  ignoreRules: z.array(z.string()).optional().describe('Rule IDs to skip, e.g. ["PRODUCTION_004"]. Merged with .scanrc.json.'),
  ignorePaths: z.array(z.string()).optional().describe('Globs to exclude, e.g. ["playground/**"]. Merged with .scanrc.json.'),
  framework: z.enum(['nuxt', 'vue-spa']).optional().describe('Override framework auto-detection.'),
};

type ScanArgs = { dir?: string; ignoreRules?: string[]; ignorePaths?: string[]; framework?: FrameworkType };

function text(value: string, isError = false) {
  return { content: [{ type: 'text' as const, text: value }], ...(isError ? { isError: true } : {}) };
}

function resolveOptions(args: ScanArgs) {
  const projectDir = path.resolve(args.dir ?? process.cwd());
  if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) throw new Error(`Directory not found: ${projectDir}`);
  const config = loadConfig(projectDir, (m) => console.error(m));
  return {
    projectDir,
    framework: args.framework ?? config.framework,
    ignoreRules: Array.from(new Set([...(config.ignoreRules ?? []), ...(args.ignoreRules ?? [])])),
    ignorePaths: [...(config.ignorePaths ?? []), ...(args.ignorePaths ?? [])],
    ruleConfig: { rules: config.rules, overrides: config.overrides },
  };
}

async function audit(args: ScanArgs) {
  const o = resolveOptions(args);
  const ctx = await createContext(o.projectDir, { framework: o.framework, ignore: o.ignorePaths });
  return { ...o, ctx, summary: await runAudit(ctx, { ignoreRules: o.ignoreRules, ...o.ruleConfig }) };
}

function explain(id: string): string | undefined {
  const rule = rules.find((r) => r.id === id.toUpperCase());
  if (!rule) return undefined;
  const note = ruleNotes[rule.id];
  const lines = [
    `# ${rule.id} — ${rule.name}`,
    '',
    `Category: ${rule.category} · Kind: ${rule.kind === 'check' ? `scored check (weight ${rule.weight})` : 'suggestion (not scored)'} · Framework: ${rule.framework ?? 'all'}`,
    '',
    rule.description,
  ];
  if (note) {
    lines.push('', '## Why it matters', note.why, '', '## What it detects', note.detects);
    lines.push('', '## Flagged', '```vue', note.bad, '```', '', '## Passes', '```vue', note.good, '```');
  }
  lines.push(
    '',
    `Ignore with \`--ignore ${rule.id}\` or \`"rules": { "${rule.id}": "off" }\` in .scanrc.json ("warn" keeps it reported but unscored; "overrides" sets it per path).`,
    `Docs: ${ruleDocsUrl(rule.id)}`
  );
  return lines.join('\n');
}

export function createMcpServer(version: string): McpServer {
  const server = new McpServer(
    { name: 'nuxt-ui-scan', version },
    {
      instructions:
        'nuxt-ui-scan statically audits Nuxt and Vue projects that use Nuxt UI (ui.nuxt.com) for UI/UX defects: accessibility, forms, loading/error/empty states, overlays and production hygiene. ' +
        'Run scan_project after creating or editing .vue components, forms, overlays or data fetching. Fix "Required fixes" first, use fix_project for the mechanical ones (preview with dryRun first), then scan again to confirm. ' +
        'Use explain_rule for any rule ID you do not recognise.',
    }
  );

  server.registerTool(
    'scan_project',
    {
      title: 'Scan a Nuxt UI project',
      description:
        'Audit a Nuxt or Vue project that uses Nuxt UI. Returns a 0–100 score with grade and every failing rule with file:line, evidence and a fix suggestion. ' +
        'format "plan" (default) is a Markdown remediation plan for an agent to act on; "json" is the full machine-readable report.',
      inputSchema: { ...scanOptions, format: z.enum(['plan', 'json']).optional().describe('Output format. Default: plan.') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { summary } = await audit(args);
        return text(args.format === 'json' ? reportJSON(summary, rules) : generateAIPrompt(summary, rules));
      } catch (error) {
        return text(error instanceof Error ? error.message : String(error), true);
      }
    }
  );

  server.registerTool(
    'fix_project',
    {
      title: 'Apply safe auto-fixes',
      description:
        'Apply deterministic, safe fixes: overlay v-model -> v-model:open (INTERACTION_006), raw colors -> semantic color props (PRODUCTION_006), ' +
        'semantic <UInput type> (FORMS_003) and removing debug console.* calls (PRODUCTION_001). dryRun defaults to true: call once to preview, then again with dryRun: false to write files.',
      inputSchema: { ...scanOptions, dryRun: z.boolean().optional().describe('Preview only, do not write files. Default: true.') },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const dryRun = args.dryRun ?? true;
        const before = await audit(args);
        const fixes = applyFixes(computeFixes(before.ctx, before.ignoreRules, before.ruleConfig), dryRun);
        const lines = [`${dryRun ? 'Would apply' : 'Applied'} ${fixes.fixesApplied} fix(es) in ${fixes.filesChanged} file(s).`];
        for (const f of fixes.details.filter((d) => d.edits.length > 0)) {
          lines.push('', `- ${f.relativePath}`);
          for (const e of f.edits) lines.push(`  - line ${e.line} ${e.ruleId}: ${e.description}`);
        }
        if (!dryRun && fixes.fixesApplied > 0) {
          const after = await audit(args);
          lines.push('', `Score: ${before.summary.totalScore} -> ${after.summary.totalScore} (grade ${after.summary.grade}). Run scan_project for the remaining issues.`);
        } else if (dryRun && fixes.fixesApplied > 0) {
          lines.push('', 'Nothing was written. Call fix_project again with dryRun: false to apply.');
        }
        return text(lines.join('\n'));
      } catch (error) {
        return text(error instanceof Error ? error.message : String(error), true);
      }
    }
  );

  server.registerTool(
    'list_rules',
    {
      title: 'List audit rules',
      description: 'List every nuxt-ui-scan rule (ID, name, category, scored check vs. suggestion, description). Optionally filter by category.',
      inputSchema: { category: z.enum(CATEGORIES).optional().describe('Only rules in this category.') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ category }) => {
      const list = rules.filter((r) => !category || r.category === category);
      const lines = list.map(
        (r) => `- ${r.id} — ${r.name} [${r.category}, ${r.kind}${r.framework && r.framework !== 'all' ? `, ${r.framework} only` : ''}]: ${r.description}`
      );
      return text(`${list.length} rules. Use explain_rule for details and examples.\n\n${lines.join('\n')}`);
    }
  );

  server.registerTool(
    'explain_rule',
    {
      title: 'Explain a rule',
      description: 'Explain one rule: why it matters, exactly what it detects, a flagged and a passing code example, and how to ignore it.',
      inputSchema: { id: z.string().describe('Rule ID, e.g. A11Y_002 or INTERACTION_006.') },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const doc = explain(id);
      return doc ? text(doc) : text(`Unknown rule "${id}". Known rules: ${rules.map((r) => r.id).join(', ')}`, true);
    }
  );

  return server;
}

export async function startMcpServer(version: string): Promise<void> {
  const server = createMcpServer(version);
  await server.connect(new StdioServerTransport());
  console.error(`nuxt-ui-scan MCP server ${version} running on stdio`);
}
