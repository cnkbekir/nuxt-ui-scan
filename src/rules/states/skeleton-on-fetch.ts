import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { nodeViolation, notApplicable, result } from '../helpers.js';
import { findElements } from '../../core/template.js';
import { findFetchUsages, onlyFeedsOnDemandUi, readsKey, type FetchUsage } from './fetch.js';
import { handlerKind } from './error-state-handled.js';

const ID = 'STATES_001';
const LOADING_KEYS = ['pending', 'status', 'asyncStatus', 'isLoading', 'isPending', 'isFetching'];

/**
 * The component renders a skeleton while its data is still empty. Only credited when no other fetch in the file
 * reads a loading state: then the skeleton belongs to that fetch, not this one.
 */
function rendersOwnSkeleton(u: FetchUsage, all: FetchUsage[]): boolean {
  if (!u.file.templateAst) return false;
  if (all.some((o) => o !== u && o.file === u.file && readsKey(o, LOADING_KEYS))) return false;
  return findElements(u.file.templateAst, (e) => /^(U|u-)?skeleton$/i.test(e.tag)).length > 0;
}

export const skeletonOnFetchRule: Rule = {
  id: ID,
  name: 'Loading State For Non-blocking Fetches',
  category: 'states',
  kind: 'check',
  weight: 10,
  description:
    'Lazy or non-awaited useFetch/useAsyncData calls render before data arrives; read pending/status and show a <USkeleton> or loading prop.',
  check: (ctx: AuditContext): RuleResult => {
    // A handler that only computes in memory (sample data, formatting) resolves at once: nothing to show meanwhile.
    const usages = findFetchUsages(ctx).filter(
      (u) => (u.lazy || !u.awaited) && !onlyFeedsOnDemandUi(u) && handlerKind(u) !== 'memory'
    );
    if (usages.length === 0) return notApplicable(ID);

    const all = findFetchUsages(ctx);
    const violations: RuleViolation[] = usages
      .filter((u) => !readsKey(u, LOADING_KEYS))
      .filter((u) => !rendersOwnSkeleton(u, all))
      .map((u) =>
        nodeViolation(
          u.file,
          u.block,
          u.call,
          `${u.name}() does not block rendering here, but its loading state is never read. Destructure { status } and show <USkeleton> / :loading while status === 'pending'.`
        )
      );

    return result(ID, violations, 'high');
  },
};
