import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { findElements, getDirective, normalizeTag, templateFiles } from '../../core/template.js';
import type { ParsedFile } from '../../types/context.js';
import { componentNames, elementViolation, notApplicable, result } from '../helpers.js';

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

const HEADING = /^h[1-6]$/;

/** The level of the first heading each project component renders (`<PageSectionBand>` → 2). */
function componentHeadingLevels(files: ParsedFile[]): Map<string, number> {
  const levels = new Map<string, number>();
  for (const file of files) {
    if (!file.templateAst) continue;
    const first = findElements(file.templateAst, (el) => HEADING.test(el.tag))[0];
    if (!first) continue;
    for (const name of componentNames(file)) if (!levels.has(name)) levels.set(name, Number(first.el.tag[1]));
  }
  return levels;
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

    const files = templateFiles(ctx.vueFiles);
    const componentLevels = componentHeadingLevels(files);
    const componentLevel = (el: ElementNode) => componentLevels.get(normalizeTag(el.tag).replace(/^Lazy(?=[A-Z])/, ''));

    for (const file of files) {
      const root = file.templateAst;
      // A project component that renders its own heading (<PageSectionBand :heading>) sits in the outline too. It
      // only fills the gap between headings of this file and is never reported itself.
      const headings = findElements(root, (el) => HEADING.test(el.tag) || componentLevel(el) !== undefined);
      if (headings.some(({ el }) => HEADING.test(el.tag))) sawHeadings = true;
      const seen: Array<{ level: number; branches: Branch[] }> = [];
      for (const { el, ancestors } of headings) {
        const fromComponent = !HEADING.test(el.tag);
        if (fromComponent && seen.length === 0) continue;
        const level = fromComponent ? componentLevel(el)! : Number(el.tag[1]);
        const chain = [...ancestors, el];
        const branches = chain
          .map((node, i) => branchOf(node, i === 0 ? root : chain[i - 1]))
          .filter((b): b is Branch => Boolean(b));
        // Compare with the last heading that can be on screen at the same time.
        const prior = [...seen].reverse().find((h) => !exclusive(h.branches, branches));
        const previous = prior ? prior.level : null;
        // A component heading that would itself skip a level does not fit here; leave it out of the outline.
        if (fromComponent && previous !== null && level > previous + 1) continue;
        seen.push({ level, branches });
        if (!fromComponent && previous !== null && level > previous + 1) {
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
