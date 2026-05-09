"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiClientError,
  listNotificationsRequest,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
  unreadNotificationCountRequest,
} from "@/lib/api-client";
import type {
  NotificationDTO,
  NotificationStreamEvent,
} from "@/lib/validations/notification-schema";
import { subscribe } from "@/lib/ws/client";

type Filter = "all" | "unread";

type State = {
  items: NotificationDTO[];
  loading: boolean;
  error: string | null;
  nextCursor: string | null;
  unreadCount: number;
};

const PAGE_SIZE = 20;

export function useNotifications() {
  const [state, setState] = useState<State>({
    items: [],
    loading: true,
    error: null,
    nextCursor: null,
    unreadCount: 0,
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [loadingMore, setLoadingMore] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refetch = useCallback(
    async (nextFilter: Filter) => {
      abortRef.current?.abort();
      const ctl = new AbortController();
      abortRef.current = ctl;
      setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const [list, count] = await Promise.all([
          listNotificationsRequest({ limit: PAGE_SIZE, filter: nextFilter }),
          unreadNotificationCountRequest(),
        ]);
        if (ctl.signal.aborted) return;
        setState({
          items: list.items,
          loading: false,
          error: null,
          nextCursor: list.nextCursor,
          unreadCount: count.count,
        });
      } catch (err) {
        if (ctl.signal.aborted) return;
        setState((s) => ({
          ...s,
          loading: false,
          error:
            err instanceof ApiClientError ? err.message : "Failed to load",
        }));
      }
    },
    [],
  );

  useEffect(() => {
    void refetch(filter);
    return () => abortRef.current?.abort();
  }, [refetch, filter]);

  // Single subscription that drives both the badge and the list. The
  // hook may be mounted multiple times (badge + open panel both use it),
  // and the WS client is a singleton so each mount opens its own logical
  // subscription — that's fine: each receives its own copy of events.
  useEffect(() => {
    return subscribe("user-notifications", {}, (raw) => {
      const event = raw as NotificationStreamEvent;
      setState((s) => applyStreamEvent(s, event, filter));
    });
  }, [filter]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !state.nextCursor) return;
    setLoadingMore(true);
    try {
      const list = await listNotificationsRequest({
        limit: PAGE_SIZE,
        filter,
        cursor: state.nextCursor,
      });
      setState((s) => ({
        ...s,
        items: [...s.items, ...list.items],
        nextCursor: list.nextCursor,
      }));
    } catch (err) {
      setState((s) => ({
        ...s,
        error: err instanceof ApiClientError ? err.message : "Failed to load",
      }));
    } finally {
      setLoadingMore(false);
    }
  }, [filter, loadingMore, state.nextCursor]);

  const markRead = useCallback(async (targetId: string) => {
    // Optimistic local update so the badge ticks down immediately.
    setState((s) => {
      const items = s.items.map((n) =>
        n.targetId === targetId && !n.readAt
          ? { ...n, readAt: new Date().toISOString() }
          : n,
      );
      const wasUnread = s.items.some(
        (n) => n.targetId === targetId && !n.readAt,
      );
      return {
        ...s,
        items,
        unreadCount: wasUnread ? Math.max(0, s.unreadCount - 1) : s.unreadCount,
      };
    });
    try {
      await markNotificationReadRequest(targetId);
    } catch (err) {
      // Revert isn't worth the complexity for a write that almost never
      // fails; surface the error and let the next refetch reconcile.
      setState((s) => ({
        ...s,
        error: err instanceof ApiClientError ? err.message : "Failed to mark",
      }));
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setState((s) => ({
      ...s,
      items: s.items.map((n) =>
        n.readAt ? n : { ...n, readAt: new Date().toISOString() },
      ),
      unreadCount: 0,
    }));
    try {
      await markAllNotificationsReadRequest();
    } catch (err) {
      setState((s) => ({
        ...s,
        error:
          err instanceof ApiClientError ? err.message : "Failed to mark all",
      }));
    }
  }, []);

  return {
    items: state.items,
    loading: state.loading,
    loadingMore,
    error: state.error,
    unreadCount: state.unreadCount,
    nextCursor: state.nextCursor,
    filter,
    setFilter,
    refetch: () => refetch(filter),
    loadMore,
    markRead,
    markAllRead,
  };
}

function applyStreamEvent(
  state: State,
  event: NotificationStreamEvent,
  filter: Filter,
): State {
  if (event.type === "notification.created") {
    // If the user is on the unread tab, show it; otherwise still
    // increment the badge so the user knows there's something new.
    const matchesFilter = filter === "all" || !event.notification.readAt;
    return {
      ...state,
      items: matchesFilter
        ? [event.notification, ...state.items]
        : state.items,
      unreadCount: state.unreadCount + 1,
    };
  }
  if (event.type === "notification.read") {
    return {
      ...state,
      items: state.items.map((n) =>
        n.targetId === event.targetId ? { ...n, readAt: event.readAt } : n,
      ),
    };
  }
  if (event.type === "notification.read_all") {
    return {
      ...state,
      items: state.items.map((n) =>
        n.readAt ? n : { ...n, readAt: event.readAt },
      ),
      unreadCount: 0,
    };
  }
  if (event.type === "notification.unread_count") {
    return { ...state, unreadCount: event.count };
  }
  return state;
}
