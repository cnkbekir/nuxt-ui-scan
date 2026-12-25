import type { Node } from '@babel/types';
import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { ElementNode } from '../../core/template.js';
import { directiveExp, findComponent, findElements, getDirective, getEvent, isTag, templateFiles } from '../../core/template.js';
import { getScriptAst, memberName, memoize, walkAst } from '../../core/script.js';
import { elementViolation, notApplicable, result } from '../helpers.js';

const ID = 'INTERACTION_005';
const DESTRUCTIVE = /\b(delete|remove|destroy|purge)\w*\s*\(/i;
// Clearing local UI state (a picked file, a toast, a filter chip) needs no confirmation.
const LOCAL_UI = /\bremove(Files?|Toasts?|Tags?|Chips?|Filters?|Attachments?|Uploads?)\b/;
const CONFIRM = /\bconfirm\s*\(|useOverlay\s*\(|\.open\s*\(/;
/** State that outlives the page: removing an entry from it is a real deletion. */
const PERSISTED = /\buse(?:Local|Session)?Storage(?:Async)?\b|\buseIDBKeyval\b|\buseCookie\b|\b(?:local|session)Storage\b|\bpersist\b/;
const READS = new Set(['filter', 'find', 'findIndex', 'indexOf', 'includes', 'some', 'every', 'map', 'slice', 'concat', 'nextTick']);
const REMOVES = new Set(['splice', 'pop', 'shift']);

const functionsOf = memoize((file: ParsedFile): Map<string, Node> => {
  const fns = new Map<string, Node>();
  for (const block of file.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (node) => {
      if (node.type === 'FunctionDeclaration' && node.id) fns.set(node.id.name, node);
      if (
        node.type === 'VariableDeclarator' &&
        node.id.type === 'Identifier' &&
        (node.init?.type === 'ArrowFunctionExpression' || node.init?.type === 'FunctionExpression')
      ) {
        fns.set(node.id.name, node.init);
      }
    });
  }
  return fns;
});

/** `editor.chain().focus().unsetLink().run()`: a Tiptap command, which the editor's own history can undo. */
function isEditorCommand(node: Node): boolean {
  let cur: Node = node;
  while (cur.type === 'CallExpression' || cur.type === 'OptionalCallExpression') {
    const callee = cur.callee as Node;
    if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return false;
    if (callee.property.type === 'Identifier' && callee.property.name === 'chain') return true;
    cur = callee.object as Node;
  }
  return false;
}

/**
 * Whether a handler only takes an entry out of a list held in memory (a form row, an option, a cart line): nothing is
 * deleted until the user saves. Any call it cannot account for (a request, a store action, a router visit) counts as real.
 */
function removesLocallyOnly(file: ParsedFile, name: string, seen: string[] = []): boolean {
  const fn = functionsOf(file).get(name) as any;
  if (!fn || fn.async || seen.includes(name)) return false;
  let local = true;
  let removes = false;
  walkAst(fn.body, (node) => {
    if (!local) return;
    if (node.type === 'AwaitExpression' || node.type === 'ImportExpression' || node.type === 'NewExpression') local = false;
    // window.location.href = '/account/delete' leaves the page.
    if (node.type === 'AssignmentExpression' && /\blocation\b/.test(memberName(node.left as Node) ?? '')) local = false;
    if (node.type === 'AssignmentExpression' || (node.type === 'UnaryExpression' && node.operator === 'delete')) removes = true;
    if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return;
    if (isEditorCommand(node)) {
      removes = true;
      return;
    }
    const callee = node.callee as Node;
    if (callee.type === 'Identifier') {
      const arg = node.arguments[0];
      if (/^\$?emits?$/.test(callee.name) && arg?.type === 'StringLiteral' && /^(update|change)\b/.test(arg.value)) removes = true;
      else if (callee.name === 'nextTick') return;
      else if (removesLocallyOnly(file, callee.name, [...seen, name])) removes = true;
      else local = false;
      return;
    }
    const method = (callee as any).property?.name as string | undefined;
    if (method && REMOVES.has(method)) removes = true;
    else if (!method || !READS.has(method)) local = false;
  });
  return local && removes;
}

/** Only a handler that is one plain call: `removeRow(i), deleteOnServer(id)` may do more. */
function isLocalRemoval(file: ParsedFile, scriptText: string, handler: string): boolean {
  const name = handler.match(/^\s*(?:\([^)]*\)\s*=>\s*)?([\w$]+)\s*(?:\([^;()]*\)\s*)?;?\s*$/)?.[1];
  return Boolean(name) && !PERSISTED.test(scriptText) && removesLocallyOnly(file, name!);
}

/** `drafts.delete(id)` on a Map or Set created in this file: an entry of a form that is still being filled in. */
function deletesFromLocalMap(scriptText: string, handler: string): boolean {
  const name = handler.match(/^\s*(?:\([^)]*\)\s*=>\s*)?([\w$]+)(?:\.value)?\.delete\([^()]*\)\s*;?\s*$/)?.[1];
  if (!name || PERSISTED.test(scriptText)) return false;
  return new RegExp(String.raw`\b(?:const|let)\s+${name.replace(/\$/g, '\\$')}\s*=\s*(?:(?:ref|shallowRef|reactive|shallowReactive)(?:<[^=]*>)?\(\s*)?new\s+(?:Map|Set)\b`).test(scriptText);
}

/**
 * The button only shows up in the second step of an inline confirmation: `v-if="confirming === 'delete'"`.
 * `!confirming` is the first step, and `emailConfirmed` is something else.
 */
const inConfirmStep = (el: ElementNode) =>
  ['if', 'else-if', 'show'].some((d) =>
    /confirm(?!ed|ation)/i.test((directiveExp(getDirective(el, d)) ?? '').replace(/!\s*[\w$.]+|(?<![\w$.])[\w$.]+\s*!==?/g, ''))
  );

export const modalConfirmationRule: Rule = {
  id: ID,
  name: 'Destructive Actions Are Confirmed',
  category: 'interaction',
  kind: 'suggestion',
  weight: 0,
  description: 'Suggests a confirmation (UModal, useOverlay, confirm dialog) before buttons that delete/remove data.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    let destructiveButtons = 0;
    const projectHasModal = Boolean(findComponent(ctx.vueFiles, ['UModal']));

    for (const file of templateFiles(ctx.vueFiles)) {
      const scriptText = file.scripts.map((b) => b.content).join('\n');
      const fileConfirms = CONFIRM.test(scriptText) || (projectHasModal && /UModal/.test(file.template ?? ''));
      for (const { el, ancestors } of findElements(file.templateAst, (e) => isTag(e, 'UButton', 'button', 'UDropdownMenu'))) {
        const handler = directiveExp(getEvent(el, 'click'));
        if (!handler || !DESTRUCTIVE.test(`${handler}(`) || LOCAL_UI.test(handler)) continue;
        if (ancestors.some((a) => isTag(a, 'UFileUpload'))) continue;
        if (isLocalRemoval(file, scriptText, handler) || deletesFromLocalMap(scriptText, handler)) continue;
        destructiveButtons++;
        if (fileConfirms || [el, ...ancestors].some(inConfirmStep)) continue;
        violations.push(elementViolation(file, el, 'Ask for confirmation first (e.g. a <UModal> or useOverlay()), and offer undo when possible.'));
      }
    }

    if (destructiveButtons === 0) return notApplicable(ID);
    return result(ID, violations, 'low');
  },
};
