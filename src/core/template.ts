import type {
  AttributeNode,
  DirectiveNode,
  ElementNode,
  RootNode,
  TemplateChildNode,
} from '@vue/compiler-dom';
import type { ParsedFile } from '../types/context.js';

// Numeric NodeTypes from @vue/compiler-core (stable public values).
const ELEMENT = 1;
const TEXT = 2;
const SIMPLE_EXPRESSION = 4;
const INTERPOLATION = 5;
const ATTRIBUTE = 6;
const DIRECTIVE = 7;

export type { ElementNode };

const camelizeRE = /-(\w)/g;
export function camelize(str: string): string {
  return str.replace(camelizeRE, (_, c: string) => (c ? c.toUpperCase() : ''));
}

/**
 * Normalizes a tag so kebab-case and PascalCase component names compare equal:
 * `u-button` -> `UButton`, `nuxt-img` -> `NuxtImg`. Native lowercase tags are kept.
 * Nuxt's lazy form of a Nuxt UI component is the same component: `LazyUModal` -> `UModal`.
 */
export function normalizeTag(tag: string): string {
  if (tag.includes('-')) {
    const c = camelize(tag);
    tag = c.charAt(0).toUpperCase() + c.slice(1);
  }
  return tag.replace(/^Lazy(?=U[A-Z])/, '');
}

export function isTag(el: ElementNode, ...names: string[]): boolean {
  const t = normalizeTag(el.tag);
  return names.includes(t);
}

export type Visitor = (el: ElementNode, ancestors: ElementNode[]) => void;

/** Depth-first walk over every element in a template AST. */
export function walkElements(root: RootNode | ElementNode, visit: Visitor, ancestors: ElementNode[] = []): void {
  for (const child of root.children as TemplateChildNode[]) {
    if (child.type !== ELEMENT) continue;
    const el = child as ElementNode;
    visit(el, ancestors);
    walkElements(el, visit, [...ancestors, el]);
  }
}

/** Collects every element (in document order) matching the predicate. */
export function findElements(
  root: RootNode | ElementNode,
  predicate: (el: ElementNode, ancestors: ElementNode[]) => boolean
): Array<{ el: ElementNode; ancestors: ElementNode[] }> {
  const out: Array<{ el: ElementNode; ancestors: ElementNode[] }> = [];
  walkElements(root, (el, ancestors) => {
    if (predicate(el, ancestors)) out.push({ el, ancestors });
  });
  return out;
}

export interface PropInfo {
  /** `static` for plain attributes, `bound` for `:prop` / `v-bind:prop`. */
  kind: 'static' | 'bound';
  /** Static value, or the bound expression source. Undefined for boolean attributes. */
  value?: string;
  node: AttributeNode | DirectiveNode;
}

function sameName(a: string, b: string): boolean {
  return a === b || camelize(a) === camelize(b);
}

/** Returns a prop/attribute, whether written statically or bound with `:`. */
export function getProp(el: ElementNode, name: string): PropInfo | undefined {
  for (const p of el.props) {
    if (p.type === ATTRIBUTE) {
      const attr = p as AttributeNode;
      if (sameName(attr.name, name)) {
        return { kind: 'static', value: attr.value?.content, node: attr };
      }
    } else if (p.type === DIRECTIVE) {
      const dir = p as DirectiveNode;
      if (dir.name === 'bind' && dir.arg && dir.arg.type === SIMPLE_EXPRESSION) {
        const arg = dir.arg as any;
        if (arg.isStatic && sameName(arg.content, name)) {
          return { kind: 'bound', value: (dir.exp as any)?.content, node: dir };
        }
      }
    }
  }
  return undefined;
}

export function hasProp(el: ElementNode, ...names: string[]): boolean {
  return names.some((n) => getProp(el, n) !== undefined);
}

/** Static value of a prop, or undefined if absent/bound. */
export function getStaticProp(el: ElementNode, name: string): string | undefined {
  const p = getProp(el, name);
  return p?.kind === 'static' ? (p.value ?? '') : undefined;
}

/** `v-bind="obj"` spreads make prop presence unknowable. */
export function hasSpreadProps(el: ElementNode): boolean {
  return el.props.some((p) => p.type === DIRECTIVE && (p as DirectiveNode).name === 'bind' && !(p as DirectiveNode).arg);
}

export function getDirective(el: ElementNode, name: string, arg?: string): DirectiveNode | undefined {
  for (const p of el.props) {
    if (p.type !== DIRECTIVE) continue;
    const dir = p as DirectiveNode;
    if (dir.name !== name) continue;
    if (arg === undefined) return dir;
    const a = dir.arg as any;
    if (a && a.type === SIMPLE_EXPRESSION && a.isStatic && sameName(a.content, arg)) return dir;
  }
  return undefined;
}

