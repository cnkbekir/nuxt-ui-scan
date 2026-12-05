import { createContextFromFiles } from '../src/core/context.js';
import type { AuditContext, FrameworkType } from '../src/types/context.js';
import type { Rule, RuleResult } from '../src/types/rule.js';

/** Wraps template markup in a minimal SFC. */
export function sfc(template: string, script = '', lang = 'ts'): string {
  const s = script ? `<script setup lang="${lang}">\n${script}\n</script>\n\n` : '';
  return `${s}<template>\n${template}\n</template>\n`;
}

export function ctx(files: Record<string, string>, framework?: FrameworkType): AuditContext {
  return createContextFromFiles(files, framework);
}

export async function run(rule: Rule, files: Record<string, string>, framework?: FrameworkType): Promise<RuleResult> {
  return rule.check(ctx(files, framework));
}

/** Runs a rule against a single component `app.vue`. */
export async function runTemplate(rule: Rule, template: string, script = ''): Promise<RuleResult> {
  return run(rule, { 'app.vue': sfc(template, script) });
}
