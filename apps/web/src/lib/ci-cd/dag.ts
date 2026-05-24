import type { Step, WorkflowSpec } from "./spec-schema";

/**
 * DAG resolution + validation for a parsed workflow spec.
 *
 * Auto-assigns step ids when omitted (`step-<index>`) and fills in the
 * implicit "depends on the previous step" edge when `dependsOn` isn't
 * set. Then validates: id uniqueness, dependsOn references known ids,
 * the dependency graph has no cycles.
 *
 * Errors are returned with `path: ["steps", N, ...]` segments that
 * line up with Zod's issue path shape, so the YAML editor can highlight
 * the offending node.
 */

export type ResolvedStep = Step & {
  /** Always populated post-resolve. */
  id: string;
  /** Always populated post-resolve (may be empty for roots). */
  dependsOn: string[];
};

export type ResolvedWorkflow = Omit<WorkflowSpec, "steps"> & {
  steps: ResolvedStep[];
};

export type DagError = {
  path: (string | number)[];
  message: string;
};

export type DagResult =
  | { ok: true; workflow: ResolvedWorkflow }
  | { ok: false; errors: DagError[] };

export function resolveWorkflowDag(spec: WorkflowSpec): DagResult {
  const errors: DagError[] = [];

  // 1. Assign ids + collect them in YAML order so duplicate detection
  //    reports the second occurrence, not the first.
  const seen = new Map<string, number>();
  const resolved: ResolvedStep[] = spec.steps.map((step, index) => {
    const id = step.id ?? `step-${index}`;
    const prior = seen.get(id);
    if (prior != null) {
      errors.push({
        path: ["steps", index, "id"],
        message: `step id '${id}' is already used by step #${prior}`,
      });
    } else {
      seen.set(id, index);
    }
    return { ...step, id, dependsOn: step.dependsOn ?? [] } as ResolvedStep;
  });

  // 2. Fill in implicit "depends on previous" edge for steps that didn't
  //    declare `dependsOn`. Done in a second pass so prior steps have
  //    their ids assigned.
  for (let i = 0; i < spec.steps.length; i++) {
    const raw = spec.steps[i]!;
    if (raw.dependsOn != null) continue;
    if (i === 0) continue;
    resolved[i]!.dependsOn = [resolved[i - 1]!.id];
  }

  // 3. Validate dependsOn references. Each must point to a previously
  //    declared id (or any declared id; we don't strictly require
  //    forward-only, but cycle detection in step 4 catches violations).
  for (let i = 0; i < resolved.length; i++) {
    const node = resolved[i]!;
    for (let j = 0; j < node.dependsOn.length; j++) {
      const dep = node.dependsOn[j]!;
      if (!seen.has(dep)) {
        errors.push({
          path: ["steps", i, "dependsOn", j],
          message: `step '${node.id}' depends on unknown id '${dep}'`,
        });
      } else if (seen.get(dep) === i) {
        errors.push({
          path: ["steps", i, "dependsOn", j],
          message: `step '${node.id}' cannot depend on itself`,
        });
      }
    }
  }

  // 4. Cycle detection via DFS. We track per-node colour: white = not
  //    visited, grey = on the current stack, black = fully processed.
  //    A grey-on-grey hit = cycle.
  const colour = new Map<string, "white" | "grey" | "black">();
  for (const n of resolved) colour.set(n.id, "white");
  const byId = new Map<string, { node: ResolvedStep; index: number }>();
  resolved.forEach((n, ix) => byId.set(n.id, { node: n, index: ix }));

  const cycleSeen = new Set<string>();
  function dfs(id: string, stack: string[]): boolean {
    if (colour.get(id) === "grey") {
      const start = stack.indexOf(id);
      const path = [...stack.slice(start), id];
      const key = [...path].sort().join(">");
      if (!cycleSeen.has(key)) {
        cycleSeen.add(key);
        const offending = byId.get(id);
        if (offending) {
          errors.push({
            path: ["steps", offending.index, "dependsOn"],
            message: `dependency cycle: ${path.join(" → ")}`,
          });
        }
      }
      return true;
    }
    if (colour.get(id) === "black") return false;
    colour.set(id, "grey");
    stack.push(id);
    const node = byId.get(id);
    if (node) {
      for (const dep of node.node.dependsOn) {
        if (byId.has(dep)) dfs(dep, stack);
      }
    }
    stack.pop();
    colour.set(id, "black");
    return false;
  }
  for (const n of resolved) {
    if (colour.get(n.id) === "white") dfs(n.id, []);
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, workflow: { ...spec, steps: resolved } };
}
