"use client";

import { useSyncExternalStore } from "react";

import { listIssueTypesRequest } from "@/lib/api-client";
import type { IssueTypeDTO } from "@/lib/validations/issue-type-schema";

// Shared cache so all issue rows for the same project share one fetch.
const cache = new Map<string, IssueTypeDTO[]>();
const pending = new Map<string, Promise<IssueTypeDTO[]>>();
const listeners = new Map<string, Set<() => void>>();

const EMPTY: IssueTypeDTO[] = [];

function notify(projectId: string) {
  listeners.get(projectId)?.forEach((cb) => cb());
}

function load(projectId: string): Promise<IssueTypeDTO[]> {
  const existing = pending.get(projectId);
  if (existing) return existing;
  const p = listIssueTypesRequest(projectId)
    .then((types) => {
      cache.set(projectId, types);
      notify(projectId);
      return types;
    })
    .finally(() => {
      pending.delete(projectId);
    });
  pending.set(projectId, p);
  return p;
}

function subscribe(projectId: string, cb: () => void): () => void {
  let set = listeners.get(projectId);
  if (!set) {
    set = new Set();
    listeners.set(projectId, set);
  }
  set.add(cb);
  if (!cache.has(projectId) && !pending.has(projectId)) {
    void load(projectId);
  }
  return () => {
    set?.delete(cb);
  };
}

export function useProjectIssueTypes(
  projectId: string | undefined,
): IssueTypeDTO[] {
  return useSyncExternalStore(
    (onChange) => {
      if (!projectId) return () => {};
      return subscribe(projectId, onChange);
    },
    () => (projectId ? (cache.get(projectId) ?? EMPTY) : EMPTY),
    () => EMPTY,
  );
}

export function findIssueType(
  types: IssueTypeDTO[],
  typeId: string | null,
): IssueTypeDTO | null {
  if (!typeId) return null;
  return types.find((t) => t.id === typeId) ?? null;
}
