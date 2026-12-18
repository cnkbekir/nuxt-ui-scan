import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findElements, getStaticProp, hasProp, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, result } from '../helpers.js';

const ID = 'A11Y_002';

export const imageAltPresentRule: Rule = {
  id: ID,
  name: 'Images Have Alt Text',
  category: 'accessibility',
  kind: 'check',
  weight: 10,
  description: 'img, NuxtImg, NuxtPicture and UAvatar (with src) must declare an alt attribute.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];

    for (const file of templateFiles(ctx.vueFiles)) {
      const images = findElements(file.templateAst, (el) => isTag(el, 'img', 'NuxtImg', 'NuxtPicture', 'UAvatar'));
      for (const { el, ancestors } of images) {
        if (hasSpreadProps(el) || hasProp(el, 'alt')) continue;
        // Hidden from assistive technology with its whole subtree (a decorative reflection, a backdrop).
        const chain = [...ancestors, el]; // outermost first
        let hiddenAt = -1;
        chain.forEach((a, i) => {
          if (getStaticProp(a, 'aria-hidden') === 'true') hiddenAt = i;
        });
        // …unless the image labels a link or button inside it, which keyboard focus still reaches.
        const inControl = chain.slice(hiddenAt + 1, -1).some((a) => isTag(a, 'a', 'button', 'UButton', 'ULink', 'NuxtLink', 'RouterLink'));
        if (hiddenAt >= 0 && !inControl) continue;
        const role = getStaticProp(el, 'role');
        if (role === 'presentation' || role === 'none') continue;
        // UAvatar without src renders initials / icon, which needs no alt.
        if (isTag(el, 'UAvatar') && !hasProp(el, 'src')) continue;

        violations.push(
          elementViolation(
            file,
            el,
            'Add alt="description" (or alt="" for purely decorative images).'
          )
        );
      }
    }

    return result(ID, violations, 'high');
  },
};
