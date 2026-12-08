import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { findCalls } from '../../core/script.js';
import { isNonProductionFile, nodeViolation, result } from '../helpers.js';

const ID = 'PRODUCTION_001';
const DEBUG_CALLS = new Set(['console.log', 'console.debug', 'console.trace', 'console.dir', 'console.table']);
/** Nitro server code: stdout is the platform's log drain, so console.log is a log line, not debug output. */
const NITRO_SERVER = /^server\//;
const SERVER_LOG_CALLS = new Set(['console.log']);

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
      .filter(({ file, name }) => !(ctx.isNuxt && NITRO_SERVER.test(file.relativePath) && SERVER_LOG_CALLS.has(name)))
      .map(({ file, block, call, name }) =>
      nodeViolation(file, block, call, `Remove ${name}() or use a logger / console.warn for intentional output.`)
    );
    return result(ID, violations, 'high');
  },
};
