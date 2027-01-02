import * as fsSync from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { findRepoRoot } from './repo-root';
import { stripGuard } from './skill-guard';
import { SKILL_FOLDERS, loadSkills, packPath } from './skill-pack';

/** The folder holds the toolbox's skills, as sources or as the pack. */
const holdsSkills = (root: string) =>
  fsSync.existsSync(path.join(root, '.ai', 'skills')) ||
  fsSync.existsSync(packPath(root));

/**
 * FileSystemService handles all directory traversal and skill file discovery logic.
 */
export class FileSystemService {
  private repoSkillsDir: string;
  private repoWorkflowsDir: string;
  private repoPmSkillsDir: string;
  private repoPmWorkflowsDir: string;
  private repoHrSkillsDir: string;
  private repoHrWorkflowsDir: string;
  /** Root of the caller's project (not the tech-lead-stack repo itself). Null when cwd IS the tech-lead-stack. */
  private clientProjectRoot: string | null;
  private repoRoot: string;
  private repoPoliciesDir: string;
  private policyCache: Map<string, string> = new Map();
  private graph: unknown = null;
  private toolboxGraph: unknown = null;

  constructor(repoRoot: string, clientProjectRoot: string | null = null) {
    let resolvedRoot = repoRoot;
    // Self-healing: if the provided repoRoot does not contain .ai/skills, resolve via findRepoRoot
    if (!holdsSkills(resolvedRoot)) {
      const discoveredRoot = findRepoRoot(resolvedRoot);
      if (holdsSkills(discoveredRoot)) {
        resolvedRoot = discoveredRoot;
      } else {
        console.error(
          `[FileSystemService] Warning: Skills directory not found in ${path.join(resolvedRoot, '.ai', 'skills')} or fallback ${path.join(discoveredRoot, '.ai', 'skills')}`
        );
      }
    }

    this.repoRoot = resolvedRoot;
    this.repoSkillsDir = path.join(resolvedRoot, '.ai', 'skills');
    this.repoWorkflowsDir = path.join(resolvedRoot, '.agents', 'workflows');
    this.repoPmSkillsDir = path.join(resolvedRoot, '.ai', 'pm-skills');
    this.repoPmWorkflowsDir = path.join(
      resolvedRoot,
      '.agents',
      'pm-workflows'
    );
    this.repoHrSkillsDir = path.join(resolvedRoot, '.ai', 'hr-skills');
    this.repoHrWorkflowsDir = path.join(
      resolvedRoot,
      '.agents',
      'hr-workflows'
    );
    this.repoPoliciesDir = path.join(resolvedRoot, '.ai', 'policies');
    this.clientProjectRoot = clientProjectRoot;
  }

  /**
   * The toolbox's own skills in `dir`, or null when `dir` is not one of its
   * skill folders. They come from the pack (npm) or, in a clone, from the list
   * built in memory from the sources: one path for both installs.
   */
  private async toolboxSkills(dir: string) {
    const folder = path.relative(path.join(this.repoRoot, '.ai'), dir);
    if (!SKILL_FOLDERS.includes(folder)) return null;
    return (await loadSkills(this.repoRoot)).filter((s) => s.folder === folder);
  }

  /** Updates the resolved client project root after async discovery at startup. */
  setClientProjectRoot(root: string | null): void {
    this.clientProjectRoot = root;
    // A policy may have been read from the previous project root. Do not let
    // that cached copy hide the new project's override (or its absence).
    this.policyCache.clear();
    this.graph = null;
  }

  /** The tech-lead-stack checkout root, after constructor self-healing. */
  getRepoRoot(): string {
    return this.repoRoot;
  }

  private async readGraph(root: string): Promise<any> {
    try {
      const p = path.join(root, '.ai', 'skills.graph.json');
      return JSON.parse(await fs.readFile(p, 'utf-8'));
    } catch {
      return null;
    }
  }

