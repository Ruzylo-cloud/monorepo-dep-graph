/**
 * monorepo-dep-graph
 * Build an internal dependency graph from workspace package.json objects:
 * topological build order, cycle detection, affected-package analysis,
 * and DOT export for graphviz. Zero runtime dependencies.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface PackageJsonLike {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface WorkspacePackage {
  /** Directory path for this package, used only for diagnostics/DOT labels. */
  path: string;
  pkg: PackageJsonLike;
}

/**
 * Read package.json from each directory in `dirs` via fs (no glob
 * dependency — supply the explicit list of workspace directories, e.g.
 * from a workspaces config you've already resolved).
 */
export function readWorkspacePackages(dirs: string[]): WorkspacePackage[] {
  return dirs.map((dir) => {
    const raw = readFileSync(join(dir, "package.json"), "utf8");
    const pkg = JSON.parse(raw) as PackageJsonLike;
    return { path: dir, pkg };
  });
}

export interface DependencyGraph {
  /** package name -> set of internal workspace package names it depends on. */
  edges: Map<string, Set<string>>;
  /** package name -> its WorkspacePackage. */
  packages: Map<string, WorkspacePackage>;
}

/**
 * Build the internal-only dependency graph: edges point from a package to
 * the *other workspace packages* it depends on (external npm deps are
 * ignored — this graph is workspace-internal by design).
 */
export function buildGraph(workspacePackages: WorkspacePackage[]): DependencyGraph {
  const packages = new Map<string, WorkspacePackage>();
  for (const wp of workspacePackages) packages.set(wp.pkg.name, wp);

  const edges = new Map<string, Set<string>>();
  for (const wp of workspacePackages) {
    const deps = new Set<string>([
      ...Object.keys(wp.pkg.dependencies ?? {}),
      ...Object.keys(wp.pkg.devDependencies ?? {}),
      ...Object.keys(wp.pkg.peerDependencies ?? {}),
    ]);
    const internalDeps = new Set<string>();
    for (const dep of deps) {
      if (packages.has(dep)) internalDeps.add(dep);
    }
    edges.set(wp.pkg.name, internalDeps);
  }

  return { edges, packages };
}

export interface CycleError {
  /** The cycle as a sequence of package names, first === last. */
  cycle: string[];
}

export interface TopoResult {
  /** Build order, dependencies before dependents. Empty if a cycle exists. */
  order: string[];
  cycle: CycleError | null;
}

/**
 * Compute a topological build order (dependencies first). If a cycle
 * exists, `order` is empty and `cycle` names the offending path.
 */
export function topologicalOrder(graph: DependencyGraph): TopoResult {
  const visited = new Set<string>();
  const inStack = new Set<string>();
  const stackPath: string[] = [];
  const order: string[] = [];
  let foundCycle: CycleError | null = null;

  function visit(name: string): boolean {
    if (foundCycle) return false;
    if (inStack.has(name)) {
      const cycleStart = stackPath.indexOf(name);
      foundCycle = { cycle: [...stackPath.slice(cycleStart), name] };
      return false;
    }
    if (visited.has(name)) return true;

    inStack.add(name);
    stackPath.push(name);

    const deps = graph.edges.get(name) ?? new Set<string>();
    for (const dep of deps) {
      if (!visit(dep)) return false;
    }

    stackPath.pop();
    inStack.delete(name);
    visited.add(name);
    order.push(name);
    return true;
  }

  for (const name of graph.packages.keys()) {
    if (!visit(name)) break;
  }

  return { order: foundCycle ? [] : order, cycle: foundCycle };
}

/**
 * Given a changed package name, return the set of packages downstream of
 * it (packages that depend on it, directly or transitively).
 */
export function affected(graph: DependencyGraph, changedPackage: string): Set<string> {
  // Build reverse edges: dependent -> [things it depends on] becomes
  // dependency -> [things that depend on it].
  const reverse = new Map<string, Set<string>>();
  for (const [name, deps] of graph.edges) {
    for (const dep of deps) {
      if (!reverse.has(dep)) reverse.set(dep, new Set());
      reverse.get(dep)!.add(name);
    }
  }

  const result = new Set<string>();
  const queue = [changedPackage];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const dependents = reverse.get(current) ?? new Set<string>();
    for (const dependent of dependents) {
      if (!result.has(dependent)) {
        result.add(dependent);
        queue.push(dependent);
      }
    }
  }
  return result;
}

/** Export the graph in DOT format for graphviz. */
export function toDot(graph: DependencyGraph, name = "monorepo"): string {
  const lines: string[] = [`digraph ${name} {`];
  for (const pkgName of graph.packages.keys()) {
    lines.push(`  "${pkgName}";`);
  }
  for (const [pkgName, deps] of graph.edges) {
    for (const dep of deps) {
      lines.push(`  "${pkgName}" -> "${dep}";`);
    }
  }
  lines.push("}");
  return lines.join("\n");
}
