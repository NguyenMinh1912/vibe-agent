import type { ParallelStep, Step, WorkflowSpec } from "./spec-schema";

/**
 * DAG resolution + validation for a parsed workflow spec.
 *
 * Auto-assigns step ids when omitted (`step-<index>`) and fills in the
 * implicit "depends on the previous step" edge when `dependsOn` isn't
 * set. Then expands `parallel` wrappers — their children become first-
 * class DAG nodes sharing the parallel's `dependsOn`, and the parallel
 * itself stays in the resolved list as a "join" node so downstream
 * steps that depend on it wait for every child to terminate.
 *
 * Validation catches duplicate ids, unknown dependsOn references, and
 * dependency cycles. Errors are returned with
 * `path: ["steps", N, ...]` segments aligned with Zod's issue path
 * so the YAML editor can highlight the offending node.
 */

export type ResolvedStep = Step & {
  /** Always populated post-resolve. */
  id: string;
  /** Always populated post-resolve (may be empty for roots). */
  dependsOn: string[];
  /**
   * Only set on parallel wrappers — the resolved ids of the children
   * that the wrapper waits on. The trigger passes these to the host
   * RPC so the parallel strategy knows which steps to join on.
   */
  children?: string[];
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

  // 1. Walk the top-level steps. For each entry:
  //    - Assign an id (default `step-<topIx>`).
  //    - If it's a `parallel`, also create resolved entries for each
  //      child (default child id `<parentId>-c<ix>`).
  //
  //    Effective `dependsOn` is filled in below; we track `rawDependsOn`
  //    (the unresolved YAML value) so the implicit-chain rule can
  //    distinguish "user wrote []" from "user wrote nothing".
  const resolved: ResolvedStep[] = [];
  // Map id → resolved index, for fast lookup during validation.
  const seen = new Map<string, number>();
  // Maps the YAML top-level index → list of resolved indices it owns
  // (the wrapper plus all children, for parallel; just the step
  // itself otherwise). Used by phase 2 to compute implicit-chain
  // edges so steps after a parallel wait for the wrapper, not for
  // one of its children.
  const ownedByTopIx: number[][] = [];
  // YAML path prefix per resolved index, for accurate error paths
  // when a child fails validation.
  const yamlPathByResolvedIx: Array<(string | number)[]> = [];

  for (let topIx = 0; topIx < spec.steps.length; topIx++) {
    const raw = spec.steps[topIx]!;
    const id = raw.id ?? `step-${topIx}`;
    if (seen.has(id)) {
      errors.push({
        path: ["steps", topIx, "id"],
        message: `step id '${id}' is already used by step #${seen.get(id)}`,
      });
    }
    const wrapperResolvedIx = resolved.length;
    seen.set(id, wrapperResolvedIx);
    const wrapper: ResolvedStep = {
      ...raw,
      id,
      dependsOn: raw.dependsOn ?? [],
    } as ResolvedStep;
    resolved.push(wrapper);
    yamlPathByResolvedIx.push(["steps", topIx]);
    const owned = [wrapperResolvedIx];

    if (raw.type === "parallel") {
      const childIds: string[] = [];
      for (let cIx = 0; cIx < raw.steps.length; cIx++) {
        const childRaw = raw.steps[cIx]!;
        const childId = childRaw.id ?? `${id}-c${cIx}`;
        if (seen.has(childId)) {
          errors.push({
            path: ["steps", topIx, "steps", cIx, "id"],
            message: `step id '${childId}' is already used by step #${seen.get(childId)}`,
          });
        }
        const childResolvedIx = resolved.length;
        seen.set(childId, childResolvedIx);
        // Children's dependsOn is "the parallel wrapper's deps" — the
        // wrapper waits on its parents, and its children should run
        // when the wrapper's parents are satisfied. We fill the value
        // in phase 2 after implicit-chain has been computed for the
        // wrapper.
        const child: ResolvedStep = {
          ...childRaw,
          id: childId,
          dependsOn: [],
        } as ResolvedStep;
        resolved.push(child);
        yamlPathByResolvedIx.push(["steps", topIx, "steps", cIx]);
        owned.push(childResolvedIx);
        childIds.push(childId);
      }
      wrapper.children = childIds;
    }

    ownedByTopIx.push(owned);
  }

  // 2. Fill implicit "depends on previous top-level step" edge for
  //    wrappers whose `dependsOn` was undefined (not just `[]`).
  for (let topIx = 0; topIx < spec.steps.length; topIx++) {
    const raw = spec.steps[topIx]!;
    if (raw.dependsOn != null) continue;
    if (topIx === 0) continue;
    const wrapperIx = ownedByTopIx[topIx]![0]!;
    const prevWrapperIx = ownedByTopIx[topIx - 1]![0]!;
    resolved[wrapperIx]!.dependsOn = [resolved[prevWrapperIx]!.id];
  }

  // 2a. Propagate wrappers' final `dependsOn` to their parallel children.
  //     Children run as soon as the wrapper's parents are satisfied;
  //     the wrapper itself is a join node that waits on the children.
  for (let topIx = 0; topIx < spec.steps.length; topIx++) {
    const raw = spec.steps[topIx]!;
    if (raw.type !== "parallel") continue;
    const owned = ownedByTopIx[topIx]!;
    const wrapper = resolved[owned[0]!]!;
    for (let ci = 1; ci < owned.length; ci++) {
      const child = resolved[owned[ci]!]!;
      child.dependsOn = [...wrapper.dependsOn];
    }
  }

  // 2b. For each `condition` step, auto-add this condition step's id
  //     to the `dependsOn` of every step listed in its `then`/`else`.
  //     Users wire which steps are gated by the condition; this saves
  //     them from also having to manually wire the dependency edge.
  //     Idempotent: skip if already declared.
  for (let i = 0; i < resolved.length; i++) {
    const cond = resolved[i]!;
    if (cond.type !== "condition") continue;
    const targets = [...cond.then, ...cond.else];
    for (const tid of targets) {
      const targetIx = seen.get(tid);
      if (targetIx == null) continue;
      const target = resolved[targetIx]!;
      if (!target.dependsOn.includes(cond.id)) {
        target.dependsOn = [...target.dependsOn, cond.id];
      }
    }
  }

  // 2c. Each parallel wrapper depends on its children — the wrapper
  //     is the join point. Wiring the edge here (not at YAML-author
  //     time) keeps the syntax declarative and avoids cycles when
  //     children declare their own dependsOn.
  for (const node of resolved) {
    if (node.type !== "parallel" || !node.children) continue;
    for (const cid of node.children) {
      if (!node.dependsOn.includes(cid)) {
        node.dependsOn = [...node.dependsOn, cid];
      }
    }
  }

  // 3. Validate dependsOn references.
  for (let i = 0; i < resolved.length; i++) {
    const node = resolved[i]!;
    for (let j = 0; j < node.dependsOn.length; j++) {
      const dep = node.dependsOn[j]!;
      if (!seen.has(dep)) {
        errors.push({
          path: [...yamlPathByResolvedIx[i]!, "dependsOn", j],
          message: `step '${node.id}' depends on unknown id '${dep}'`,
        });
      } else if (seen.get(dep) === i) {
        errors.push({
          path: [...yamlPathByResolvedIx[i]!, "dependsOn", j],
          message: `step '${node.id}' cannot depend on itself`,
        });
      }
    }
  }

  // 3a. Validate condition then/else.
  for (let i = 0; i < resolved.length; i++) {
    const node = resolved[i]!;
    if (node.type !== "condition") continue;
    const branches: Array<["then" | "else", string[]]> = [
      ["then", node.then],
      ["else", node.else],
    ];
    for (const [name, ids] of branches) {
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j]!;
        if (!seen.has(id)) {
          errors.push({
            path: [...yamlPathByResolvedIx[i]!, name, j],
            message: `condition '${node.id}' references unknown step id '${id}' in '${name}'`,
          });
        } else if (id === node.id) {
          errors.push({
            path: [...yamlPathByResolvedIx[i]!, name, j],
            message: `condition '${node.id}' cannot reference itself in '${name}'`,
          });
        }
      }
    }
  }

  // 3b. Phase 2 disallows nested `parallel` (single level only).
  //     Zod's discriminated union for `ParallelStepSchema.steps`
  //     already excludes `parallel` and `condition`, but we
  //     double-check defensively.
  for (let i = 0; i < resolved.length; i++) {
    const node = resolved[i]!;
    if (node.type !== "parallel" || !node.children) continue;
    for (let j = 0; j < node.children.length; j++) {
      const childId = node.children[j]!;
      const childIx = seen.get(childId);
      if (childIx == null) continue;
      const child = resolved[childIx]!;
      if (child.type === "parallel" || child.type === "condition") {
        errors.push({
          path: [...yamlPathByResolvedIx[childIx]!, "type"],
          message: `parallel children cannot themselves be '${child.type}'`,
        });
      }
    }
  }

  // 4. Cycle detection via DFS.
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
            path: [...yamlPathByResolvedIx[offending.index]!, "dependsOn"],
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

/**
 * Type predicate exported for callers that walk the resolved spec
 * and want to know whether they're looking at a parallel join node.
 */
export function isParallelWrapper(step: ResolvedStep): step is ResolvedStep & ParallelStep & {
  children: string[];
} {
  return step.type === "parallel" && Array.isArray(step.children);
}
