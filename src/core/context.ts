import path from 'node:path';
import { getScriptAst, walkAst } from './script.js';
import type { AuditContext, FrameworkType, ParsedFile } from '../types/context.js';
import { parseFile, scanFiles } from './parser.js';

export interface CreateContextOptions {
  framework?: FrameworkType;
  ignore?: string[];
}

export async function createContext(
  root: string,
  frameworkOrOptions?: FrameworkType | CreateContextOptions
): Promise<AuditContext> {
  const opts: CreateContextOptions =
    typeof frameworkOrOptions === 'string' ? { framework: frameworkOrOptions } : (frameworkOrOptions ?? {});
  const files = await scanFiles(root, opts.ignore);
  return buildContext(root, files, opts.framework);
}

/**
 * Builds an audit context from in-memory files (`relativePath -> content`).
 * Used by tests and programmatic callers.
 */
export function createContextFromFiles(
  sources: Record<string, string>,
  framework?: FrameworkType,
  root = '/project'
): AuditContext {
  const files = Object.entries(sources).map(([rel, content]) =>
    parseFile(path.posix.join(root, rel), rel, content)
  );
  return buildContext(root, files, framework);
}

export function buildContext(root: string, files: ParsedFile[], frameworkOverride?: FrameworkType): AuditContext {
  const vueFiles = files.filter((f) => f.kind === 'vue');
  const tsFiles = files.filter((f) => f.kind === 'script');

  let packageJson: Record<string, any> | undefined;
  const pkgFile = files.find((f) => f.relativePath === 'package.json');
  if (pkgFile) {
    try {
      packageJson = JSON.parse(pkgFile.content.replace(/^\uFEFF/, ''));
    } catch {
      packageJson = undefined;
    }
  }

  let framework: FrameworkType = frameworkOverride ?? 'unknown';
  if (!frameworkOverride || frameworkOverride === 'unknown') {
    framework = detectFramework(files, packageJson, vueFiles.length);
  }

  return {
    root,
    files,
    vueFiles,
    tsFiles,
    framework,
    isNuxt: framework === 'nuxt',
    nuxtUiMajor: detectNuxtUiMajor(packageJson),
    nuxtLayers: detectExternalLayers(files),
    packageJson,
    getFilesByPattern(pattern: string | RegExp): ParsedFile[] {
      if (typeof pattern === 'string') {
        return files.filter((f) => f.relativePath.includes(pattern));
      }
      return files.filter((f) => pattern.test(f.relativePath));
    },
  };
}

function detectFramework(files: ParsedFile[], pkg: Record<string, any> | undefined, vueCount: number): FrameworkType {
  const hasNuxtConfig = files.some((f) => /(^|\/)nuxt\.config\.(ts|js|mjs|cjs|mts)$/i.test(f.relativePath));
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const hasNuxtDep = Boolean(deps.nuxt || deps['nuxt-nightly'] || deps['@nuxt/kit']);
  const hasVueDep = Boolean(deps.vue || deps['@nuxt/ui']);

  if (hasNuxtConfig || hasNuxtDep) return 'nuxt';
  if (hasVueDep || vueCount > 0) return 'vue-spa';
  return 'unknown';
}

/**
 * Layers named in the root nuxt.config `extends` that are not inside the scanned folder: npm packages
 * ('docus', '@nuxt/ui-pro'), parent paths ('../base') and remote sources ('github:org/repo').
 * Local './layers/x' entries are left out because their files are scanned like any other.
 */
export function detectExternalLayers(files: ParsedFile[]): string[] {
  const config = files.find((f) => /^nuxt\.config\.(ts|js|mjs|cjs|mts)$/i.test(f.relativePath));
  if (!config) return [];
  const entries: string[] = [];
  const str = (n: any): string | undefined =>
    n?.type === 'StringLiteral' ? n.value : n?.type === 'TemplateLiteral' && n.expressions.length === 0 ? n.quasis[0].value.cooked : undefined;
  for (const block of config.scripts) {
    const ast = getScriptAst(block);
    if (!ast) continue;
    walkAst(ast, (node, ancestors) => {
      if (node.type !== 'ObjectProperty') return;
      const key = node.key.type === 'Identifier' ? node.key.name : node.key.type === 'StringLiteral' ? node.key.value : '';
      // Only the top-level `extends` of the config object, not typescript.tsConfig.extends and the like.
      if (key !== 'extends' || ancestors.some((a) => a.type === 'ObjectProperty')) return;
      const value = node.value as any;
      const items = value.type === 'ArrayExpression' ? value.elements : [value];
      for (const item of items) {
        // ['./base', { meta: … }] tuples: the first element is the layer source.
        const source = item?.type === 'ArrayExpression' ? str(item.elements[0]) : str(item);
        if (source) entries.push(source.trim());
      }
    });
  }
  return entries.filter((e) => e && !/^\.\/|^\.$/.test(e));
}

/**
 * Reads the @nuxt/ui major version from a dependency range such as "^2.14.2", "4.10.0" or "npm:@nuxt/ui@^3".
 * Nuxt UI Pro v1 shipped on top of Nuxt UI v2, so a project with only "@nuxt/ui-pro": "^1" counts as v2.
 * Returns undefined for ranges without a version (workspace:*, latest, git URLs) so no rule is skipped by mistake.
 */
export function detectNuxtUiMajor(pkg: Record<string, any> | undefined): number | undefined {
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const major = (spec: unknown) => {
    const m = typeof spec === 'string' ? /^(?:npm:@nuxt\/ui(?:-pro)?@)?[\^~>=<v\s]*(\d+)\./.exec(spec.trim()) : null;
    return m ? Number(m[1]) : undefined;
  };
  const ui = major(deps['@nuxt/ui']);
  if (ui !== undefined) return ui;
  const pro = major(deps['@nuxt/ui-pro']);
  if (pro === undefined) return undefined;
  return pro === 1 ? 2 : pro;
}
