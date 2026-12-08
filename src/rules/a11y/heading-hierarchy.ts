import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getDirective, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'A11Y_004';

/** Branch of a v-if chain an element sits in: the chain's v-if element and the branch index (0 = v-if). */
type Branch = { chain: ElementNode; index: number };

function elementChildren(node: { children?: unknown[] }): ElementNode[] {
  return ((node.children ?? []) as any[]).filter((c) => c.type === 1) as ElementNode[];
}

function branchOf(el: ElementNode, parent: { children?: unknown[] }): Branch | undefined {
  if (getDirective(el, 'if')) return { chain: el, index: 0 };
  if (!getDirective(el, 'else-if') && !getDirective(el, 'else')) return undefined;
  const siblings = elementChildren(parent);
  let index = 0;
  for (let i = siblings.indexOf(el) - 1; i >= 0; i--) {
    index++;
    if (getDirective(siblings[i], 'if')) return { chain: siblings[i], index };
    if (!getDirective(siblings[i], 'else-if')) break;
  }
  return undefined;
}

/** Two headings in different branches of the same v-if chain never render together. */
function exclusive(a: Branch[], b: Branch[]): boolean {
  return a.some((x) => b.some((y) => x.chain === y.chain && x.index !== y.index));
}

export const headingHierarchyRule: Rule = {
  id: ID,
  name: 'Heading Levels Are Not Skipped',
  category: 'accessibility',
  kind: 'check',
  weight: 5,
  description: 'Within a component, heading levels must not jump (e.g. <h1> followed directly by <h3>).',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let sawHeadings = false;

    for (const file of templateFiles(ctx.vueFiles)) {
      const root = file.templateAst;
      const headings = findElements(root, (el) => /^h[1-6]$/.test(el.tag));
      if (headings.length > 0) sawHeadings = true;
      const seen: Array<{ level: number; branches: Branch[] }> = [];
      for (const { el, ancestors } of headings) {
        const level = Number(el.tag[1]);
        const chain = [...ancestors, el];
        const branches = chain
          .map((node, i) => branchOf(node, i === 0 ? root : chain[i - 1]))
          .filter((b): b is Branch => Boolean(b));
        // Compare with the last heading that can be on screen at the same time.
        const prior = [...seen].reverse().find((h) => !exclusive(h.branches, branches));
        const previous = prior ? prior.level : null;
        seen.push({ level, branches });
        if (previous !== null && level > previous + 1) {
          violations.push(
            elementViolation(
              file,
              el,
              `<h${level}> follows <h${previous}>. Use <h${previous + 1}> (style it with classes if needed) so assistive tech can navigate the outline.`
            )
          );
        }
      }
    }

    if (!sawHeadings) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
