"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { GripVertical, Plus } from "lucide-react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";

type Props = {
  editor: Editor | null;
  /** The relatively-positioned wrapper the handle is rendered into. */
  containerRef: RefObject<HTMLDivElement | null>;
};

type Hover = {
  pos: number;
  top: number;
};

/**
 * Notion-style block gutter. On hover anywhere over the editor body,
 * resolves the top-level block under the cursor and renders a
 * `+` (insert paragraph after) and `⋮⋮` (drag-to-reorder) at its left edge.
 *
 * The drag handle drives ProseMirror's native node-drag flow so the user
 * can drop the block at any other valid position in the document.
 */
export function BlockHandle({ editor, containerRef }: Props) {
  const [hover, setHover] = useState<Hover | null>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const lastPosRef = useRef<number | null>(null);

  useEffect(() => {
    if (!editor || !containerRef.current) return;
    const container = containerRef.current;

    let raf = 0;

    const update = (clientX: number, clientY: number) => {
      const view = editor.view;
      if (!view || view.isDestroyed) return;

      // Find the editor body within the container.
      const editorEl = container.querySelector<HTMLElement>(".rte-content");
      if (!editorEl) return;
      const editorRect = editorEl.getBoundingClientRect();

      // Probe near the left edge of the editor so cursors hovering in
      // the gutter still resolve to the block on that line.
      const probeX = Math.min(
        Math.max(clientX, editorRect.left + 4),
        editorRect.right - 4,
      );
      const coords = view.posAtCoords({ left: probeX, top: clientY });
      if (!coords) return;

      // Walk up to the top-level block (depth 1).
      const $pos = view.state.doc.resolve(coords.pos);
      if ($pos.depth < 1) return;
      const blockPos = $pos.before(1);
      if (lastPosRef.current === blockPos) return;
      lastPosRef.current = blockPos;

      const dom = view.nodeDOM(blockPos);
      if (!(dom instanceof HTMLElement)) return;

      const blockRect = dom.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      setHover({
        pos: blockPos,
        top: blockRect.top - containerRect.top,
      });
    };

    const onMouseMove = (e: MouseEvent) => {
      // Stay put while the cursor is over the handle itself.
      if (
        handleRef.current &&
        e.target instanceof Node &&
        handleRef.current.contains(e.target)
      ) {
        return;
      }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => update(e.clientX, e.clientY));
    };

    const onMouseLeave = (e: MouseEvent) => {
      // Don't hide while the cursor moves to the handle (which sits in
      // the gutter, technically outside `container`'s padding).
      const next = e.relatedTarget;
      if (
        next instanceof Node &&
        handleRef.current?.contains(next as Node)
      ) {
        return;
      }
      lastPosRef.current = null;
      setHover(null);
    };

    container.addEventListener("mousemove", onMouseMove);
    container.addEventListener("mouseleave", onMouseLeave);
    return () => {
      cancelAnimationFrame(raf);
      container.removeEventListener("mousemove", onMouseMove);
      container.removeEventListener("mouseleave", onMouseLeave);
    };
  }, [editor, containerRef]);

  if (!editor || !hover) return null;

  const handleAdd = () => {
    const node = editor.state.doc.nodeAt(hover.pos);
    if (!node) return;
    const after = hover.pos + node.nodeSize;
    editor
      .chain()
      .focus()
      .insertContentAt(after, { type: "paragraph" })
      .setTextSelection(after + 1)
      .run();
  };

  const handleDragStart = (e: React.DragEvent<HTMLButtonElement>) => {
    const view = editor.view;
    const nodeSelection = NodeSelection.create(view.state.doc, hover.pos);
    view.dispatch(view.state.tr.setSelection(nodeSelection));

    const slice = view.state.selection.content();
    const { dom, text } = view.serializeForClipboard(slice);
    e.dataTransfer.clearData();
    e.dataTransfer.setData("text/html", dom.innerHTML);
    e.dataTransfer.setData("text/plain", text);
    e.dataTransfer.effectAllowed = "move";

    // Use the resolved block DOM as the drag image so the user sees the
    // node they're moving instead of the gutter button.
    const blockDom = view.nodeDOM(hover.pos);
    if (blockDom instanceof HTMLElement) {
      const rect = blockDom.getBoundingClientRect();
      e.dataTransfer.setDragImage(
        blockDom,
        Math.max(0, e.clientX - rect.left),
        Math.max(0, e.clientY - rect.top),
      );
    }

    // Hand ProseMirror the slice + the source NodeSelection so the drop
    // handler does a position-stable `node.replace(tr)` instead of
    // `tr.deleteSelection()`, which would otherwise depend on the
    // selection still pointing at the source at drop time.
    Object.assign(view, {
      dragging: { slice, move: true, node: nodeSelection },
    });
  };

  const handleDragEnd = () => {
    Object.assign(editor.view, { dragging: null });
  };

  return (
    <div
      ref={handleRef}
      className="rte-block-handle"
      style={{ top: hover.top }}
      contentEditable={false}
    >
      <button
        type="button"
        className="rte-block-handle-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleAdd}
        aria-label="Insert block below"
        title="Click to insert a block below"
      >
        <Plus className="size-3.5" />
      </button>
      <button
        type="button"
        draggable
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        className="rte-block-handle-btn rte-block-handle-grip"
        aria-label="Drag to reorder block"
        title="Drag to reorder"
      >
        <GripVertical className="size-3.5" />
      </button>
    </div>
  );
}
