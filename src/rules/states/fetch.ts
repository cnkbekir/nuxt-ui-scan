import type { CallExpression, Node, ObjectExpression } from '@babel/types';
import type { AuditContext, ParsedFile, ScriptBlock } from '../../types/context.js';
import { findCalls } from '../../core/script.js';
import { isNonProductionFile } from '../helpers.js';

const DATA_FETCHERS = new Set(['useFetch', 'useAsyncData', 'useLazyFetch', 'useLazyAsyncData', 'useQuery']);

export interface FetchUsage {
  file: ParsedFile;
  block: ScriptBlock;
  call: CallExpression;
  name: string;
  awaited: boolean;
  lazy: boolean;
  /** Destructured keys, or null when the result is bound to an identifier. */
  keys: Set<string> | null;
  /** Identifier the result is assigned to (when not destructured). */
  binding?: string;
  hasRest: boolean;
}

function optionsObject(call: CallExpression): ObjectExpression | undefined {
  for (let i = call.arguments.length - 1; i >= 1; i--) {
    const a = call.arguments[i] as Node;
    if (a.type === 'ObjectExpression') return a;
  }
  return undefined;
}

function boolOption(obj: ObjectExpression | undefined, key: string): boolean | undefined {
  if (!obj) return undefined;
  for (const p of obj.properties) {
    if (p.type !== 'ObjectProperty' || p.key.type !== 'Identifier' || p.key.name !== key) continue;
    if (p.value.type === 'BooleanLiteral') return p.value.value;
  }
  return undefined;
}

export function hasOption(call: CallExpression, key: string): boolean {
  for (const arg of call.arguments) {
    if (arg.type !== 'ObjectExpression') continue;
    for (const p of arg.properties) {
      if ((p.type === 'ObjectProperty' || p.type === 'ObjectMethod') && p.key.type === 'Identifier' && p.key.name === key) {
        return true;
      }
    }
  }
  return false;
}

/** All useFetch / useAsyncData style calls whose result is assigned to a variable. */
export function findFetchUsages(ctx: AuditContext): FetchUsage[] {
  const files = [...ctx.vueFiles, ...ctx.tsFiles].filter((f) => !isNonProductionFile(f.relativePath));
  const usages: FetchUsage[] = [];

  for (const match of findCalls(files, (n) => DATA_FETCHERS.has(n))) {
    const { ancestors, call } = match;
    let i = ancestors.length - 1;
    let awaited = false;
    let parent = ancestors[i];
    if (parent?.type === 'AwaitExpression') {
      awaited = true;
      parent = ancestors[--i];
    }
    if (parent?.type !== 'VariableDeclarator') continue;

    const opts = optionsObject(call);
    const lazy = match.name.startsWith('useLazy') || boolOption(opts, 'lazy') === true || boolOption(opts, 'server') === false;

    let keys: Set<string> | null = null;
    let binding: string | undefined;
    let hasRest = false;
    if (parent.id.type === 'ObjectPattern') {
      keys = new Set();
      for (const p of parent.id.properties) {
        if (p.type === 'RestElement') hasRest = true;
        else if (p.key.type === 'Identifier') keys.add(p.key.name);
        else if (p.key.type === 'StringLiteral') keys.add(p.key.value);
      }
    } else if (parent.id.type === 'Identifier') {
      binding = parent.id.name;
    } else {
      continue;
    }

    usages.push({ file: match.file, block: match.block, call, name: match.name, awaited, lazy, keys, binding, hasRest });
  }

  return usages;
}

/** Whether the usage reads one of the given result keys (destructured or via `binding.key`). */
export function readsKey(usage: FetchUsage, keys: string[]): boolean {
  if (usage.hasRest) return true;
  if (usage.keys) return keys.some((k) => usage.keys!.has(k));
  if (!usage.binding) return true;
  const source = `${usage.file.template ?? ''}\n${usage.file.scripts.map((b) => b.content).join('\n')}`;
  const re = new RegExp(`\\b${usage.binding}\\??\\.(${keys.join('|')})\\b`);
  // Returning / passing the whole object hands responsibility to the caller.
  const escapes = new RegExp(`return\\s+${usage.binding}\\b|\\(\\s*${usage.binding}\\s*[,)]`);
  return re.test(source) || escapes.test(source);
}