  /** The project's own skill graph where it has one, else the toolbox's. */
  async loadGraph(): Promise<any> {
    if (!this.graph && this.clientProjectRoot)
      this.graph = await this.readGraph(this.clientProjectRoot);
    return this.graph ?? this.loadToolboxGraph();
  }

  /**
   * Select the graph by the skill's origin, not by whichever graph happens to
   * be loaded first. A project graph describes project skills; a toolbox skill
   * always uses the toolbox graph, even when both graphs contain the same name.
   */
  async loadGraphForSkill(fromToolbox: boolean): Promise<any> {
    return fromToolbox ? this.loadToolboxGraph() : this.loadGraph();
  }

  /**
   * The toolbox's own skill graph, whatever the project holds. A failed read is
   * not kept: an empty graph leaves the guards nothing to check.
   */
  async loadToolboxGraph(): Promise<any> {
    const graph = this.toolboxGraph ?? (await this.readGraph(this.repoRoot));
    if (graph) this.toolboxGraph = graph;
    return graph ?? { nodes: [], edges: [], artifactFlow: [] };
  }

  /**
   * Recursively finds the project root by looking for package.json.
   * Ignores the tech-lead-stack repository itself to ensure proper context discovery.
   */
  async findProjectRoot(startDir: string): Promise<string | null> {
    let current = startDir;
    while (current !== path.parse(current).root) {
      try {
        const pkgPath = path.join(current, 'package.json');
        await fs.access(pkgPath);
        const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf-8'));

        // Ignore the tech-lead-stack itself unless we are explicitly testing it
        if (pkg.name && !pkg.name.includes('tech-lead-stack')) {
          return current;
        }
      } catch {
        // Continue searching up
      }
      current = path.dirname(current);
    }
    return null;
  }

  /**
   * Reads a specific skill or workflow file content. `fromToolbox`: the
   * toolbox ships it; otherwise it is the project's own.
   */
  async readSkill(
    safeName: string,
    type: 'skill' | 'workflow' = 'skill'
  ): Promise<{ content: string; path: string; fromToolbox: boolean } | null> {
    const repoDir =
      type === 'skill' ? this.repoSkillsDir : this.repoWorkflowsDir;
    const repoPmDir =
      type === 'skill' ? this.repoPmSkillsDir : this.repoPmWorkflowsDir;
    const repoHrDir =
      type === 'skill' ? this.repoHrSkillsDir : this.repoHrWorkflowsDir;

    // Only include local dir when we have a resolved client project root
    let localDir = null;
    let localPmDir = null;
    let localHrDir = null;
    if (this.clientProjectRoot) {
      localDir = path.join(
        this.clientProjectRoot,
        type === 'skill'
          ? path.join('.ai', 'skills')
          : path.join('.agents', 'workflows')
      );
      localPmDir = path.join(
        this.clientProjectRoot,
        type === 'skill'
          ? path.join('.ai', 'pm-skills')
          : path.join('.agents', 'pm-workflows')
      );
      localHrDir = path.join(
        this.clientProjectRoot,
        type === 'skill'
          ? path.join('.ai', 'hr-skills')
          : path.join('.agents', 'hr-workflows')
      );
    }

    const toolboxDirs = [repoDir, repoPmDir, repoHrDir];
    const searchDirs = [
      ...toolboxDirs,
      ...(localDir ? [localDir, localPmDir!, localHrDir!] : []),
    ];

    for (const dir of searchDirs) {
      const fullPath = path.join(dir, `${safeName}.md`);
      try {
        const own = await this.toolboxSkills(dir);
        const packed = own?.find((s) => s.name === safeName);
        if (own && !packed) continue;
        const content =
          packed?.text ?? stripGuard(await fs.readFile(fullPath, 'utf-8'));
        const fromToolbox = toolboxDirs.includes(dir);
        return { content, path: fullPath, fromToolbox };
      } catch {
        // Continue to fallback
      }
    }
    return null;
  }

