import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { directiveExp, findComponent, findElements, getEvent, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'INTERACTION_005';
const DESTRUCTIVE = /\b(delete|remove|destroy|purge)\w*\s*\(/i;
// Clearing local UI state (a picked file, a toast, a filter chip) needs no confirmation.
const LOCAL_UI = /\bremove(Files?|Toasts?|Tags?|Chips?|Filters?|Attachments?|Uploads?)\b/;
const CONFIRM = /\bconfirm\s*\(|useOverlay\s*\(|\.open\s*\(/;

export const modalConfirmationRule: Rule = {
  id: ID,
  name: 'Destructive Actions Are Confirmed',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests a confirmation (UModal, useOverlay, confirm dialog) before buttons that delete/remove data.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let destructiveButtons = 0;
    const projectHasModal = Boolean(findComponent(ctx.vueFiles, ['UModal']));

    for (const file of templateFiles(ctx.vueFiles)) {
      const scriptText = file.scripts.map((b) => b.content).join('\n');
      const fileConfirms = CONFIRM.test(scriptText) || (projectHasModal && /UModal/.test(file.template ?? ''));
      for (const { el, ancestors } of findElements(file.templateAst, (e) => isTag(e, 'UButton', 'button', 'UDropdownMenu'))) {
        const handler = directiveExp(getEvent(el, 'click'));
        if (!handler || !DESTRUCTIVE.test(`${handler}(`) || LOCAL_UI.test(handler)) continue;
        if (ancestors.some((a) => isTag(a, 'UFileUpload'))) continue;
        destructiveButtons++;
        if (fileConfirms) continue;
        violations.push(elementViolation(file, el, 'Ask for confirmation first (e.g. a <UModal> or useOverlay()), and offer undo when possible.'));
      }
    }

    if (destructiveButtons === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
