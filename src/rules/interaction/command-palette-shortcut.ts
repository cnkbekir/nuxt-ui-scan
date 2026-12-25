import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent, findElements, isTag, templateFiles } from '../../core/template.js';
import { elementViolation, notApplicable, pass, result } from '../helpers.js';

const ID = 'INTERACTION_001';
/** The first command palette that is not the picker inside a popover: that one opens from its own button. */
function firstPalette(ctx: AuditContext) {
  for (const file of templateFiles(ctx.vueFiles)) {
    const [found] = findElements(file.templateAst, (e, ancestors) => isTag(e, 'UCommandPalette') && !ancestors.some((a) => isTag(a, 'UPopover')));
    if (found) return { file, el: found.el };
  }
  return undefined;
}

const SHORTCUT = /\b(meta|ctrl|control)_k\b|['"](meta|ctrl|control)_k['"]/;

export const commandPaletteShortcutRule: Rule = {
  id: ID,
  name: 'Command Palette Has Keyboard Shortcut',
  category: 'interaction',
  kind: 'check',
  weight: 10,
  description: 'If a <UCommandPalette> exists, it should open with ⌘K / Ctrl+K via defineShortcuts (UDashboardSearch does this for you).',
  check: (ctx: AuditContext): RuleResult => {
    const palette = firstPalette(ctx);
    const dashboardSearch = findComponent(ctx.vueFiles, ['UDashboardSearch', 'UContentSearch']);
    if (!palette) return dashboardSearch ? pass(ID) : notApplicable(ID);

    const hasShortcut = [...ctx.vueFiles, ...ctx.tsFiles].some((f) =>
      f.scripts.some((b) => b.content.includes('defineShortcuts') && SHORTCUT.test(b.content))
    );
    if (hasShortcut || dashboardSearch) return pass(ID);

    return result(ID, [
      elementViolation(
        palette.file,
        palette.el,
        "Register a shortcut: defineShortcuts({ meta_k: () => { open.value = !open.value } }). 'meta' maps to Ctrl on Windows/Linux."
      ),
    ]);
  },
};
