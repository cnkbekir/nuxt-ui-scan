import type { SFCDescriptor } from '@vue/compiler-sfc';
import type { RootNode } from '@vue/compiler-dom';
import type { File as BabelFile } from '@babel/types';

export type FileKind = 'vue' | 'script' | 'css' | 'html' | 'json' | 'asset' | 'other';

export interface ScriptBlock {
  /** Raw source of the script (whole file for .ts/.js, block content for SFCs). */
  content: string;
  /** 1-based line in the original file where `content` starts. */
  startLine: number;
  /** 0-based character offset in the original file where `content` starts. */
  startOffset: number;
  /** Language hint: ts, tsx, js, jsx. */
  lang: string;
  /** True for `<script setup>` blocks. */
  setup: boolean;
  /** Lazily parsed Babel AST. `null` means parsing failed. */
  ast?: BabelFile | null;
}

export interface ParsedFile {
  filePath: string;
  relativePath: string;
  kind: FileKind;
  /** File contents. Empty string for binary assets. */
  content: string;
  descriptor?: SFCDescriptor;
  /** Raw template source of a Vue SFC. */
  template?: string;
  /** Vue template AST (from @vue/compiler-dom). Node locations are relative to the whole file. */
  templateAst?: RootNode;
  /** Script blocks (SFC `<script>` / `<script setup>` or whole JS/TS file). */
  scripts: ScriptBlock[];
  scriptContent?: string;
  scriptSetupContent?: string;
}

export type FrameworkType = 'nuxt' | 'vue-spa' | 'unknown';

/**
 * What the scanned package is. Only `app` ships its own app shell (UApp root, error page, favicon, 404, metadata);
 * a Nuxt module, a Nuxt layer or a component library leaves those to the app that consumes it.
 */
export type PackageKind = 'app' | 'nuxt-module' | 'nuxt-layer' | 'library';

export interface AuditContext {
  root: string;
  files: ParsedFile[];
  vueFiles: ParsedFile[];
  /** JavaScript / TypeScript source files (excluding .d.ts). */
  tsFiles: ParsedFile[];
  framework: FrameworkType;
  isNuxt: boolean;
  /** Major version of @nuxt/ui from package.json (e.g. 2, 3, 4), or undefined when it cannot be read. */
  nuxtUiMajor?: number;
  /** Parsed root package.json, if present. */
  packageJson?: Record<string, any>;
  /** Nuxt layers from nuxt.config `extends` that live outside the scanned folder (packages, ../paths, github:). */
  nuxtLayers: string[];
  /** App, or a package (Nuxt module / layer / library) whose app shell comes from the consuming app. */
  packageKind: PackageKind;
  getFilesByPattern: (pattern: string | RegExp) => ParsedFile[];
}
