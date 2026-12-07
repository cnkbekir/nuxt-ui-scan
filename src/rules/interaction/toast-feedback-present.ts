import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'INTERACTION_002';

const MUTATION = /<UForm\b|<form\b|@submit\b|method:\s*['"`](POST|PUT|PATCH|DELETE)\b|\.(post|put|patch|delete)\s*\(/i;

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
    // Read-only sites (landing pages, changelogs) have no action to confirm.
    if (!sources.some((f) => MUTATION.test(f.content))) return notApplicable(ID);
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
