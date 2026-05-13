"use client";

import { useEffect, useRef } from "react";
import { Bell, BellOff } from "lucide-react";

import { cn } from "@/lib/utils";
import type { NotificationDTO } from "@/lib/validations/notification-schema";

import { NotificationItem } from "./notification-item";
import { useNotifications } from "./use-notifications";
import { usePushNotifications } from "./use-push-notifications";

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
      <PushNotificationsCta />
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

function PushNotificationsCta() {
  // Only renders when Firebase is configured and the user hasn't yet
  // made a permission choice. After grant/deny we hide entirely — the
  // OS surface is the right place to re-grant a denied permission.
  const { supported, permission, enabling, enable, error } =
    usePushNotifications();
  if (!supported) return null;
  if (permission !== "default" && permission !== "denied") return null;

  if (permission === "denied") {
    return (
      <div className="flex items-start gap-2 border-b border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
        <BellOff className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Browser notifications are blocked. Re-enable them in your browser
          site settings.
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2 text-xs">
      <div className="flex items-start gap-2 text-muted-foreground">
        <Bell className="mt-0.5 size-3.5 shrink-0" />
        <span>
          Get notified when this tab is closed.
          {error && <span className="block text-destructive">{error}</span>}
        </span>
      </div>
      <button
        type="button"
        onClick={() => void enable()}
        disabled={enabling}
        className="shrink-0 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-60"
      >
        {enabling ? "Enabling…" : "Enable"}
      </button>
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
