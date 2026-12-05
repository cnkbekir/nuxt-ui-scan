import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, hasProp, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_001';

export const uFormSchemaRule: Rule = {
  id: ID,
  name: 'UForm Has Validation',
  category: 'forms',
  kind: 'check',
  weight: 10,
  description: 'Every <UForm> should validate its state with a :schema (Zod, Valibot, Yup, …) or a :validate function.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let forms = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        forms++;
        if (hasSpreadProps(el) || hasProp(el, 'schema', 'validate')) continue;
        violations.push(
          elementViolation(file, el, 'Add :schema="schema" (Zod/Valibot/Yup/Joi or any Standard Schema) or a :validate function to <UForm>.')
        );
      }
    }

    if (forms === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
