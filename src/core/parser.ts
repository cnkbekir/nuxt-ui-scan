import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import { parse as parseSFC } from '@vue/compiler-sfc';
import type { FileKind, ParsedFile, ScriptBlock } from '../types/context.js';

const SOURCE_PATTERNS = ['**/*.{vue,ts,tsx,js,jsx,mjs,cjs,mts,cts}'];
const META_PATTERNS = [
  'package.json',
  // Root and Vite multi-page entries (browser extensions: src/popup/index.html, src/options/index.html, …).
  '*.html',
  'src/**/*.html',
  // WXT browser extensions: entrypoints/popup/index.html, entrypoints/options/index.html, …
  'entrypoints/**/*.html',
  // Laravel + Inertia: the HTML shell (title, favicon) lives in a Blade view.
  'resources/views/**/*.blade.php',
  '**/*.css',
  'public/**/*',
  'src/public/**/*',
  'app/public/**/*',
];

export const DEFAULT_IGNORE = [
  '**/node_modules/**',
  '**/.nuxt/**',
  '**/.output/**',
  '**/.data/**',
  '**/dist/**',
  '**/build/**',
  '**/coverage/**',
  '**/.git/**',
  '**/.vercel/**',
  '**/.netlify/**',
  '**/.wrangler/**',
  '**/*.d.ts',
  '**/*.min.js',
  // Module playgrounds are component showcases, not the app. Scan one directly to audit it.
  '**/playground/**',
  '**/playgrounds/**',
];

/** Files larger than this are listed but not read. */
const MAX_FILE_BYTES = 512 * 1024;

export async function scanFiles(root: string, extraIgnore: string[] = []): Promise<ParsedFile[]> {
  const ignore = [...DEFAULT_IGNORE, ...extraIgnore];
  const [sources, meta] = await Promise.all([
    fg(SOURCE_PATTERNS, { cwd: root, ignore, dot: false }),
    fg(META_PATTERNS, { cwd: root, ignore, dot: false }),
  ]);

  const paths = Array.from(new Set([...sources, ...meta])).sort();
  const files: ParsedFile[] = [];

  for (const relativePath of paths) {
    const filePath = path.resolve(root, relativePath);
    const kind = detectKind(relativePath);
    let content = '';

    if (kind !== 'asset') {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size <= MAX_FILE_BYTES) {
          content = fs.readFileSync(filePath, 'utf-8');
        }
      } catch {
        continue;
      }
    }

    files.push(parseFile(filePath, relativePath, content));
  }

  return files;
}

export function detectKind(relativePath: string): FileKind {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.vue')) return 'vue';
  if (/\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(lower) && !lower.endsWith('.d.ts')) return 'script';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.json')) return 'json';
  if (/(^|\/)public\//.test(lower)) return 'asset';
  return 'other';
}

function scriptLang(relativePath: string): string {
  const ext = path.extname(relativePath).slice(1).toLowerCase();
  if (ext === 'tsx') return 'tsx';
  if (ext === 'jsx') return 'jsx';
  if (['ts', 'mts', 'cts'].includes(ext)) return 'ts';
  return 'js';
}

/** Parses a single file from memory. Exported for tests and programmatic use. */
export function parseFile(filePath: string, relativePath: string, content: string): ParsedFile {
  const normalized = relativePath.replace(/\\/g, '/');
  const kind = detectKind(normalized);
  const file: ParsedFile = { filePath, relativePath: normalized, kind, content, scripts: [] };

  if (kind === 'script') {
    file.scripts.push({ content, startLine: 1, startOffset: 0, lang: scriptLang(normalized), setup: false });
    return file;
  }

  if (kind !== 'vue') return file;

  try {
    const { descriptor } = parseSFC(content, { filename: normalized, ignoreEmpty: false });
    file.descriptor = descriptor;

    if (descriptor.template) {
      file.template = descriptor.template.content;
      if (descriptor.template.ast && !descriptor.template.lang) {
        file.templateAst = descriptor.template.ast;
      }
    }

    const blocks: ScriptBlock[] = [];
    if (descriptor.script) {
      file.scriptContent = descriptor.script.content;
      blocks.push({
        content: descriptor.script.content,
        startLine: descriptor.script.loc.start.line,
        startOffset: descriptor.script.loc.start.offset,
        lang: descriptor.script.lang ?? 'js',
        setup: false,
      });
    }
    if (descriptor.scriptSetup) {
      file.scriptSetupContent = descriptor.scriptSetup.content;
      blocks.push({
        content: descriptor.scriptSetup.content,
        startLine: descriptor.scriptSetup.loc.start.line,
        startOffset: descriptor.scriptSetup.loc.start.offset,
        lang: descriptor.scriptSetup.lang ?? 'js',
        setup: true,
      });
    }
    file.scripts = blocks;
  } catch {
    // Unparseable SFC: keep raw content only.
  }

  return file;
}