  /**
   * Reads a maintainer skill (`.ai/maintainer/skills`) by its exact name. Only
   * a clone of the toolbox has that folder; it is never listed or shipped.
   */
  async readMaintainerSkill(
    safeName: string
  ): Promise<{ content: string; path: string; fromToolbox: true } | null> {
    const fullPath = path.join(
      this.repoRoot,
      '.ai',
      'maintainer',
      'skills',
      `${safeName}.md`
    );
    try {
      const content = await fs.readFile(fullPath, 'utf-8');
      return { content, path: fullPath, fromToolbox: true };
    } catch {
      return null;
    }
  }

  /**
   * Reads a specific policy file content. Uses a cache.
   */
  async readPolicy(name: string): Promise<string | null> {
    if (this.policyCache.has(name)) {
      return this.policyCache.get(name)!;
    }

    const searchDirs = [];
    if (this.clientProjectRoot) {
      searchDirs.push(path.join(this.clientProjectRoot, '.ai', 'policies'));
    }
    searchDirs.push(this.repoPoliciesDir);

    for (const dir of searchDirs) {
      const fullPath = path.join(dir, `${name}.md`);
      try {
        const content = await fs.readFile(fullPath, 'utf-8');
        this.policyCache.set(name, content);
        return content;
      } catch {
        // Continue to fallback
      }
    }
    return null;
  }

  /**
   * Given an array of policy names (from skill frontmatter), resolves and
   * concatenates their contents. Client policies are read before toolbox
   * policies, so a client copy overrides a toolbox copy of the same name.
   *
   * `strict` defaults to true: a missing policy is an explicit load error,
   * rather than a skill being served without rules it declared. Set
   * `strict: false` only for a caller that deliberately wants warning-only
   * compatibility behavior.
   */
  async resolvePolicies(
    policyNames: string[] | undefined,
    options: { strict?: boolean } = {}
  ): Promise<string> {
    if (
      !policyNames ||
      !Array.isArray(policyNames) ||
      policyNames.length === 0
    ) {
      return '';
    }

    const uniquePolicies = [...new Set(policyNames)];
    const contents: string[] = [];
    const missing: string[] = [];

    for (const name of uniquePolicies) {
      const text = await this.readPolicy(name);
      if (text) {
        contents.push(text.trim());
      } else {
        missing.push(name);
      }
    }

    if (missing.length > 0) {
      const message = `Policy${missing.length === 1 ? '' : 's'} not found: ${missing
        .map((name) => `'${name}'`)
        .join(', ')}.`;
      if (options.strict !== false) throw new Error(message);
      console.error(`[FileSystemService] Warning: ${message}`);
    }

    return contents.join('\n\n');
  }

  /**
   * Reads an arbitrary file from the project root.
   */
  async readFile(relativePath: string): Promise<string> {
    const fullPath = path.join(process.cwd(), relativePath);
    return await fs.readFile(fullPath, 'utf-8');
  }

  /**
   * Get all directory search paths for skill discovery.
   */
  getSearchDirs(): string[] {
    const dirs: string[] = [];
    if (this.clientProjectRoot) {
      dirs.push(
        path.join(this.clientProjectRoot, '.ai', 'skills'),
        path.join(this.clientProjectRoot, '.agents', 'workflows'),
        path.join(this.clientProjectRoot, '.ai', 'pm-skills'),
        path.join(this.clientProjectRoot, '.agents', 'pm-workflows'),
        path.join(this.clientProjectRoot, '.ai', 'hr-skills'),
        path.join(this.clientProjectRoot, '.agents', 'hr-workflows')
      );
    }
    dirs.push(
      this.repoSkillsDir,
      this.repoWorkflowsDir,
      this.repoPmSkillsDir,
      this.repoPmWorkflowsDir,
      this.repoHrSkillsDir,
      this.repoHrWorkflowsDir
    );
    return dirs;
  }
}
