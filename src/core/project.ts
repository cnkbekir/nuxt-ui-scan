import fs from 'node:fs';
import path from 'node:path';
import { buildContext } from './context.js';
import { loadConfig, type ScanConfig } from './config.js';
import { listFilesSync, parseFile, readProjectFile } from './parser.js';
import { runAudit, runRuleSync, selectRules } from './runner.js';
import { applyRuleConfig } from './severity.js';
import type { AuditContext, ParsedFile } from '../types/context.js';
import type { AuditSummary } from '../types/result.js';
import type { Rule, RuleViolation } from '../types/rule.js';

/** How often the files on disk are compared with the ones in memory, and how often the file list is read again. */
const RECHECK_MS = 1000;
const RELIST_MS = 10_000;

interface Entry {
  file: ParsedFile;
  /** Modification time of the file when it was read. */
  mtimeMs: number;
  /** The content is an editor buffer that differs from the file on disk. */
  unsaved?: boolean;
}

/** Map key for a path. Windows editors and shells disagree on the case of the drive letter. */
const key = (filePath: string): string => (process.platform === 'win32' ? filePath.toLowerCase() : filePath);

/**
 * One scanned project, kept in memory for the life of a long process: ESLint in an editor, or the Nuxt dev server.
 * ESLint lints one file at a time and may run for hours, while the rules need the whole project. So the project is
 * read once, a changed file is parsed again on its own, and each rule runs once per project state, whatever the
 * number of files linted.
 */
class Project {
  private entries = new Map<string, Entry>();
  private config: ScanConfig = {};
  private ctx: AuditContext | undefined;
  /** Violations of each rule that ran against the current files, by absolute file path. */
  private results = new Map<string, Map<string, RuleViolation[]>>();
  private summary: Promise<AuditSummary> | undefined;
  private checkedAt = 0;
  private listedAt = 0;
  /** Nothing has been asked of the project since it was read. */
  private fresh = true;

  constructor(private readonly root: string) {
    this.relist();
  }

  private changed(): void {
    this.ctx = undefined;
    this.summary = undefined;
    this.results.clear();
  }

