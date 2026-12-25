import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import {
  directiveExp,
  findElements,
  getDirective,
  getProp,
  getStaticProp,
  hasSpreadProps,
  isTag,
  templateFiles,
} from '../../core/template.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'FORMS_003';

const HINTS: Array<{ type: string; pattern: RegExp }> = [
  { type: 'password', pattern: /pass(word|wd)?\b|password|parola|şifre|sifre/i },
  { type: 'email', pattern: /e-?mail|e-?posta/i },
  { type: 'tel', pattern: /phone|\btel\b|telefon|gsm|mobile(number)?\b/i },
  { type: 'url', pattern: /\burl\b|website|web_site|homepage/i },
];

const SEARCH = /search|filter|filtrele|\bara\b|arama/i;

/** `email-helper`, `my-form-url`: an example identifier, not an address. `e-mail` and `e-posta` are the word itself. */
const isSlugExample = (placeholder: string) => /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(placeholder) && !/^e-(?:mail|posta)\b/.test(placeholder);

function hintText(el: ElementNode, ancestors: ElementNode[]): string {
  const parts = [
    directiveExp(getDirective(el, 'model')),
    getStaticProp(el, 'name'),
    getStaticProp(el, 'id'),
    getStaticProp(el, 'autocomplete'),
    isSlugExample(getStaticProp(el, 'placeholder') ?? '') ? undefined : getStaticProp(el, 'placeholder'),
  ];
  const field = [...ancestors].reverse().find((a) => isTag(a, 'UFormField', 'UFormGroup'));
  if (field) parts.push(getStaticProp(field, 'name'), getStaticProp(field, 'label'));
  return parts.filter(Boolean).join(' ');
}

export function detectInputTypeHint(el: ElementNode, ancestors: ElementNode[]): string | undefined {
  if (hasSpreadProps(el)) return undefined;
  const typeProp = getProp(el, 'type');
  if (typeProp?.kind === 'bound') return undefined; // e.g. show/hide password toggle
  const current = typeProp?.value ?? 'text';
  if (current !== 'text') return undefined;

  if (getStaticProp(el, 'tabindex') === '-1') return undefined; // honeypot / hidden helper inputs
  const text = hintText(el, ancestors);
  if (SEARCH.test(text) || /search/.test(getStaticProp(el, 'icon') ?? '')) return undefined; // filter boxes are free text
  const hint = HINTS.find((h) => h.pattern.test(text))?.type;
  // inputmode="email" etc. already gives the keyboard; type="text" may be kept on purpose (custom validation).
  if (hint && hint !== 'password' && getStaticProp(el, 'inputmode') === hint) return undefined;
  if (hint === 'url') {
    const placeholder = getStaticProp(el, 'placeholder') ?? '';
    // A slug / path segment (`my-form-url`) is part of a URL, not a URL: type="url" would reject it.
    const ids = [directiveExp(getDirective(el, 'model')), getStaticProp(el, 'name'), getStaticProp(el, 'id')].join(' ');
    if (/slug|path(?![a-z])|handle(?![a-z])/i.test(ids)) return undefined;
    if (/^[a-z][a-z0-9+.-]*:/i.test(placeholder) && !/^https?:\/\//i.test(placeholder)) {
      return undefined;
    }
  }
  return hint;
}

export const inputTypesPresentRule: Rule = {
  id: ID,
  name: 'Inputs Use Semantic Types',
  category: 'forms',
  kind: 'check',
  weight: 5,
  description:
    'Email, password, phone and URL inputs should declare the matching type so browsers show the right keyboard, autofill and masking.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let inputs = 0;

    for (const file of templateFiles(ctx.vueFiles)) {
      for (const { el, ancestors } of findElements(file.templateAst, (e) => isTag(e, 'UInput', 'input'))) {
        inputs++;
        const hintType = detectInputTypeHint(el, ancestors);
        if (!hintType) continue;
        // A field that is always disabled / read-only (the account email on a profile page) only displays a value:
        // no keyboard or autofill. A password still needs masking.
        if (hintType !== 'password' && (getStaticProp(el, 'disabled') !== undefined || getStaticProp(el, 'readonly') !== undefined)) continue;

        violations.push(
          elementViolation(
            file,
            el,
            `This looks like ${hintType === 'email' ? 'an' : 'a'} ${hintType} field. Add type="${hintType}"${hintType === 'password' ? ' so the value is masked' : ' for the right mobile keyboard and autofill'}.`
          )
        );
      }
    }

    if (inputs === 0) return notApplicable(ID);
    return result(ID, violations, 'medium');
  },
};
