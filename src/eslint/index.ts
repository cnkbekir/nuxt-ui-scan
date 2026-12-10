import { createRequire } from 'node:module';
import path from 'node:path';
import type { ESLint, Linter, Rule as ESLintRule } from 'eslint';
import { rules as scanRules } from '../rules/index.js';
import { ruleDocsUrl, ruleSlug } from '../rules/notes.js';
import type { Rule } from '../types/rule.js';
import { fileViolations, findProjectRoot } from '../core/project.js';

function readVersion(): string {
  try {
    return createRequire(import.meta.url)('../package.json').version as string;
  } catch {
    return '0.0.0';
  }
}

const NAME = 'nuxt-ui-scan';
const FILES = ['**/*.{vue,ts,tsx,js,jsx,mjs,cjs,mts,cts}'];

interface Settings {
  /** Project folder to scan. Defaults to the nearest folder with a package.json. */
  root?: string;
}

/** Wraps one scan rule as an ESLint rule. The rule runs against the whole project; this reports the linted file's share. */
function toESLintRule(rule: Rule): ESLintRule.RuleModule {
  return {
    meta: {
      type: rule.kind === 'check' ? 'problem' : 'suggestion',
      docs: { description: rule.description, url: ruleDocsUrl(rule.id) },
      schema: [],
      messages: { violation: `${rule.name}: {{fix}}` },
    },
    create(context) {
      const filePath = context.physicalFilename;
      // Blocks cut out of a file by a processor and text without a file have no place in the project.
      if (context.filename !== filePath || !path.isAbsolute(filePath)) return {};
      return {
        Program(node) {
          const settings = (context.settings[NAME] ?? {}) as Settings;
          const root = settings.root ? path.resolve(context.cwd, settings.root) : findProjectRoot(filePath, context.cwd);
          const { text, lines } = context.sourceCode;
          for (const violation of fileViolations(root, rule, filePath, text)) {
            const data = { fix: violation.fixSuggestion };
            if (!violation.line || violation.line < 1) {
              context.report({ node, messageId: 'violation', data });
              continue;
            }
            // Underline from the reported column to the end of that line.
            const line = Math.min(violation.line, lines.length);
            const length = lines[line - 1].length;
            const column = Math.min(Math.max((violation.column ?? 1) - 1, 0), length);
            context.report({ loc: { start: { line, column }, end: { line, column: Math.max(length, column) } }, messageId: 'violation', data });
          }
        },
      };
    },
  };
}

const plugin = {
  meta: { name: NAME, version: readVersion() },
  rules: Object.fromEntries(scanRules.map((rule) => [ruleSlug(rule.id), toESLintRule(rule)])),
  configs: {} as { recommended: Linter.Config; all: Linter.Config },
} satisfies ESLint.Plugin;

const config = (name: string, include: (rule: Rule) => boolean): Linter.Config => ({
  name: `${NAME}/${name}`,
  files: FILES,
  plugins: { [NAME]: plugin },
  rules: Object.fromEntries(scanRules.filter(include).map((rule) => [`${NAME}/${ruleSlug(rule.id)}`, 'warn' as const])),
});

/** The checks that affect the scan score. */
plugin.configs.recommended = config('recommended', (rule) => rule.kind === 'check');
/** The checks and the suggestions. */
plugin.configs.all = config('all', () => true);

export default plugin;
