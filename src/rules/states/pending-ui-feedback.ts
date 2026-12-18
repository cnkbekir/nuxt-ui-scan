import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findElements, getEvent, getProp, getStaticProp, isTag, templateFiles } from '../../core/template.js';
import { asyncFunctionNames } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'STATES_004';

function callsAsync(handler: string | undefined, asyncNames: Set<string>): boolean {
  if (!handler) return false;
  if (/^\s*async\b/.test(handler) || /\bawait\b/.test(handler)) return true;
  const ids = handler.match(/[A-Za-z_$][\w$]*/g) ?? [];
  return ids.some((id) => asyncNames.has(id));
}

const PENDING_FLAG = /(loading|pending|busy|submitting|saving|processing|uploading|sending|deleting|removing|fetching|refreshing|generating|exporting|importing)/i;

function showsPending(el: ElementNode, inspectContent = false): boolean {
  if (getProp(el, 'loading') || getProp(el, 'loading-auto') || getProp(el, 'disabled')?.kind === 'bound') return true;
  // :aria-busy announces the pending state (and usually pairs with a spinner icon or :aria-disabled).
  if (getProp(el, 'aria-busy')?.kind === 'bound') return true;
  // A bound prop driven by a pending flag (e.g. :icon="busy ? 'i-lucide-loader' : 'i-lucide-heart'").
  if (el.props.some((p: any) => p.type === 7 && p.name === 'bind' && PENDING_FLAG.test(p.exp?.content ?? ''))) return true;
  if (!inspectContent) return false;
  // The button's own content switches on a pending flag (<UIcon v-else-if="state === 'pending'" class="animate-spin" />).
  return (
    findElements(el, (c) => c !== el && c.props.some((p: any) => p.type === 7 && ['if', 'else-if', 'show'].includes(p.name) && PENDING_FLAG.test(p.exp?.content ?? ''))).length > 0
  );
}

export const pendingUiFeedbackRule: Rule = {
  id: ID,
  name: 'Async Buttons Show Pending State',
  category: 'states',
  kind: 'check',
  weight: 8,
  description:
    'Buttons that trigger async work (click handlers or a UForm async @submit) should use loading-auto or :loading to prevent double submits.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let candidates = 0;
    const fix = 'Add loading-auto (Nuxt UI tracks the promise for you) or bind :loading to a pending flag.';

    for (const file of templateFiles(ctx.vueFiles)) {
      const asyncNames = asyncFunctionNames(file, { awaitingOnly: true });

      for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UButton'))) {
        if (!callsAsync(directiveExp(getEvent(el, 'click')), asyncNames)) continue;
        candidates++;
        if (!showsPending(el, true)) violations.push(elementViolation(file, el, fix));
      }

      for (const { el: form } of findElements(file.templateAst, (e) => isTag(e, 'UForm'))) {
        if (!callsAsync(directiveExp(getEvent(form, 'submit')), asyncNames)) continue;
        if (showsPending(form)) continue; // e.g. :disabled on the form
        for (const { el } of findElements(form, (e) => isTag(e, 'UButton') && getStaticProp(e, 'type') === 'submit')) {
          candidates++;
          if (!showsPending(el, true)) violations.push(elementViolation(file, el, fix));
        }
      }
    }

    if (candidates === 0) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
