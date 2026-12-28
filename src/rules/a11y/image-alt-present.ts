import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getProp, getStaticProp, hasProp, hasSpreadProps, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, result } from '../helpers.js';

const ID = 'A11Y_002';

const DISPLAYS = /(?:^|[\s'"`:])(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|table)(?=$|[\s'"`:])/;

/**
 * An image that is never displayed: `class="hidden"` or `:class="cn('hidden size-8', …)"` with nothing that shows it
 * again (`md:block`, `{ block: loaded }`). It only feeds a script (a canvas effect), and assistive technology skips it.
 * `:class="{ hidden: !open }"` is shown at times.
 */
function neverDisplayed(el: ElementNode): boolean {
  const fixed = getStaticProp(el, 'class') ?? '';
  const classes = el.props.find((p: any) => p.type === 7 && p.name === 'bind' && p.arg?.content === 'class') as any;
  const bound: string = classes?.exp?.content ?? '';
  if (DISPLAYS.test(fixed) || DISPLAYS.test(bound) || getProp(el, 'style')) return false;
  if (el.props.some((p: any) => p.type === 7 && p.name === 'show')) return false;
  return /(?:^|\s)hidden(?=$|\s)/.test(fixed) || /^\s*(?:\w+\(|\[)\s*(['"`])(?:[^'"`]*\s)?hidden(?=[\s'"`])/.test(bound);
}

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
        if (neverDisplayed(el)) continue;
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
