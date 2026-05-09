"use client";

import {
  ChevronRight,
  GitBranch,
  Loader2,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Save,
  Share2,
  Star,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { TiptapMarkdown } from "./tiptap-markdown";
import { TiptapMarkdownEditor } from "./tiptap-markdown-editor";
import type { DocPage, EditContext } from "./types";

type Props = {
  project: ProjectDTO;
  page: DocPage;
  breadcrumb: DocPage[];
  edit: EditContext | null;
  draft: string | null;
  dirty: boolean;
  saving: boolean;
  /** Bumped by parent on Discard to force the editor to remount. */
  editorVersion: number;
  onDraftChange: (markdown: string) => void;
  onSave: () => void;
  onDiscard: () => void;
  onMenuClick: () => void;
  onTitleSave?: (title: string) => void;
};

export function DocsPageView({
  project,
  page,
  breadcrumb,
  edit,
  draft,
  dirty,
  saving,
  editorVersion,
  onDraftChange,
  onSave,
  onDiscard,
  onMenuClick,
  onTitleSave,
}: Props) {
  const router = useRouter();
  // Worktree mode only allows editing pages that map to a real markdown
  // file. Database mode (no `edit` context) treats every page as a
  // first-class editable document.
  const editing = edit !== null ? page.mdPath !== null : true;
  const renderedContent = editing && draft !== null ? draft : page.content;
  const hasContent = renderedContent.trim().length > 0;

  const [titleInput, setTitleInput] = useState(page.title);
  const titleRef = useRef(page.title);
  useEffect(() => {
    setTitleInput(page.title);
    titleRef.current = page.title;
  }, [page.title]);

  function handleTitleBlur() {
    const trimmed = titleInput.trim();
    if (!trimmed) {
      setTitleInput(titleRef.current);
      return;
    }
    if (trimmed !== titleRef.current) {
      onTitleSave?.(trimmed);
    }
  }

  function handleTitleKeyDown(e: { key: string; preventDefault(): void; currentTarget: HTMLInputElement }) {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    }
    if (e.key === "Escape") {
      setTitleInput(titleRef.current);
      e.currentTarget.blur();
    }
  }

  function exitEditMode() {
    if (
      dirty &&
      !window.confirm("Discard unsaved changes and exit edit mode?")
    ) {
      return;
    }
    router.push(`/docs/${project.key}`);
    router.refresh();
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onMenuClick}
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground"
          >
            {breadcrumb.map((crumb, index) => {
              const isLast = index === breadcrumb.length - 1;
              return (
                <span
                  key={crumb.id}
                  className="flex min-w-0 items-center gap-1"
                >
                  {index > 0 && (
                    <ChevronRight className="size-3.5 shrink-0 opacity-50" />
                  )}
                  <span
                    aria-current={isLast ? "page" : undefined}
                    className={
                      isLast ? "truncate text-foreground" : "truncate"
                    }
                  >
                    {crumb.emoji ? (
                      <span className="mr-1">{crumb.emoji}</span>
                    ) : null}
                    {crumb.title}
                  </span>
                </span>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {edit ? (
            <WorktreeEditActions
              issueKey={edit.issueKey}
              dirty={dirty}
              saving={saving}
              canSave={page.mdPath !== null}
              onSave={onSave}
              onDiscard={onDiscard}
              onExit={exitEditMode}
            />
          ) : (
            <DbEditActions
              dirty={dirty}
              saving={saving}
              onSave={onSave}
              onDiscard={onDiscard}
            />
          )}
        </div>
      </header>

      {edit ? (
        <div className="flex items-center gap-2 border-b border-border/60 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-700 dark:text-amber-400">
          <GitBranch className="size-3.5" />
          <span className="font-medium">Editing in worktree</span>
          <span className="font-mono">{edit.issueKey}</span>
          <span className="truncate text-amber-700/70 dark:text-amber-400/70">
            · {edit.issueTitle}
          </span>
          {page.mdPath === null ? (
            <span className="ml-auto text-amber-700/70 dark:text-amber-400/70">
              This page has no backing markdown file yet.
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex-1 overflow-y-auto">
        <article className="w-full px-4 pb-12 pt-8 sm:px-6">
          {/* When editing, reserve a left gutter on the title too so it
           * aligns with the editor body (which has its own gutter for
           * the Notion-style block hover handle). */}
          <div className={editing ? "pl-11" : undefined}>
            {page.emoji ? (
              <div className="mb-3 text-5xl leading-none">{page.emoji}</div>
            ) : null}

            {!edit ? (
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                onBlur={handleTitleBlur}
                onKeyDown={handleTitleKeyDown}
                placeholder="Untitled"
                className="-mx-1 mb-6 w-full rounded bg-transparent px-1 text-2xl font-bold tracking-tight outline-none placeholder:text-muted-foreground/40 hover:bg-accent/40 focus:bg-accent/40 sm:text-4xl"
              />
            ) : (
              <h1 className="mb-6 text-2xl font-bold tracking-tight sm:text-4xl">
                {page.title}
              </h1>
            )}
          </div>

          {editing ? (
            <TiptapMarkdownEditor
              key={`${page.id}:${editorVersion}`}
              initialMarkdown={draft ?? page.content}
              onChange={onDraftChange}
            />
          ) : hasContent ? (
            <TiptapMarkdown content={renderedContent} />
          ) : (
            <p className="text-sm text-muted-foreground">
              This page has no content yet.
            </p>
          )}
        </article>
      </div>

    </div>
  );
}

function DbEditActions({
  dirty,
  saving,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDiscard}
        disabled={!dirty || saving}
      >
        Discard
      </Button>
      <Button
        size="sm"
        onClick={onSave}
        disabled={!dirty || saving}
        className="gap-1.5"
      >
        {saving ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Save className="size-3.5" />
        )}
        Save
      </Button>
      <Button variant="ghost" size="sm" className="hidden gap-1.5 sm:flex">
        <Share2 className="size-3.5" />
        Share
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Comments"
        className="size-8 p-0"
      >
        <MessageSquare className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Favorite"
        className="hidden size-8 p-0 sm:flex"
      >
        <Star className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="More"
        className="size-8 p-0"
      >
        <MoreHorizontal className="size-4" />
      </Button>
    </>
  );
}

function WorktreeEditActions({
  issueKey,
  dirty,
  saving,
  canSave,
  onSave,
  onDiscard,
  onExit,
}: {
  issueKey: string;
  dirty: boolean;
  saving: boolean;
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onExit: () => void;
}) {
  return (
    <>
      <span className="hidden items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-2 py-1 font-mono text-[11px] text-muted-foreground sm:flex">
        <GitBranch className="size-3" />
        {issueKey}
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDiscard}
        disabled={!dirty || saving}
      >
        Discard
      </Button>
      <Button
        size="sm"
        onClick={onSave}
        disabled={!dirty || saving || !canSave}
        className="gap-1.5"
      >
        {saving ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Save className="size-3.5" />
        )}
        Save
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Exit edit mode"
        className="size-8 p-0"
        onClick={onExit}
      >
        <X className="size-4" />
      </Button>
    </>
  );
}
