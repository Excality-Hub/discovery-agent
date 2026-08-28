/**
 * Reachability and liveness (spec §3.3).
 *
 * A map that does not distinguish live code from a 2019 module nobody deleted
 * is not worth showing a client — liveness must be computed here and carried
 * through to the output artifacts, not just the index.
 */
import type { Edge, Entrypoint, Module } from "./schema.js";

export function computeReachable(modules: Module[], edges: Edge[], entrypoints: Entrypoint[]): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.from_module) ?? [];
    list.push(edge.to_module);
    adjacency.set(edge.from_module, list);
  }

  const knownIds = new Set(modules.map((m) => m.id));
  const start = new Set(entrypoints.map((ep) => ep.module_id).filter((id) => knownIds.has(id)));

  const visited = new Set(start);
  const queue = [...start];

  while (queue.length) {
    const current = queue.shift()!;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!visited.has(neighbor) && knownIds.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }

  return visited;
}

/** Mutates `modules` in place, setting `.liveness`. */
export function assignLiveness(
  modules: Module[],
  edges: Edge[],
  entrypoints: Entrypoint[],
  graphComplete = true,
): void {
  const reachable = computeReachable(modules, edges, entrypoints);

  for (const module of modules) {
    if (!graphComplete) {
      module.liveness = "unknown";
      continue;
    }
    const isReachable = reachable.has(module.id);
    const hasRecentCommits = module.commits_12mo > 0;
    if (isReachable && hasRecentCommits) module.liveness = "live";
    else if (isReachable && !hasRecentCommits) module.liveness = "dormant";
    else if (!isReachable) module.liveness = "probably_dead";
    else module.liveness = "unknown";
  }
}
