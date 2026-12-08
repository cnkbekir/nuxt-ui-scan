import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent } from '../../core/template.js';
import { findCalls } from '../../core/script.js';
import { isNonProductionFile, notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'FOUNDATION_001';

export const uAppExistsRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'UApp Wrapper',
  category: 'foundation',
  kind: 'check',
  minNuxtUi: 3,
  weight: 15,
  description: 'The app root must be wrapped in <UApp>; toasts, tooltips, modals and global config depend on it.',
  check: (ctx: AuditContext): RuleResult => {
    if (ctx.vueFiles.length === 0) return notApplicable(ID);
    if (findComponent(ctx.vueFiles, ['UApp'])) return pass(ID);
    // Rendered from a render function: h(UApp, …) / createVNode(UApp, …).
    const sources = [...ctx.vueFiles, ...ctx.tsFiles].filter((f) => !isNonProductionFile(f.relativePath));
    const rendered = findCalls(sources, (name) => name === 'h' || name === 'createVNode').some(
      ({ call }) => call.arguments[0]?.type === 'Identifier' && call.arguments[0].name === 'UApp'
    );
    if (rendered) return pass(ID);
    return result(ID, [
      projectViolation(
        rootComponentPath(ctx.vueFiles),
        'No <UApp> wrapper found in any component.',
        'Wrap the root template (app.vue / App.vue) in <UApp>…</UApp>. Without it useToast(), overlays and tooltips do not work.'
      ),
    ]);
  },
};
