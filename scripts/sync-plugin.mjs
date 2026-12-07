// Keeps the Claude Code plugin in plugin/ in step with the package:
//   - copies skills/ to plugin/skills/
//   - sets plugin/.claude-plugin/plugin.json#version from package.json
// Run with `pnpm sync:plugin`; CI fails if the committed plugin differs from the result.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

rmSync(resolve(root, 'plugin/skills'), { recursive: true, force: true });
cpSync(resolve(root, 'skills'), resolve(root, 'plugin/skills'), { recursive: true });

const manifestPath = resolve(root, 'plugin/.claude-plugin/plugin.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const { name, description, ...rest } = manifest;
writeFileSync(manifestPath, JSON.stringify({ name, version, description, ...rest, version }, null, 2) + '\n');

console.log(`plugin synced: skills copied, version ${version}`);
