"use client";

import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import { memo, useMemo, useState } from "react";

import { cn } from "@/lib/utils";
import type { SessionDiffFileDTO } from "@/lib/validations/session-schema";

type Props = {
  files: SessionDiffFileDTO[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
};

type FileNode = {
  kind: "file";
  name: string;
  path: string;
  file: SessionDiffFileDTO;
};
type DirNode = {
  kind: "dir";
  name: string;
  path: string;
  children: TreeNode[];
};
type TreeNode = FileNode | DirNode;

function buildTree(files: SessionDiffFileDTO[]): TreeNode[] {
  const root: DirNode = { kind: "dir", name: "", path: "", children: [] };
  for (const file of files) {
    const segments = file.path.split("/");
    let cursor: DirNode = root;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const seg = segments[i];
      const dirPath = segments.slice(0, i + 1).join("/");
      let next = cursor.children.find(
        (n): n is DirNode => n.kind === "dir" && n.name === seg,
      );
      if (!next) {
        next = { kind: "dir", name: seg, path: dirPath, children: [] };
        cursor.children.push(next);
      }
      cursor = next;
    }
    const fileName = segments[segments.length - 1];
    cursor.children.push({
      kind: "file",
      name: fileName,
      path: file.path,
      file,
    });
  }
  // Collapse single-child directory chains for compactness, then sort
  // dirs-before-files within each level.
  function collapse(node: DirNode): DirNode {
    const compact: DirNode = { ...node, children: [] };
    for (const child of node.children) {
      if (child.kind !== "dir") {
        compact.children.push(child);
        continue;
      }
      let merged = collapse(child);
      while (
        merged.children.length === 1 &&
        merged.children[0].kind === "dir"
      ) {
        const only = merged.children[0];
        merged = {
          ...only,
          name: `${merged.name}/${only.name}`,
        };
      }
      compact.children.push(merged);
    }
    compact.children.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return compact;
  }
  return collapse(root).children;
}

function FileTreeImpl({ files, selectedPath, onSelect }: Props) {
  const tree = useMemo(() => buildTree(files), [files]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  function toggle(path: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  if (files.length === 0) {
    return (
      <div className="px-3 py-4 text-xs text-muted-foreground">
        No changes yet.
      </div>
    );
  }

  return (
    <div className="py-1 text-sm">
      {tree.map((node) => (
        <TreeNodeRow
          key={node.path}
          node={node}
          depth={0}
          collapsed={collapsed}
          selectedPath={selectedPath}
          onToggle={toggle}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

export const FileTree = memo(FileTreeImpl);

function TreeNodeRow({
  node,
  depth,
  collapsed,
  selectedPath,
  onToggle,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  collapsed: Set<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  if (node.kind === "dir") {
    const isCollapsed = collapsed.has(node.path);
    return (
      <div>
        <button
          type="button"
          onClick={() => onToggle(node.path)}
          className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-foreground/80 hover:bg-accent/50"
          style={{ paddingLeft: depth * 12 + 4 }}
        >
          {isCollapsed ? (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-xs">{node.name}</span>
        </button>
        {!isCollapsed
          ? node.children.map((child) => (
              <TreeNodeRow
                key={child.path}
                node={child}
                depth={depth + 1}
                collapsed={collapsed}
                selectedPath={selectedPath}
                onToggle={onToggle}
                onSelect={onSelect}
              />
            ))
          : null}
      </div>
    );
  }

  const file = node.file;
  const isSelected = selectedPath === file.path;
  return (
    <button
      type="button"
      onClick={() => onSelect(file.path)}
      className={cn(
        "flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-xs",
        isSelected ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
      )}
      style={{ paddingLeft: depth * 12 + 18 }}
      title={file.path}
    >
      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{node.name}</span>
      <span className="shrink-0 font-mono text-[10px] tabular-nums">
        <span className="text-[color:var(--success)]">+{file.additions}</span>
        <span className="ml-1 text-destructive">−{file.deletions}</span>
      </span>
    </button>
  );
}
