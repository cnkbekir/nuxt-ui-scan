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
  /** Local name of the destructured `data` key (`{ data: files }` -> "files"). */
  dataLocal?: string;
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
    let dataLocal: string | undefined;
    if (parent.id.type === 'ObjectPattern') {
      keys = new Set();
      for (const p of parent.id.properties) {
        if (p.type === 'RestElement') hasRest = true;
        else if (p.key.type === 'Identifier') keys.add(p.key.name);
        else if (p.key.type === 'StringLiteral') keys.add(p.key.value);
        if (p.type === 'ObjectProperty' && p.key.type === 'Identifier' && p.key.name === 'data') {
          if (p.value.type === 'Identifier') dataLocal = p.value.name;
        }
      }
    } else if (parent.id.type === 'Identifier') {
      binding = parent.id.name;
    } else {
      continue;
    }

    usages.push({ file: match.file, block: match.block, call, name: match.name, awaited, lazy, keys, binding, dataLocal, hasRest });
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

/** Regex source matching an identifier as a whole word (identifiers may contain `$`). */
export function identPattern(name: string): string {
  return `(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`;
}

/** Components that render their data only once the user opens them (the ⌘K search modals). */
const ON_DEMAND = /<(?:Lazy)?(?:UContentSearch|UDashboardSearch|u-content-search|u-dashboard-search|lazy-u-content-search|lazy-u-dashboard-search)\b[^>]*>/g;

/**
 * The data is only passed on with provide('key', data): this component never renders it, and the
 * component that injects it decides how to show loading.
 */
function onlyProvided(usage: FetchUsage, name: string): boolean {
  const ref = new RegExp(identPattern(name), 'g');
  if (ref.test(usage.file.template ?? '')) return false;
  // Drop string literals first: provide('searchShas', searchShas) often uses the variable name as key.
  const script = usage.file.scripts
    .map((b) => b.content)
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1')
    .replace(/(['"])(?:\\.|(?!\1)[^\\\n])*\1/g, "''");
  const uses = script.match(ref)?.length ?? 0;
  const provided = script.match(new RegExp(`\\bprovide\\s*\\(\\s*[^,]+,\\s*${identPattern(name)}\\s*\\)`, 'g'))?.length ?? 0;
  // One reference is the declaration, the rest are provide() calls.
  return provided > 0 && uses === provided + 1;
}

/**
 * Whether the fetched data is only handed to a search modal that stays closed
 * until the user opens it: a skeleton in the page would be wrong there.
 */
export function onlyFeedsOnDemandUi(usage: FetchUsage): boolean {
  const name = usage.dataLocal;
  if (!name) return false;
  if (onlyProvided(usage, name)) return true;
  const template = usage.file.template ?? '';
  const tags = template.match(ON_DEMAND) ?? [];
  const ref = new RegExp(identPattern(name));
  if (!tags.some((t) => ref.test(t))) return false;
  if (ref.test(template.replace(ON_DEMAND, ''))) return false;
  // The declaration itself is the only script reference.
  const script = usage.file.scripts.map((b) => b.content).join('\n');
  return (script.match(new RegExp(identPattern(name), 'g'))?.length ?? 0) <= 1;
}
