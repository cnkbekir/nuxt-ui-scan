import type { Node } from '@babel/types';
import type { ElementNode } from '../core/template.js';
import { elementLine, normalizeTag, startTagSource } from '../core/template.js';
import { getScriptAst, nodeSource, walkAst } from '../core/script.js';
import type { ParsedFile, ScriptBlock } from '../types/context.js';
import type { Confidence, RuleResult, RuleViolation } from '../types/rule.js';

export function result(ruleId: string, violations: RuleViolation[], confidence: Confidence = 'high'): RuleResult {
  return { ruleId, passed: violations.length === 0, confidence, violations };
}

export function pass(ruleId: string, confidence: Confidence = 'high'): RuleResult {
  return { ruleId, passed: true, confidence, violations: [] };
}

/** The rule does not apply to this project; excluded from scoring. */
export function notApplicable(ruleId: string): RuleResult {
  return { ruleId, passed: true, confidence: 'high', violations: [], notApplicable: true };
}

export function elementViolation(file: ParsedFile, el: ElementNode, fixSuggestion: string, evidence?: string): RuleViolation {
  return {
    filePath: file.filePath,
    line: elementLine(el),
    column: el.loc.start.column,
    evidence: evidence ?? startTagSource(el),
    fixSuggestion,
  };
}

export function nodeViolation(
  file: ParsedFile,
  block: ScriptBlock,
  node: Node,
  fixSuggestion: string,
  evidence?: string
): RuleViolation {
  return {
    filePath: file.filePath,
    line: node.loc?.start.line,
    column: node.loc ? node.loc.start.column + 1 : undefined,
    evidence: evidence ?? nodeSource(block, node),
    fixSuggestion,
  };
}

/** A server-rendered HTML shell of an Inertia app: a Laravel Blade view or a Rails ERB layout. */
export function isServerShell(relativePath: string): boolean {
  return relativePath.endsWith('.blade.php') || relativePath.endsWith('.html.erb');
}

/** Laravel/Rails + Inertia: the server routes requests and renders the HTML shell. */
export function isInertiaApp(ctx: { packageJson?: Record<string, any> }): boolean {
  const deps = { ...(ctx.packageJson?.dependencies ?? {}), ...(ctx.packageJson?.devDependencies ?? {}) };
  return Boolean(deps['@inertiajs/vue3'] || deps['@inertiajs/inertia-vue3']);
}

/** A browser extension (WXT, CRXJS, Plasmo, vite-plugin-web-extension): icons come from the manifest, not a favicon. */
export function isBrowserExtension(ctx: { packageJson?: Record<string, any> }): boolean {
  const deps = { ...(ctx.packageJson?.dependencies ?? {}), ...(ctx.packageJson?.devDependencies ?? {}) };
  return ['wxt', '@crxjs/vite-plugin', 'plasmo', 'vite-plugin-web-extension', '@samrum/vite-plugin-web-extension'].some((d) => deps[d]);
}

type DesktopCtx = { packageJson?: Record<string, any>; isNuxt?: boolean; tsFiles?: ParsedFile[] };

/**
 * A Nuxt app that keeps server-side rendering on is also served on the web: Tauri and Electron load a
 * static client build (top-level `ssr: false`), so a desktop dependency next to SSR means a hybrid web + desktop app.
 * `routeRules: { '/x': { ssr: false } }` turns SSR off for some routes only and does not count.
 */
function servesWebToo(ctx: DesktopCtx): boolean {
  if (!ctx.isNuxt || !ctx.tsFiles) return false;
  const config = ctx.tsFiles.find((f) => /^nuxt\.config\.(ts|js|mjs|cjs|mts)$/i.test(f.relativePath));
  if (!config) return false;
  let spa = false;
  for (const block of config.scripts) {
    const ast = getScriptAst(block);
    if (!ast) return false;
    walkAst(ast, (node, ancestors) => {
      if (node.type !== 'ObjectProperty' || ancestors.some((a) => a.type === 'ObjectProperty')) return;
      const key = node.key.type === 'Identifier' ? node.key.name : node.key.type === 'StringLiteral' ? node.key.value : '';
      if (key === 'ssr' && node.value.type === 'BooleanLiteral' && !node.value.value) spa = true;
    });
  }
  return !spa;
}

/** A desktop app shell (any @tauri-apps/* package, Electron): the window has no address bar, so users cannot open an unknown URL. */
export function isDesktopApp(ctx: DesktopCtx): boolean {
  const deps = { ...(ctx.packageJson?.dependencies ?? {}), ...(ctx.packageJson?.devDependencies ?? {}) };
  return Object.keys(deps).some((d) => d.startsWith('@tauri-apps/') || d === 'electron') && !servesWebToo(ctx);
}

/** A Tauri app: the native window title comes from tauri.conf.json, and there is no search engine to describe pages to. */
export function isTauriApp(ctx: DesktopCtx): boolean {
  const deps = { ...(ctx.packageJson?.dependencies ?? {}), ...(ctx.packageJson?.devDependencies ?? {}) };
  return Object.keys(deps).some((d) => d.startsWith('@tauri-apps/')) && !servesWebToo(ctx);
}

export function projectViolation(filePath: string, evidence: string, fixSuggestion: string): RuleViolation {
  return { filePath, evidence, fixSuggestion };
}

/** Preferred target file for project-level findings (app.vue, App.vue, default layout). */
export function rootComponentPath(files: ParsedFile[], fallback = 'app.vue'): string {
  const candidates = ['app.vue', 'app/app.vue', 'src/app.vue', 'layouts/default.vue', 'app/layouts/default.vue'];
  for (const c of candidates) {
    const f = files.find((x) => x.relativePath.toLowerCase() === c);
    if (f) return f.filePath;
  }
  return files.find((f) => f.kind === 'vue')?.filePath ?? fallback;
}

/** Test, story and tooling files should not be audited as production UI code. */
export function isNonProductionFile(relativePath: string): boolean {
  return (
    /(^|\/)(tests?|__tests__|e2e|cypress|playwright|scripts|cli|bin|\.storybook|stories)\//.test(relativePath) ||
    /\.(test|spec|stories|story|e2e)\.[a-z]+$/.test(relativePath) ||
    // Standalone end-to-end scripts: `llama-e2e.mjs`, `checkout-e2e.ts`.
    /-e2e\.[cm]?[jt]s$/.test(relativePath) ||
    /(^|\/)[^/]+\.config\.[a-z]+$/.test(relativePath) ||
    // Third-party bundles checked into the repo: `public/wasm/ort.min.mjs`.
    /\.min\.[cm]?js$/.test(relativePath)
  );
}

/**
 * Names a component file can be used under: its file name (`TemplatesFormText`) and, for Nuxt auto-imports, the
 * path below components/ joined with duplicate segments dropped (`components/templates/FormText.vue` → `TemplatesFormText`).
 */
export function componentNames(file: ParsedFile): string[] {
  const base = file.relativePath.replace(/\.vue$/, '').split('/');
  const names = [normalizeTag(base[base.length - 1])];
  for (const i of new Set([base.indexOf('components'), base.lastIndexOf('components')])) {
    if (i < 0) continue;
    const parts = base.slice(i + 1).map((p) => normalizeTag(p.charAt(0).toUpperCase() + p.slice(1)));
    let joined = '';
    for (const part of parts) joined = joined && part.startsWith(joined) ? part : joined + part;
    names.push(joined);
  }
  return names;
}