export function directiveExp(dir: DirectiveNode | undefined): string | undefined {
  return (dir?.exp as any)?.content;
}

/** Event listener (`@event` / `v-on:event`). Returns the handler expression source. */
export function getEvent(el: ElementNode, event: string): DirectiveNode | undefined {
  return getDirective(el, 'on', event);
}

export function hasEvent(el: ElementNode, ...events: string[]): boolean {
  return events.some((e) => getEvent(el, e) !== undefined);
}

/** Returns the named slot of a `<template #name>` element, `default` for others. */
export function slotName(el: ElementNode): string | undefined {
  const dir = getDirective(el, 'slot');
  if (!dir) return undefined;
  const a = dir.arg as any;
  return a?.content ?? 'default';
}

/** Whether an element has a named-slot child (`<template #label>`). */
export function hasSlot(el: ElementNode, name: string): boolean {
  return el.children.some((c) => c.type === ELEMENT && slotName(c as ElementNode) === name);
}

const ICON_TAGS = new Set(['UIcon', 'Icon', 'svg', 'NuxtIcon']);

/**
 * True when the element renders readable text in its default slot
 * (text, interpolation, or a nested element that contains either).
 * Icons and named non-default slots are ignored.
 */
export function hasTextContent(el: ElementNode): boolean {
  for (const child of el.children) {
    if (child.type === TEXT) {
      if ((child as any).content.trim().length > 0) return true;
    } else if (child.type === INTERPOLATION) {
      return true;
    } else if (child.type === ELEMENT) {
      const c = child as ElementNode;
      const slot = slotName(c);
      if (slot && slot !== 'default') continue;
      if (ICON_TAGS.has(normalizeTag(c.tag))) continue;
      if (hasProp(c, 'aria-label') || c.tag === 'slot') return true;
      if (hasTextContent(c)) return true;
    }
  }
  return false;
}

/** Collapsed, truncated source of the element's opening tag. */
export function startTagSource(el: ElementNode, max = 160): string {
  let src = el.loc.source;
  const first = el.children[0];
  if (first) {
    src = src.slice(0, first.loc.start.offset - el.loc.start.offset);
  } else {
    const closeIdx = src.lastIndexOf('</');
    if (closeIdx > 0 && !src.endsWith('/>')) src = src.slice(0, closeIdx);
  }
  src = src.replace(/\s+/g, ' ').trim();
  return src.length > max ? `${src.slice(0, max - 1)}…` : src;
}

export function elementLine(el: ElementNode): number {
  return el.loc.start.line;
}

/** All Vue files with a parsed template. */
/**
 * Components rendered to images rather than shown in the app: nuxt-og-image templates (components/OgImage/,
 * og-image/, og/) and Satori/Takumi renderer files (*.satori.vue, *.takumi.vue). They need inline styles, and
 * UI/UX and accessibility rules do not apply to them.
 */
export function isRenderedToImage(relativePath: string): boolean {
  return /(^|\/)(OgImage|og-image|og)\//.test(relativePath) || /\.(satori|takumi)\.vue$/.test(relativePath);
}

export function templateFiles(files: ParsedFile[]): Array<ParsedFile & { templateAst: RootNode }> {
  return files.filter(
    (f): f is ParsedFile & { templateAst: RootNode } => Boolean(f.templateAst) && !isRenderedToImage(f.relativePath)
  );
}

/** Whether any template in the project uses one of the given components. */
export function findComponent(
  files: ParsedFile[],
  names: string[]
): { file: ParsedFile; el: ElementNode } | undefined {
  for (const file of templateFiles(files)) {
    let found: ElementNode | undefined;
    walkElements(file.templateAst, (el) => {
      if (!found && isTag(el, ...names)) found = el;
    });
    if (found) return { file, el: found };
  }
  return undefined;
}

/** Static class string plus any bound class expression source, for utility-class checks. */
export function classText(el: ElementNode): string {
  const parts: string[] = [];
  for (const p of el.props) {
    if (p.type === ATTRIBUTE && (p as AttributeNode).name === 'class') {
      parts.push((p as AttributeNode).value?.content ?? '');
    } else if (p.type === DIRECTIVE) {
      const dir = p as DirectiveNode;
      const a = dir.arg as any;
      if (dir.name === 'bind' && a?.isStatic && (a.content === 'class' || a.content === 'ui')) {
        parts.push((dir.exp as any)?.content ?? '');
      }
    }
  }
  return parts.join(' ');
}
