"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiClientError,
  createCommentRequest,
  deleteCommentRequest,
  listCommentsRequest,
  updateCommentRequest,
} from "@/lib/api-client";
import type {
  CommentDTO,
  CreateCommentInput,
  UpdateCommentInput,
} from "@/lib/validations/comment-schema";

type State = {
  comments: CommentDTO[];
  loading: boolean;
  error: string | null;
};

export function useComments(issueId: string) {
  const [state, setState] = useState<State>({
    comments: [],
    loading: true,
    error: null,
  });
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refetch = useCallback(async () => {
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const comments = await listCommentsRequest(issueId);
      if (ctl.signal.aborted) return;
      setState({ comments, loading: false, error: null });
    } catch (err) {
      if (ctl.signal.aborted) return;
      setState({
        comments: [],
        loading: false,
        error: err instanceof ApiClientError ? err.message : "Failed to load",
      });
    }
  }, [issueId]);

  useEffect(() => {
    void refetch();
    return () => abortRef.current?.abort();
  }, [refetch]);

  const create = useCallback(
    async (input: CreateCommentInput) => {
      setBusy(true);
      setState((s) => ({ ...s, error: null }));
      try {
        const comment = await createCommentRequest(issueId, input);
        setState((s) => ({ ...s, comments: [...s.comments, comment] }));
        return comment;
      } catch (err) {
        setState((s) => ({
          ...s,
          error:
            err instanceof ApiClientError ? err.message : "Failed to comment",
        }));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [issueId],
  );

  const edit = useCallback(
    async (commentId: string, input: UpdateCommentInput) => {
      setBusy(true);
      try {
        const updated = await updateCommentRequest(commentId, input);
        setState((s) => ({
          ...s,
          comments: s.comments.map((c) => (c.id === commentId ? updated : c)),
        }));
        return true;
      } catch (err) {
        setState((s) => ({
          ...s,
          error: err instanceof ApiClientError ? err.message : "Failed to edit",
        }));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const remove = useCallback(async (commentId: string) => {
    setBusy(true);
    try {
      await deleteCommentRequest(commentId);
      setState((s) => {
        // Mirror the DB's ON DELETE CASCADE on parent_id by removing the
        // comment along with the transitive closure of its descendants.
        const removed = new Set<string>([commentId]);
        let changed = true;
        while (changed) {
          changed = false;
          for (const c of s.comments) {
            if (!removed.has(c.id) && c.parentId && removed.has(c.parentId)) {
              removed.add(c.id);
              changed = true;
            }
          }
        }
        return {
          ...s,
          comments: s.comments.filter((c) => !removed.has(c.id)),
        };
      });
      return true;
    } catch (err) {
      setState((s) => ({
        ...s,
        error:
          err instanceof ApiClientError ? err.message : "Failed to delete",
      }));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    comments: state.comments,
    loading: state.loading,
    error: state.error,
    busy,
    refetch,
    create,
    edit,
    remove,
  };
}
