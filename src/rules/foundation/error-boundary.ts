import type { AuditContext, ParsedFile } from '../../types/context.js';
import type { Rule, RuleResult } from '../../types/rule.js';
import { findComponent } from '../../core/template.js';
import { pass, projectViolation, result } from '../helpers.js';

const ID = 'FOUNDATION_002';

export function findErrorPage(files: ParsedFile[]): ParsedFile | undefined {
  return files.find((f) => /^(app\/|src\/)?error\.vue$/i.test(f.relativePath));
}

export const errorBoundaryRule: Rule = {
  id: ID,
  layerProvidable: true,
  name: 'Error Handling Configured',
  category: 'foundation',
  kind: 'check',
  weight: 5,
  description: 'Nuxt apps need an error.vue (or <NuxtErrorBoundary>); Vue SPAs need app.config.errorHandler or onErrorCaptured.',
  check: (ctx: AuditContext): RuleResult => {
    if (ctx.isNuxt) {
      if (findErrorPage(ctx.vueFiles) || findComponent(ctx.vueFiles, ['NuxtErrorBoundary'])) return pass(ID);
      return result(ID, [
        projectViolation(
          'error.vue',
          'No error.vue page or <NuxtErrorBoundary> found; users see the unbranded default error screen.',
          'Create error.vue (app/error.vue in Nuxt 4) using <UError :error="error" /> to render a branded error page.'
        ),
      ]);
    }

    const sources = [...ctx.vueFiles, ...ctx.tsFiles];
    const handled = sources.some((f) =>
      f.scripts.some((b) => /\.config\.errorHandler\s*=|onErrorCaptured\s*\(|errorCaptured\s*\(/.test(b.content))
    );
    if (handled) return pass(ID);
    return result(ID, [
      projectViolation(
        ctx.tsFiles.find((f) => /(^|\/)main\.(ts|js)$/.test(f.relativePath))?.filePath ?? 'src/main.ts',
        'No app.config.errorHandler or onErrorCaptured hook found.',
        'Set app.config.errorHandler in main.ts (or use onErrorCaptured in App.vue) and show a <UError> / toast instead of a blank screen.'
      ),
    ]);
  },
};
