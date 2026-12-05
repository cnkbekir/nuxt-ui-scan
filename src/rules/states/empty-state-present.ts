import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findElements, getDirective, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'STATES_003';
const CONDITIONAL = ['if', 'else-if', 'else', 'show'];

function iterableName(el: ElementNode): string | undefined {
  const exp = directiveExp(getDirective(el, 'for'));
  if (!exp) return undefined;
  const m = exp.match(/\s(?:in|of)\s+([\s\S]+)$/);
  const src = m?.[1].trim();
  if (!src || /^[\[{\d'"`]/.test(src)) return undefined; // literal arrays, ranges, objects
  return src;
}

function hasConditional(el: ElementNode): boolean {
  return CONDITIONAL.some((d) => getDirective(el, d));
}

export const emptyStatePresentRule: Rule = {
  id: ID,
  name: 'Lists Have Empty States',
  category: 'states',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests an empty state (v-if/v-else, <UEmpty>) for lists rendered from dynamic data.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let lists = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      const script = scriptSource(file);
      for (const { el, ancestors } of findElements(file.templateAst, (e) => Boolean(getDirective(e, 'for')))) {
        const source = iterableName(el);
        if (!source) continue;
        const root = source.split(/[.?[(\s]/)[0];
        if (new RegExp(`(const|let)\\s+${root}\\s*(:[^=]+)?=\\s*\\[`).test(script)) continue; // static array
        lists++;
        const guarded =
          hasConditional(el) ||
          ancestors.some(hasConditional) ||
          (ancestors.at(-1)?.children ?? []).some((c: any) => c.type === 1 && c !== el && hasConditional(c));
        if (guarded) continue;
        violations.push(elementViolation(file, el, 'Render something useful when the list is empty, e.g. <UEmpty> or a v-if/v-else message.'));
      }
    }

    if (lists === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
