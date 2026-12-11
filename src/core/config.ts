import fs from 'node:fs';
import path from 'node:path';
import type { FrameworkType } from '../types/context.js';
import { isSeverity, type RuleOverride, type Severity } from './severity.js';

export interface ScanConfig {
  framework?: FrameworkType;
  /** Rules not run at all. Also holds every rule that `rules` turns `off` everywhere. */
  ignoreRules?: string[];
  ignorePaths?: string[];
  /** Per-rule severity: `off`, `warn` or `error`. */
  rules?: Record<string, Severity>;
  /** Per-path severity, e.g. relax a rule for docs demos. The last matching override wins. */
  overrides?: RuleOverride[];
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
    return parseConfig(raw as Record<string, unknown>, (m) => onError(`nuxt-ui-scan: ${configFile}: ${m}`));
  }
  return {};
}

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined);

function severityMap(v: unknown, where: string, onError: (m: string) => void): Record<string, Severity> | undefined {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    onError(`${where} must be an object like { "FORMS_006": "warn" }; ignoring it.`);
    return undefined;
  }
  const out: Record<string, Severity> = {};
  for (const [id, sev] of Object.entries(v)) {
    if (isSeverity(sev)) out[id] = sev;
    else onError(`${where}.${id} must be "off", "warn" or "error"; ignoring it.`);
  }
  return out;
}

/** Validates a config object. Exported for tests and for callers that get the config from elsewhere. */
export function parseConfig(c: Record<string, unknown>, onError: (message: string) => void = () => {}): ScanConfig {
  const rules = severityMap(c.rules, 'rules', onError);

  let overrides: RuleOverride[] | undefined;
  if (c.overrides !== undefined) {
    if (!Array.isArray(c.overrides)) onError('overrides must be an array; ignoring it.');
    else {
      overrides = [];
      c.overrides.forEach((o, i) => {
        const files = (typeof o?.files === 'string' ? [o.files] : (list(o?.files) ?? [])).filter((f) => f.trim() !== '');
        const oRules = severityMap(o?.rules, `overrides[${i}].rules`, onError);
        if (files.length === 0 || !oRules || Object.keys(oRules).length === 0) {
          onError(`overrides[${i}] needs "files" (globs) and "rules"; ignoring it.`);
          return;
        }
        overrides!.push({ files, rules: oRules });
      });
    }
  }

  // A rule `off` everywhere, and not turned back on for some paths, is not run at all.
  const enabledSomewhere = new Set(overrides?.flatMap((o) => Object.entries(o.rules).filter(([, s]) => s !== 'off').map(([id]) => id)));
  const offEverywhere = Object.entries(rules ?? {})
    .filter(([id, s]) => s === 'off' && !enabledSomewhere.has(id))
    .map(([id]) => id);
  const ignoreRules = list(c.ignoreRules);

  return {
    framework: c.framework === 'nuxt' || c.framework === 'vue-spa' ? c.framework : undefined,
    ignoreRules: ignoreRules || offEverywhere.length > 0 ? [...new Set([...(ignoreRules ?? []), ...offEverywhere])] : undefined,
    ignorePaths: list(c.ignorePaths),
    ...(rules && Object.keys(rules).length > 0 ? { rules } : {}),
    ...(overrides && overrides.length > 0 ? { overrides } : {}),
  };
}
