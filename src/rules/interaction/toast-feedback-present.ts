import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'INTERACTION_002';

export const toastFeedbackPresentRule: Rule = {
  id: ID,
  name: 'Toast Feedback',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests useToast() to confirm user actions (save, delete, copy…).',
  check: (ctx: AuditContext): RuleResult => {
    const sources = [...ctx.vueFiles, ...ctx.tsFiles];
    if (sources.length === 0) return notApplicable(ID);
    if (sources.some((f) => f.scripts.some((b) => /\buseToast\s*\(/.test(b.content)))) return pass(ID);
    return result(
      ID,
      [
        projectViolation(
          rootComponentPath(ctx.vueFiles),
          'useToast() is not used anywhere.',
          "Confirm actions with const toast = useToast(); toast.add({ title: 'Saved', color: 'success' })."
        ),
      ],
      'medium'
    );
  },
};
