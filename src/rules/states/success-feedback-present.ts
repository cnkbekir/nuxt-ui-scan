import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { directiveExp, findElements, getEvent, hasEvent, isTag, templateFiles } from '../../core/template.js';
import { scriptSource } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'STATES_005';
// Redirecting auth flows (login(), signIn(), window.location = …) leave the page, so they count as feedback.
const FEEDBACK =
  /\buseToast\b|toast\.add|navigateTo\s*\(|router\.(push|replace)\s*\(|\$emit\s*\(|\bemits?\s*\(|success|\b(login|signIn|signUp|logout|signOut)\s*\(|window\.location|location\.(href|assign|replace)|reloadNuxtApp\s*\(/i;
/** `emailSent.value = true` switches the form to a done state. `hasUnsavedChanges` or `consent` do not. */
const DONE = /(?:\b(?:sent|submitted|saved|activated|completed|finished)|[a-z](?:Sent|Submitted|Saved|Activated|Completed|Finished))\.value\s*=\s*true/;
/** `@submit="emits('submit', $event)"`: a form wrapper; the parent saves and gives the feedback. */
const EMITS = /(^|\W)\$?emits?\s*\(/;

export const successFeedbackPresentRule: Rule = {
  id: ID,
  name: 'Success Feedback After Submit',
  category: 'states',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests confirming a successful form submit (toast, redirect, success alert).',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let forms = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      const script = scriptSource(file);
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UForm') && hasEvent(e, 'submit'))) {
        forms++;
        if (FEEDBACK.test(script) || DONE.test(script) || EMITS.test(directiveExp(getEvent(el, 'submit')) ?? '') || /<UAlert|<u-alert/.test(file.template ?? '')) continue;
        violations.push(elementViolation(file, el, "Tell the user it worked: toast.add({ title: 'Saved', color: 'success' }), redirect, or show a success <UAlert>."));
      }
    }

    if (forms === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
