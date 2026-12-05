import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_004';

export const headingHierarchyRule: Rule = {
  id: ID,
  name: 'Heading Levels Are Not Skipped',
  category: 'accessibility',
  kind: 'check',
  weight: 5,
  description: 'Within a component, heading levels must not jump (e.g. <h1> followed directly by <h3>).',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let sawHeadings = false;

    for (const file of templateFiles(ctx.vueFiles)) {
      const headings = findElements(file.templateAst, (el) => /^h[1-6]$/.test(el.tag));
      if (headings.length > 0) sawHeadings = true;
      let previous: number | null = null;
      for (const { el } of headings) {
        const level = Number(el.tag[1]);
        if (previous !== null && level > previous + 1) {
          violations.push(
            elementViolation(
              file,
              el,
              `<h${level}> follows <h${previous}>. Use <h${previous + 1}> (style it with classes if needed) so assistive tech can navigate the outline.`
            )
          );
        }
        previous = level;
      }
    }

    if (!sawHeadings) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
