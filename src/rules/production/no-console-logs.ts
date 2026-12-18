import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import type { Node } from '@babel/types';
import { findCalls, importsServerOnly } from '../../core/script.js';
import { isNonProductionFile, nodeViolation, result } from '../helpers.js';

const ID = 'PRODUCTION_001';
const DEBUG_CALLS = new Set(['console.log', 'console.debug', 'console.trace', 'console.dir', 'console.table']);
/**
 * Nitro server code: stdout is the platform's log drain, so console.log is a log line, not debug output. Covers the
 * app's server/, a layer's server/ and a local module's runtime/server/ (added with addServerHandler/addServerImportsDir).
 */
const NITRO_SERVER = /^(?:layers\/[\w.-]+\/)?server\/|^modules\/[\w.-]+\/(?:src\/)?runtime\/server\//;
const SERVER_LOG_CALLS = new Set(['console.log']);

/**
 * Code whose console output goes to a server or build log: Nitro routes, and .ts/.js modules that import server-only
 * or build-time packages (a better-auth server config, a Nuxt module built on @nuxt/kit).
 */
function runsInNode(relativePath: string, block: Parameters<typeof importsServerOnly>[0], isNuxt: boolean): boolean {
  if (isNuxt && NITRO_SERVER.test(relativePath)) return true;
  return !relativePath.endsWith('.vue') && importsServerOnly(block);
}
/**
 * A logging helper (log, logDebug, logTrace, createLogger) is the app's intended console sink. Case-sensitive and
 * level names only: login(), logout() or an analytics logEvent() are not loggers.
 */
const LOGGER_NAME = /^log(Debug|Trace|Info|Verbose|Warn|Warning|Error|Message|Level)?$|Logger$|^logger$/;

const LEVEL_METHOD = /^(log|debug|trace|info|verbose|warn|error)$/;

/**
 * The innermost named function is a logger (logDebug), or a level method (debug, info) of an object built by one
 * (createLogger() { return { debug: (m) => console.debug(m) } }). A business function nested in a logger is not.
 */
function inLoggingHelper(names: string[]): boolean {
  if (names.length === 0) return false;
  if (LOGGER_NAME.test(names[0])) return true;
  return LEVEL_METHOD.test(names[0]) && names.slice(1).some((n) => LOGGER_NAME.test(n));
}

/** Names of the functions around a call, innermost first (declarations, methods, `const f = () => …`, `{ f: () => … }`). */
function enclosingFunctionNames(ancestors: Node[]): string[] {
  const names: string[] = [];
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i] as any;
    if (a.type === 'FunctionDeclaration' || a.type === 'ObjectMethod' || a.type === 'ClassMethod') {
      const name = a.id?.name ?? (a.key?.type === 'Identifier' ? a.key.name : undefined);
      if (name) names.push(name);
    } else if (a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') {
      const parent = ancestors[i - 1] as any;
      const name =
        a.id?.name ??
        (parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier' ? parent.id.name : undefined) ??
        (parent?.type === 'ObjectProperty' && parent.key.type === 'Identifier' ? parent.key.name : undefined);
      if (name) names.push(name);
    }
  }
  return names;
}

export const noConsoleLogsRule: Rule = {
  id: ID,
  name: 'No Debug Console Calls',
  category: 'production',
  kind: 'check',
  weight: 8,
  description: 'console.log/debug/trace/dir/table calls should not ship in application code (console.warn/error are allowed).',
  check: (ctx: AuditContext): RuleResult => {
    const files = [...ctx.vueFiles, ...ctx.tsFiles].filter((f) => !isNonProductionFile(f.relativePath));
    const violations: RuleViolation[] = findCalls(files, (name) => DEBUG_CALLS.has(name))
      .filter(({ file, block, name }) => !(SERVER_LOG_CALLS.has(name) && runsInNode(file.relativePath, block, ctx.isNuxt)))
      .filter(({ ancestors }) => !inLoggingHelper(enclosingFunctionNames(ancestors)))
      .map(({ file, block, call, name }) =>
      nodeViolation(file, block, call, `Remove ${name}() or use a logger / console.warn for intentional output.`)
    );
    return result(ID, violations, 'high');
  },
};
