import fs from 'node:fs';
import path from 'node:path';
import type { FrameworkType } from '../types/context.js';

export interface ScanConfig {
  framework?: FrameworkType;
  ignoreRules?: string[];
  ignorePaths?: string[];
}

export const CONFIG_FILES = ['.scanrc.json', 'nuxt-ui-scan.config.json'];

/** Reads .scanrc.json / nuxt-ui-scan.config.json from the project root. Invalid files are reported via onError and ignored. */
export function loadConfig(projectDir: string, onError: (message: string) => void = () => {}): ScanConfig {
  for (const configFile of CONFIG_FILES) {
    const fullPath = path.join(projectDir, configFile);
    if (!fs.existsSync(fullPath)) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    } catch {
      onError(`nuxt-ui-scan: could not parse ${configFile}; ignoring it.`);
      continue;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      onError(`nuxt-ui-scan: ${configFile} must contain a JSON object; ignoring it.`);
      continue;
    }
    const c = raw as Record<string, unknown>;
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);
    return {
      framework: c.framework === 'nuxt' || c.framework === 'vue-spa' ? c.framework : undefined,
      ignoreRules: list(c.ignoreRules),
      ignorePaths: list(c.ignorePaths),
    };
  }
  return {};
}
