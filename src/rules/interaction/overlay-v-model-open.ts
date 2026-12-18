import type { DirectiveNode } from '@vue/compiler-dom';
import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'INTERACTION_006';

export const OVERLAY_V_MODEL_TAGS = [
  'UModal',
  'UDrawer',
  'USlideover',
  'UPopover',
  'UDropdownMenu',
  'UContextMenu',
  'UTooltip',
  'UCollapsible',
  'UDashboardSidebar',
  'UDashboardSearch',
  'USidebar',
];

export function findBareVModel(props: Array<{ type: number; name?: string; arg?: unknown }>): DirectiveNode | undefined {
  for (const p of props) {
    if (p.type === 7 && p.name === 'model' && !p.arg) return p as unknown as DirectiveNode;
  }
  return undefined;
}

export const overlayVModelOpenRule: Rule = {
  id: ID,
  name: 'Overlays Bind v-model:open',
  category: 'interaction',
  kind: 'check',
  minNuxtUi: 3,
  weight: 10,
  description: 'Nuxt UI v3/v4 overlay components bind visibility via v-model:open rather than bare v-model.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let overlays = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, ...OVERLAY_V_MODEL_TAGS))) {
        overlays++;
        const bare = findBareVModel(el.props);
        if (!bare) continue;
        const exp = (bare.exp as any)?.content ?? 'open';
        violations.push(
          elementViolation(
            file,
            el,
            `Replace v-model="${exp}" with v-model:open="${exp}". In Nuxt UI v3/v4, overlays bind visibility through the open prop.`
          )
        );
      }
    }

    if (overlays === 0) return notApplicable(ID);
    return result(ID, violations, 'high');
  },
};
