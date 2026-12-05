import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, getProp, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'PRODUCTION_005';

function isOnlyCssCustomProperties(style: string): boolean {
  const declarations = style
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  return declarations.length > 0 && declarations.every((d) => d.startsWith('--'));
}

export const noInlineStylesRule: Rule = {
  id: ID,
  name: 'No Static Inline Styles',
  category: 'production',
  kind: 'check',
  weight: 5,
  description: 'Static style="…" attributes bypass the design system and dark mode; use utility classes or the ui prop. Dynamic :style is allowed.',
  check: (ctx: AuditContext): RuleResult => {
    const files = templateFiles(ctx.vueFiles);
    if (files.length === 0) return notApplicable(ID);
    const violations: RuleViolation[] = [];

    for (const file of files) {
      for (const { el } of findElements(file.templateAst, (e) => getProp(e, 'style')?.kind === 'static')) {
        const style = getProp(el, 'style')!.value ?? '';
        if (isOnlyCssCustomProperties(style)) continue;
        violations.push(elementViolation(file, el, 'Replace the inline style with Tailwind classes (or the component ui prop).', `style="${style}"`));
      }
    }

    return result(ID, violations, 'high');
  },
};
