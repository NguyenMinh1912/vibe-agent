"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";
import type { NotificationDTO } from "@/lib/validations/notification-schema";

import { NotificationItem } from "./notification-item";
import { useNotifications } from "./use-notifications";

type Props = {
  open: boolean;
  onActivate: (n: NotificationDTO) => void;
  notifications: ReturnType<typeof useNotifications>;
};

export function NotificationPanel({
  open,
  onActivate,
  notifications,
}: Props) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  // Close-driven cleanup: when the user reopens, jump back to the top so
  // the freshest items are visible.
  useEffect(() => {
    if (!open) return;
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0;
  }, [open]);

  if (!open) return null;

  const {
    items,
    loading,
    loadingMore,
    error,
    nextCursor,
    filter,
    setFilter,
    loadMore,
    markRead,
    markAllRead,
    unreadCount,
  } = notifications;

  return (
    <div className="flex h-[28rem] w-[22rem] flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-1">
          <FilterTab
            active={filter === "all"}
            onClick={() => setFilter("all")}
          >
            All
          </FilterTab>
          <FilterTab
            active={filter === "unread"}
            onClick={() => setFilter("unread")}
          >
            Unread
            {unreadCount > 0 && (
              <span className="ml-1 rounded bg-primary/10 px-1 py-0.5 text-[10px] font-medium text-primary">
                {unreadCount}
              </span>
            )}
          </FilterTab>
        </div>
        <button
          type="button"
          onClick={() => void markAllRead()}
          disabled={unreadCount === 0}
          className="text-xs text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-50 disabled:hover:text-muted-foreground"
        >
          Mark all as read
        </button>
      </div>

      <div
        ref={scrollerRef}
        className="flex-1 overflow-y-auto p-1"
        onScroll={(e) => {
          const el = e.currentTarget;
          // Trigger near-bottom load — leaves a small buffer so the
          // request fires before the user hits the very edge.
          if (
            nextCursor &&
            !loadingMore &&
            el.scrollTop + el.clientHeight >= el.scrollHeight - 64
          ) {
            void loadMore();
          }
        }}
      >
        {loading && items.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            Loading…
          </div>
        )}
        {!loading && items.length === 0 && !error && (
          <div className="px-3 py-10 text-center text-sm text-muted-foreground">
            {filter === "unread"
              ? "No unread notifications."
              : "You're all caught up."}
          </div>
        )}
        {error && (
          <div className="px-3 py-3 text-center text-xs text-destructive">
            {error}
          </div>
        )}
        <div className="space-y-px">
          {items.map((n) => (
            <NotificationItem
              key={n.targetId}
              notification={n}
              onActivate={(item) => {
                if (!item.readAt) void markRead(item.targetId);
                onActivate(item);
              }}
            />
          ))}
        </div>
        {loadingMore && (
          <div className="py-2 text-center text-[11px] text-muted-foreground">
            Loading more…
          </div>
        )}
      </div>
    </div>
  );
}

function FilterTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded px-2 py-1 text-xs font-medium transition-colors",
        active
          ? "bg-muted text-foreground"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
