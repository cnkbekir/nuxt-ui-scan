import type { Node } from '@babel/types';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findElements, getEvent, getProp, hasEvent, isTag, templateFiles } from '../../core/template.js';
import { functionsOf, getScriptAst, memberName, plainCallName, scriptSource, walkAst } from '../../core/script.js';
import { elementViolation, isNonProductionFile, notApplicable, result } from '../helpers.js';

const ID = 'STATES_005';
// Redirecting auth flows (login(), signIn(), window.location = …) leave the page, so they count as feedback.
const FEEDBACK =
  /\buseToast\b|toast\.add|navigateTo\s*\(|router\.(push|replace)\s*\(|\$emit\s*\(|\bemits?\s*\(|success|\b(login|signIn|signUp|logout|signOut)\s*\(|window\.location|location\.(href|assign|replace)|reloadNuxtApp\s*\(/i;
/** `emailSent.value = true` switches the form to a done state. `hasUnsavedChanges` or `consent` do not. */
const DONE = /(?:\b(?:sent|submitted|saved|activated|completed|finished)|[a-z](?:Sent|Submitted|Saved|Activated|Completed|Finished))\.value\s*=\s*true/;
/** `@submit="emits('submit', $event)"`: a form wrapper; the parent saves and gives the feedback. */
const EMITS = /(^|\W)\$?emits?\s*\(/;

const INERTIA = /^(@inertiajs\/(vue3|inertia-vue3)|laravel-precognition-vue-inertia)$/;

/** Inertia submits are visits: the server answers with a redirect or a page that carries the result. */
const submitsWithInertia = (file: ParsedFile): boolean =>
  file.scripts.some((block) =>
    getScriptAst(block)?.program.body.some(
      (s) =>
        s.type === 'ImportDeclaration' &&
        INERTIA.test(s.source.value) &&
        s.specifiers.some((x) => x.type === 'ImportSpecifier' && x.imported.type === 'Identifier' && /^(useForm|router)$/.test(x.imported.name))
    )
  );

/**
 * The submit handler puts the answer on the page: `result.value = await check(code)` (or a value built from an awaited
 * one) into state the template shows. The form's own state and a list of errors are not an answer.
 */
function showsAnswer(file: ParsedFile, form: ElementNode): boolean {
  const name = plainCallName(directiveExp(getEvent(form, 'submit')) ?? '');
  const fn = name ? functionsOf(file).get(name) : undefined;
  if (!fn) return false;
  const formState = getProp(form, 'state')?.value ?? '';
  // The page around the form, plus what the form itself prints.
  const shown = (file.template ?? '').replace(/\s:?state="[^"]*"/g, '');
  const answers = new Set<string>();
  let found = false;
  const holdsAnswer = (n: Node): boolean => {
    let holds = false;
    walkAst(n, (c, ancestors) => {
      if (c.type === 'AwaitExpression') holds = true;
      const parent = ancestors.at(-1);
      const isKey = parent?.type === 'MemberExpression' && !parent.computed && parent.property === c;
      if (c.type === 'Identifier' && !isKey && answers.has(c.name)) holds = true;
    });
    return holds;
  };
  walkAst((fn as any).body, (n, ancestors) => {
    if (ancestors.some((a) => a.type === 'CatchClause')) return;
    if (n.type === 'VariableDeclarator' && n.init && holdsAnswer(n.init)) {
      if (n.id.type === 'Identifier') answers.add(n.id.name);
      if (n.id.type === 'ObjectPattern') for (const p of n.id.properties) if (p.type === 'ObjectProperty' && p.value.type === 'Identifier') answers.add(p.value.name);
    }
    if (n.type !== 'AssignmentExpression' || n.operator !== '=') return;
    const state = memberName(n.left as Node)?.split('.')[0];
    if (!state || state === formState || /error|loading|pending/i.test(state) || !holdsAnswer(n.right)) return;
    if (new RegExp(`(?<![\\w$.'-])${state.replace(/\$/g, '\\$')}(?![\\w$'-])`).test(shown)) found = true;
  });
  return found;
}

const TOAST = /\buseToast\s*\(|\btoast\s*\.\s*(?:add|success)\s*\(/;

/**
 * Composables of the project that show a success toast themselves (`const { submit } = useSettingsForm()`), by name.
 * One that only reports failures (`useApiError()`) leaves the form without feedback.
 */
function toastComposables(files: ParsedFile[]): Set<string> {
  const names = new Set<string>();
  for (const file of files) {
    const source = scriptSource(file);
    if (!TOAST.test(source) || !/success/i.test(source)) continue;
    for (const m of source.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|const)\s+(use[A-Z][\w$]*)/g)) names.add(m[1]);
  }
  return names;
}

export const successFeedbackPresentRule: Rule = {
  id: ID,
  name: 'Success Feedback After Submit',
  category: 'states',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests confirming a successful form submit (toast, redirect, success alert).',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let forms = 0;
    const composables = toastComposables(ctx.tsFiles.filter((f) => !isNonProductionFile(f.relativePath)));
    const usesToastComposable = (script: string) => [...script.matchAll(/\b(use[A-Z][\w$]*)\s*(?:<[^()]*>)?\(/g)].some((m) => composables.has(m[1]));

    for (const file of templateFiles(ctx.vueFiles)) {
      const script = scriptSource(file);
      for (const { el } of findElements(file.templateAst, (e) => isTag(e, 'UForm') && hasEvent(e, 'submit'))) {
        forms++;
        if (submitsWithInertia(file) || showsAnswer(file, el)) continue;
        if (FEEDBACK.test(script) || usesToastComposable(script) || DONE.test(script) || EMITS.test(directiveExp(getEvent(el, 'submit')) ?? '') || /<UAlert|<u-alert/.test(file.template ?? '')) continue;
        violations.push(elementViolation(file, el, "Tell the user it worked: toast.add({ title: 'Saved', color: 'success' }), redirect, or show a success <UAlert>."));
      }
    }

    if (forms === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
