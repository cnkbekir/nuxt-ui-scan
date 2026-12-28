// Checks the package as users get it: packs it, installs the tarball in an empty project and runs every entry point
// (CLI, MCP server, ESLint plugin, Nuxt module, library) on a small app with known defects.
// CI runs this on Node 18, which the package supports but Vitest does not. Run with `pnpm build && pnpm test:package`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version, devDependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'nuxt-ui-scan-package-')));
const app = join(tmp, 'app');

const PAGE = `<script setup lang="ts">
const open = ref(false)
</script>

<template>
  <div>
    <UButton icon="i-lucide-trash" />
    <img src="/a.png">
    <UModal v-model="open" title="Hi" />
  </div>
</template>
`;
/** The checks that must fail on PAGE, with the line of each finding. */
const EXPECTED = ['A11Y_001:7', 'A11Y_002:8', 'INTERACTION_006:9'];

const FILES = {
  'package.json': JSON.stringify({ private: true, type: 'module', dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } }),
  'app.vue': `<script setup lang="ts">
useSeoMeta({ title: 'App', description: 'An app' })
</script>

<template>
  <UApp><NuxtPage /></UApp>
</template>
`,
  'error.vue': '<template>\n  <UError />\n</template>\n',
  'public/favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg" />',
  'pages/index.vue': PAGE,
};

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/** `RULE_ID:line` of every failed check in the page. */
function failedChecks(summary) {
  return summary.results
    .filter((r) => r.kind === 'check' && !r.passed)
    .flatMap((r) => r.violations.map((v) => `${r.ruleId}:${v.line}`))
    .sort();
}

try {
  console.log(`Node ${process.version}, nuxt-ui-scan ${version}`);

  // npm resolves the newest dependencies our ranges allow, like a user's install: the lockfile is not used.
  run('npm', ['pack', '--loglevel=error', '--pack-destination', tmp], root);
  const tarball = readdirSync(tmp).find((f) => f.endsWith('.tgz'));
  assert.ok(tarball, 'npm pack wrote no tarball');
  writeFileSync(join(tmp, 'package.json'), JSON.stringify({ private: true }));
  const peers = ['@nuxt/kit', 'eslint', 'vue-eslint-parser'].map((name) => `${name}@${devDependencies[name]}`);
  run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', join(tmp, tarball), ...peers], tmp);

  for (const [file, content] of Object.entries(FILES)) {
    mkdirSync(dirname(join(app, file)), { recursive: true });
    writeFileSync(join(app, file), content);
  }

  const require = createRequire(join(tmp, 'package.json'));
  const load = (id) => import(pathToFileURL(require.resolve(id)).href);
  const bin = join(tmp, 'node_modules/nuxt-ui-scan/bin/nuxt-ui-scan.js');

  const summary = JSON.parse(run(process.execPath, [bin, app, '--json'], tmp));
  assert.deepEqual(failedChecks(summary), EXPECTED);
  console.log('ok  CLI');

  const { Client } = await load('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await load('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'smoke-package', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, 'mcp'], cwd: tmp }));
  try {
    assert.equal(client.getServerVersion()?.version, version);
    const scan = await client.callTool({ name: 'scan_project', arguments: { dir: app } });
    assert.ok(!scan.isError, scan.content[0].text);
    for (const finding of EXPECTED) assert.ok(scan.content[0].text.includes(finding.split(':')[0]), `MCP scan misses ${finding}`);
  } finally {
    await client.close();
  }
  console.log('ok  MCP server');

  const { ESLint } = (await load('eslint')).default;
  const parser = (await load('vue-eslint-parser')).default;
  const plugin = (await load('nuxt-ui-scan/eslint')).default;
  const eslint = new ESLint({
    cwd: app,
    overrideConfigFile: true,
    overrideConfig: [{ files: ['**/*.vue'], languageOptions: { parser } }, plugin.configs.recommended],
  });
  const messages = (await eslint.lintFiles(['.'])).flatMap((r) => r.messages);
  const linted = messages.map((m) => `${m.ruleId.replace('nuxt-ui-scan/', '').replace('-', '_').toUpperCase()}:${m.line}`);
  assert.deepEqual(linted.sort(), EXPECTED);
  console.log('ok  ESLint plugin');

  const nuxt = await load('nuxt-ui-scan/nuxt');
  assert.equal((await nuxt.default.getMeta()).name, 'nuxt-ui-scan');
  const reports = [];
  (await nuxt.startReporting(app, (message) => reports.push(message))).stop();
  assert.equal(reports.length, 1);
  console.log('ok  Nuxt module');

  const { createContext, runAudit, rules } = await load('nuxt-ui-scan');
  assert.deepEqual(failedChecks(await runAudit(await createContext(app), rules)), EXPECTED);
  console.log('ok  library');

  run(process.execPath, [bin, app, '--fix'], tmp);
  assert.match(readFileSync(join(app, 'pages/index.vue'), 'utf8'), /<UModal v-model:open="open"/);
  console.log('ok  CLI --fix');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
