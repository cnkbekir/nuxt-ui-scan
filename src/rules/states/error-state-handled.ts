import type { Node } from '@babel/types';
import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { getScriptAst, walkAst } from '../../core/script.js';
import { findComponent } from '../../core/template.js';
import { nodeViolation, notApplicable, result } from '../helpers.js';
import { findFetchUsages, hasOption, readsKey } from './fetch.js';

const ID = 'STATES_002';

function containsOnErrorProp(node: Node): boolean {
  let found = false;
  walkAst(node, (n) => {
    if (found) return;
    if ((n.type === 'ObjectProperty' || n.type === 'ObjectMethod') && n.key.type === 'Identifier' && n.key.name === 'onError') {
      found = true;
    }
  });
  return found;
}

function hasGlobalQueryErrorHandler(ctx: AuditContext): boolean {
  for (const file of [...ctx.vueFiles, ...ctx.tsFiles]) {
    for (const block of file.scripts) {
      const ast = getScriptAst(block);
      if (!ast) continue;
      let found = false;
      walkAst(ast, (node) => {
        if (found) return;
        if (node.type === 'NewExpression' && node.callee.type === 'Identifier' && node.callee.name === 'QueryCache') {
          if (node.arguments.some((a) => containsOnErrorProp(a))) found = true;
        } else if (node.type === 'CallExpression') {
          const isPiniaColadaUse = node.arguments.some(
            (a) => a.type === 'Identifier' && (a.name === 'PiniaColada' || a.name === 'PiniaColadaQueryHooks')
          );
          const isHooksCall = node.callee.type === 'Identifier' && node.callee.name === 'PiniaColadaQueryHooks';
          if ((isPiniaColadaUse || isHooksCall) && node.arguments.some((a) => containsOnErrorProp(a))) found = true;
        }
      });
      if (found) return true;
    }
  }
  return false;
}

export const errorStateHandledRule: Rule = {
  id: ID,
  name: 'Fetch Errors Are Handled',
  category: 'states',
  kind: 'check',
  weight: 10,
  description: 'Results of useFetch/useAsyncData must read error (or be inside <NuxtErrorBoundary>) so failures are shown, not silently empty.',
  check: (ctx: AuditContext): RuleResult => {
    const usages = findFetchUsages(ctx);
    if (usages.length === 0) return notApplicable(ID);

    const globalQueryErrorHandler = hasGlobalQueryErrorHandler(ctx);
    const violations: RuleViolation[] = [];
    for (const u of usages) {
      if (u.name === 'useQuery' && (globalQueryErrorHandler || hasOption(u.call, 'onError'))) continue;
      if (readsKey(u, ['error', 'isError'])) continue;
      if (u.file.templateAst && findComponent([u.file], ['NuxtErrorBoundary'])) continue;
      violations.push(
        nodeViolation(
          u.file,
          u.block,
          u.call,
          `The error from ${u.name}() is never read. Destructure { error } and render <UAlert color="error" /> (or <UError>) when it is set.`
        )
      );
    }

    return result(ID, violations, 'medium');
  },
};
