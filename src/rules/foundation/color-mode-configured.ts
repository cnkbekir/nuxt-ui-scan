import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent } from '../../core/template.js';
import { notApplicable, pass, projectViolation, result, rootComponentPath } from '../helpers.js';

const ID = 'FOUNDATION_007';

export const colorModeConfiguredRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Color Mode Toggle',
  category: 'foundation',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests letting users switch light/dark mode with UColorModeButton / UColorModeSelect / useColorMode().',
  check: (ctx: AuditContext): RuleResult => {
    const configs = ctx.tsFiles.filter((f) => /^(nuxt|vite)\.config\./.test(f.relativePath));
    if (configs.some((f) => /colorMode\s*:\s*false/.test(f.content))) return notApplicable(ID);

    if (findComponent(ctx.vueFiles, ['UColorModeButton', 'UColorModeSelect', 'UColorModeSwitch', 'UColorModeAvatar', 'UColorModeImage'])) {
      return pass(ID);
    }
    const usesComposable = [...ctx.vueFiles, ...ctx.tsFiles].some((f) => f.scripts.some((b) => /\buse(ColorMode|Dark)\s*\(/.test(b.content)));
    if (usesComposable) return pass(ID);

    return result(
      ID,
      [
        projectViolation(
          rootComponentPath(ctx.vueFiles),
          'No color mode switch found.',
          'Add <UColorModeButton /> to your header (Nuxt UI handles the rest).'
        ),
      ],
      'medium'
    );
  },
};
