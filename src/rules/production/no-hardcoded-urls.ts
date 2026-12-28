import type { Node } from '@babel/types';
import type { AuditContext, ScriptBlock } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { calleeName, getScriptAst, importsServerOnly, memoize, walkAst } from '../../core/script.js';
import { isNonProductionFile, nodeViolation, result } from '../helpers.js';

const ID = 'PRODUCTION_002';

const IGNORED_DOMAINS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdnjs.cloudflare.com',
  'w3.org',
  'schema.org',
  'github.com',
  'raw.githubusercontent.com',
  'api.iconify.design',
  // Public mock-data APIs used by demos.
  'jsonplaceholder.typicode.com',
  'dummyjson.com',
  // Mock API of the official Nuxt UI templates, copied into many starters.
  'dashboard-template.nuxt.dev',
  'registry.npmjs.org',
  'registry.npmjs.com',
  // UnJS's public read-only mirror of the GitHub API.
  'ungh.cc',
];

/**
 * Server-side code (Nitro routes, Nuxt modules, and .ts modules that import server-only packages such as a
 * better-auth server config) may call fixed third-party APIs; only local hosts are a problem there.
 */
const SERVER_SIDE = /^(?:layers\/[\w.-]+\/)?(server|modules)\//;
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\])$/;

function hostOf(url: string): string | undefined {
  try {
    return new URL(url.replace(/\$\{.*$/, '')).hostname;
  } catch {
    return undefined;
  }
}

const FETCHERS = /^(fetch|\$fetch|ofetch|useFetch|useLazyFetch|axios|axios\.(get|post|put|patch|delete|head|request)|ky|ky\.(get|post|put|patch|delete)|got|request|http\.(get|post|put|patch|delete)|api\.(get|post|put|patch|delete))$/;
const BASE_URL_KEYS = new Set(['baseURL', 'baseUrl', 'apiBase', 'apiUrl', 'apiURL', 'endpoint']);

function literalUrl(node: Node | undefined | null): string | undefined {
  if (!node) return undefined;
  let raw: string | undefined;
  if (node.type === 'StringLiteral') raw = node.value;
  else if (node.type === 'TemplateLiteral') raw = node.quasis[0]?.value.cooked ?? undefined;
  if (!raw || !/^https?:\/\//i.test(raw)) return undefined;
  return raw;
}

function isIgnored(url: string): boolean {
  try {
    const host = new URL(url.replace(/\$\{.*$/, '')).hostname;
    return IGNORED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

/** Fetch calls and base-URL options of a script block that carry a literal http(s) URL. */
const literalUrlNodes = memoize((block: ScriptBlock): Array<{ node: Node; url: string }> => {
  const out: Array<{ node: Node; url: string }> = [];
  const spread = new Set<string>();
  const defaults: Array<{ node: Node; url: string; name: string }> = [];
  const ast = getScriptAst(block);
  if (!ast) return out;
  walkAst(ast, (node, ancestors) => {
    if (node.type === 'SpreadElement' && node.argument.type === 'Identifier') {
      // { ...defaults, ...options }: something after the spread can override it.
      const object = ancestors.at(-1);
      if (object?.type === 'ObjectExpression' && object.properties.at(-1) !== node) spread.add(node.argument.name);
    } else if (node.type === 'CallExpression') {
      const name = calleeName(node);
      if (!name || !FETCHERS.test(name)) return;
      const url = literalUrl(node.arguments[0] as Node);
      if (url) out.push({ node, url });
    } else if (node.type === 'ObjectProperty') {
      const key = node.key.type === 'Identifier' ? node.key.name : node.key.type === 'StringLiteral' ? node.key.value : '';
      if (!BASE_URL_KEYS.has(key)) return;
      const url = literalUrl(node.value as Node);
      if (!url) return;
      const owner = ancestors.at(-2);
      if (owner?.type === 'VariableDeclarator' && owner.id.type === 'Identifier' && /defaults?/i.test(owner.id.name) && LOCAL_HOST.test(hostOf(url) ?? '')) {
        defaults.push({ node, url, name: owner.id.name });
      } else out.push({ node, url });
    }
  });
  // const clientDefaults = { baseURL: 'http://localhost:8000' } under the caller's options: only used on a developer's machine.
  for (const { name, ...found } of defaults) if (!spread.has(name)) out.push(found);
  return out;
});

export const noHardcodedUrlsRule: Rule = {
  id: ID,
  name: 'No Hardcoded API URLs',
  category: 'production',
  kind: 'check',
  weight: 8,
  description: 'API base URLs belong in runtime config / env variables, not in fetch calls or client options.',
  check: (ctx: AuditContext): RuleResult => {
    const violations: RuleViolation[] = [];
    const files = [...ctx.vueFiles, ...ctx.tsFiles].filter(
      (f) =>
        !isNonProductionFile(f.relativePath) &&
        !/^(nuxt|vite|app)\.config\./.test(f.relativePath) &&
        !/\.gen\.[cm]?[jt]s$/.test(f.relativePath)
    );
    const fix = 'Move the URL to runtimeConfig (useRuntimeConfig().public.apiBase) or import.meta.env.VITE_API_URL.';

    for (const file of files) {
      const serverPath = SERVER_SIDE.test(file.relativePath);
      for (const block of file.scripts) {
        const serverSide = serverPath || (!file.relativePath.endsWith('.vue') && importsServerOnly(block));
        const flags = (url: string) => !isIgnored(url) && (!serverSide || LOCAL_HOST.test(hostOf(url) ?? ''));
        for (const { node, url } of literalUrlNodes(block)) {
          if (flags(url)) violations.push(nodeViolation(file, block, node, fix));
        }
      }
    }

    return result(ID, violations, 'high');
  },
};
