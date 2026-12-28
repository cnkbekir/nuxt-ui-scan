import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findElements, getDirective, getStaticProp, templateFiles } from '../../core/template.js';
import { isNonProductionFile, notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'INTERACTION_002';

// `.delete(` only with a URL: cache.delete(key) on a Map or Set is not a request.
const MUTATION = /<UForm\b|<form\b|@submit\b|method:\s*['"`](POST|PUT|PATCH|DELETE)\b|\.(post|put|patch)\s*\(|\.delete\s*\(\s*['"`]/i;
/** useToast(), a wrapper around it (useAppToast()), or another toast library. */
const TOAST = /\buse\w*Toast(er|s)?\s*\(|from\s*['"](vue-sonner|vue-toastification|vue3-toastify|notivue|@kyvg\/vue3-notification)['"]/;
/** Server code cannot show a toast, and generated type declarations are not app code. */
const NOT_CLIENT = /(^|\/)server\/|\.d\.ts$/;

/**
 * A live region that announces a message from the script: `<p role="status">{{ message }}</p>`. A spinner's
 * `role="status"` around "Loading…" says nothing about the action's outcome.
 */
function announcesOutcome(el: ElementNode): boolean {
  const live = getStaticProp(el, 'aria-live');
  if (getStaticProp(el, 'role') !== 'status' && live !== 'polite' && live !== 'assertive') return false;
  if (/\b(is)?(loading|pending|busy)\b/i.test(['if', 'else-if', 'show'].map((d) => directiveExp(getDirective(el, d)) ?? '').join(' '))) return false;
  const says = (node: ElementNode): boolean =>
    node.children.some((c: any) => (c.type === 5 ? !/loading|pending/i.test(c.content?.content ?? '') : c.type === 1 && says(c)));
  return says(el);
}

export const toastFeedbackPresentRule: Rule = {
  id: ID,
  name: 'Toast Feedback',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests useToast() to confirm user actions (save, delete, copy…).',
  check: (ctx: AuditContext): RuleResult => {
    const sources = [...ctx.vueFiles, ...ctx.tsFiles].filter((f) => !NOT_CLIENT.test(f.relativePath) && !isNonProductionFile(f.relativePath));
    if (sources.length === 0) return notApplicable(ID);
    if (sources.some((f) => f.scripts.some((b) => TOAST.test(b.content)))) return pass(ID);
    // Read-only sites (landing pages, changelogs) have no action to confirm.
    if (!sources.some((f) => MUTATION.test(f.content))) return notApplicable(ID);
    if (templateFiles(ctx.vueFiles).some((f) => findElements(f.templateAst, announcesOutcome).length > 0)) return pass(ID, 'medium');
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