  private read(relativePath: string): void {
    const file = readProjectFile(this.root, relativePath);
    if (!file) {
      // Removed since it was listed or last checked.
      if (this.entries.delete(key(path.resolve(this.root, relativePath)))) this.changed();
      return;
    }
    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(file.filePath).mtimeMs;
    } catch {
      // Removed between the listing and the read: the next listing drops it.
    }
    const known = this.entries.get(key(file.filePath));
    if (known && known.file.content === file.content) {
      // Saved from the editor: the text ESLint gave is now on disk, nothing to run again.
      known.mtimeMs = mtimeMs;
      known.unsaved = false;
      return;
    }
    this.entries.set(key(file.filePath), { file, mtimeMs });
    this.changed();
  }

  /**
   * Reads the config and the file list again: picks up new files, drops removed ones. An unsaved buffer of a file
   * that is not being linted goes back to what is on disk: the editor may have closed it without saving.
   */
  private relist(linted?: string): void {
    const now = Date.now();
    this.listedAt = now;
    this.checkedAt = now;
    const config = loadConfig(this.root);
    if (JSON.stringify(config) !== JSON.stringify(this.config)) this.changed();
    this.config = config;
    const listed = new Set(listFilesSync(this.root, this.config.ignorePaths));
    for (const [filePath, entry] of this.entries) {
      const relativePath = entry.file.relativePath;
      if (!listed.delete(relativePath)) {
        this.entries.delete(filePath);
        this.changed();
      } else if (entry.unsaved && filePath !== linted) {
        listed.add(relativePath);
      }
    }
    for (const relativePath of listed) this.read(relativePath);
  }

  /** Reads again the files whose modification time moved. The file being linted is left to ESLint. */
  private recheck(linted?: string): void {
    this.checkedAt = Date.now();
    for (const [filePath, entry] of this.entries) {
      if (filePath === linted) continue;
      let mtimeMs: number;
      try {
        mtimeMs = fs.statSync(entry.file.filePath).mtimeMs;
      } catch {
        this.entries.delete(filePath);
        this.changed();
        continue;
      }
      if (mtimeMs !== entry.mtimeMs) this.read(entry.file.relativePath);
    }
  }

  /**
   * Brings the project up to date for a lint of `filePath`, whose text comes from ESLint: in an editor it is the
   * unsaved buffer, which the file on disk does not have yet.
   */
  private sync(filePath: string, text: string): void {
    const now = Date.now();
    if (now - this.listedAt > RELIST_MS || (!this.entries.has(filePath) && now - this.listedAt > RECHECK_MS)) this.relist(filePath);
    else if (now - this.checkedAt > RECHECK_MS) this.recheck(filePath);

    const entry = this.entries.get(filePath);
    if (!entry || entry.file.content === text) return;
    entry.file = parseFile(entry.file.filePath, entry.file.relativePath, text);
    entry.unsaved = true;
    this.changed();
  }

  private context(): AuditContext {
    if (!this.ctx) {
      const files = [...this.entries.values()].map((e) => e.file);
      files.sort((a, b) => (a.relativePath < b.relativePath ? -1 : a.relativePath > b.relativePath ? 1 : 0));
      this.ctx = buildContext(this.root, files, this.config.framework);
    }
    return this.ctx;
  }

  /** The whole audit of the files as they are on disk now. For a caller that is told when files change. */
  audit(): Promise<AuditSummary> {
    if (!this.fresh) {
      this.relist();
      this.recheck();
    }
    this.fresh = false;
    // Kept until a file or the config changes: an event for a file that is not scanned costs no run.
    this.summary ??= runAudit(this.context(), this.config);
    return this.summary;
  }

  violations(rule: Rule, physicalPath: string, text: string): RuleViolation[] {
    const filePath = key(physicalPath);
    this.fresh = false;
    this.sync(filePath, text);
    if (!this.entries.has(filePath)) return [];

    let byFile = this.results.get(rule.id);
    if (!byFile) {
      byFile = new Map();
      const ctx = this.context();
      if (selectRules(ctx, [rule], this.config.ignoreRules).length > 0) {
        // Path overrides set to `off` apply here too. `warn` / `error` are left to the ESLint config's own severity.
        const [result] = applyRuleConfig([runRuleSync(ctx, rule)], this.config, this.root);
        for (const violation of result!.violations) {
          const target = key(path.resolve(this.root, violation.filePath));
          const list = byFile.get(target);
          if (list) list.push(violation);
          else byFile.set(target, [violation]);
        }
      }
      this.results.set(rule.id, byFile);
    }
    return byFile.get(filePath) ?? [];
  }
}

const projects = new Map<string, Project>();
const roots = new Map<string, string>();

/** The nearest folder with a package.json, from the file up to the folder ESLint runs in. */
export function findProjectRoot(filePath: string, cwd: string): string {
  const start = path.dirname(filePath);
  const cached = roots.get(start);
  if (cached) return cached;
  let root = cwd;
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      root = dir;
      break;
    }
    if (dir === cwd || dir === path.dirname(dir)) break;
  }
  roots.set(start, root);
  return root;
}

function projectAt(root: string): Project {
  let project = projects.get(key(root));
  if (!project) {
    project = new Project(root);
    projects.set(key(root), project);
  }
  return project;
}

/** Violations of one rule in one file, given the text ESLint holds for it. */
export function fileViolations(root: string, rule: Rule, filePath: string, text: string): RuleViolation[] {
  return projectAt(root).violations(rule, filePath, text);
}

/**
 * Audits the project again from the files on disk. The first call reads the project, a later one only parses the
 * files that changed since.
 */
export function auditProject(root: string): Promise<AuditSummary> {
  return projectAt(root).audit();
}

/** Forgets every project read so far. For tests. */
export function resetProjects(): void {
  projects.clear();
  roots.clear();
}
