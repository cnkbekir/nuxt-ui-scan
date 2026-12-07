import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../src/mcp/server.js';
import { rules } from '../src/rules/index.js';
import { ruleNotes } from '../src/rules/notes.js';

const APP_VUE = `<script setup lang="ts">
const open = ref(false)
console.log('debug')
</script>
<template>
  <UApp>
    <img src="/hero.png">
    <UModal v-model="open" title="Hi" />
  </UApp>
</template>
`;

let dir: string;
let client: Client;

async function call(name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: res.content[0].text, isError: Boolean(res.isError) };
}

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxt-ui-scan-mcp-'));
  fs.mkdirSync(path.join(dir, 'app'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { nuxt: '^4.0.0', '@nuxt/ui': '^4.0.0' } }));
  fs.writeFileSync(path.join(dir, 'app/app.vue'), APP_VUE);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createMcpServer('0.0.0-test').connect(serverTransport);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientTransport);
});

afterEach(async () => {
  await client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('MCP server', () => {
  it('exposes the four tools and usage instructions', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['explain_rule', 'fix_project', 'list_rules', 'scan_project']);
    expect(client.getInstructions()).toContain('scan_project');
  });

  it('scan_project returns a remediation plan with file:line and docs links', async () => {
    const { text, isError } = await call('scan_project', { dir });
    expect(isError).toBe(false);
    expect(text).toContain('## Required fixes');
    expect(text).toContain('A11Y_002');
    expect(text).toContain('app/app.vue:7');
    expect(text).toContain('Docs: https://cnkbekir.github.io/nuxt-ui-scan/rules/a11y-002');
  });

  it('scan_project json format is parseable and honours ignoreRules', async () => {
    const { text } = await call('scan_project', { dir, format: 'json', ignoreRules: ['A11Y_002'] });
    const report = JSON.parse(text);
    expect(typeof report.totalScore).toBe('number');
    expect(report.results.some((r: { ruleId: string }) => r.ruleId === 'A11Y_002')).toBe(false);
  });

  it('scan_project reports a missing directory as a tool error', async () => {
    const { text, isError } = await call('scan_project', { dir: path.join(dir, 'missing') });
    expect(isError).toBe(true);
    expect(text).toContain('Directory not found');
  });

  it('scan_project rejects a file path passed as dir', async () => {
    const { isError } = await call('scan_project', { dir: path.join(dir, 'package.json') });
    expect(isError).toBe(true);
  });

  it('ignores a .scanrc.json that is not an object and keeps scanning', async () => {
    fs.writeFileSync(path.join(dir, '.scanrc.json'), 'null');
    const { isError, text } = await call('scan_project', { dir });
    expect(isError).toBe(false);
    expect(text).toContain('A11Y_002');
  });

  it('reads ignoreRules from .scanrc.json and drops non-string entries', async () => {
    fs.writeFileSync(path.join(dir, '.scanrc.json'), JSON.stringify({ ignoreRules: ['A11Y_002', 42] }));
    const { text } = await call('scan_project', { dir, format: 'json' });
    expect(JSON.parse(text).results.some((r: { ruleId: string }) => r.ruleId === 'A11Y_002')).toBe(false);
  });

  it('fix_project previews by default and writes only with dryRun: false', async () => {
    const preview = await call('fix_project', { dir });
    expect(preview.text).toContain('Would apply');
    expect(preview.text).toContain('INTERACTION_006');
    expect(fs.readFileSync(path.join(dir, 'app/app.vue'), 'utf-8')).toBe(APP_VUE);

    const applied = await call('fix_project', { dir, dryRun: false });
    expect(applied.text).toContain('Applied');
    const after = fs.readFileSync(path.join(dir, 'app/app.vue'), 'utf-8');
    expect(after).toContain('v-model:open="open"');
    expect(after).not.toContain("console.log('debug')");
  });

  it('explain_rule is case-insensitive and rejects unknown IDs', async () => {
    const ok = await call('explain_rule', { id: 'a11y_002' });
    expect(ok.text).toContain('# A11Y_002');
    expect(ok.text).toContain('## Why it matters');
    const bad = await call('explain_rule', { id: 'NOPE_1' });
    expect(bad.isError).toBe(true);
  });

  it('list_rules filters by category', async () => {
    const { text } = await call('list_rules', { category: 'states' });
    expect(text).toContain('STATES_001');
    expect(text).not.toContain('A11Y_001');
  });
});

describe('rule notes', () => {
  it('every rule has complete notes and no orphan notes exist', () => {
    const ids = rules.map((r) => r.id).sort();
    expect(Object.keys(ruleNotes).sort()).toEqual(ids);
    for (const id of ids) {
      const n = ruleNotes[id];
      expect(n.why && n.detects && n.bad && n.good, id).toBeTruthy();
    }
  });
});
