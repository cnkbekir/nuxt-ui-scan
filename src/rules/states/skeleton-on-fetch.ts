import type { AuditContext } from '../../types/context.js';
import type { Rule, RuleResult, RuleViolation } from '../../types/rule.js';
import { nodeViolation, notApplicable, result } from '../helpers.js';
import { findFetchUsages, onlyFeedsOnDemandUi, readsKey } from './fetch.js';

const ID = 'STATES_001';

export const skeletonOnFetchRule: Rule = {
  id: ID,
  name: 'Loading State For Non-blocking Fetches',
  category: 'states',
  kind: 'check',
  weight: 10,
  description:
    'Lazy or non-awaited useFetch/useAsyncData calls render before data arrives; read pending/status and show a <USkeleton> or loading prop.',
  check: (ctx: AuditContext): RuleResult => {
    const usages = findFetchUsages(ctx).filter((u) => (u.lazy || !u.awaited) && !onlyFeedsOnDemandUi(u));
    if (usages.length === 0) return notApplicable(ID);

    const violations: RuleViolation[] = usages
      .filter((u) => !readsKey(u, ['pending', 'status', 'asyncStatus', 'isLoading', 'isPending', 'isFetching']))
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
