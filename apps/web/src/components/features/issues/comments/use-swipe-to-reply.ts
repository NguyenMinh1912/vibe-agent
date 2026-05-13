"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TouchEvent } from "react";

type Options = {
  enabled: boolean;
  onTrigger: () => void;
  threshold?: number;
  maxOffset?: number;
};

const DEFAULT_THRESHOLD = 64;
const DEFAULT_MAX_OFFSET = 96;
// Pixels of movement before we commit to horizontal vs. vertical intent.
// Smaller than the threshold so users get visual feedback early, but large
// enough that a tap-with-jitter doesn't shift the row.
const DIRECTION_LOCK_PX = 8;

type Phase = "idle" | "tracking" | "horizontal" | "vertical";

function useIsTouchPointer() {
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(hover: none) and (pointer: coarse)");
    const update = () => setIsTouch(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isTouch;
}

function startsInsideScrollable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  let el: HTMLElement | null = target;
  while (el) {
    if (el.tagName === "PRE" || el.tagName === "TEXTAREA") return true;
    if (el.dataset.noSwipe === "true") return true;
    el = el.parentElement;
  }
  return false;
}

export function useSwipeToReply({
  enabled,
  onTrigger,
  threshold = DEFAULT_THRESHOLD,
  maxOffset = DEFAULT_MAX_OFFSET,
}: Options) {
  const isTouch = useIsTouchPointer();
  const active = enabled && isTouch;

  const [offset, setOffset] = useState(0);
  const startX = useRef(0);
  const startY = useRef(0);
  const phase = useRef<Phase>("idle");

  const reset = useCallback(() => {
    phase.current = "idle";
    setOffset(0);
  }, []);

  const onTouchStart = useCallback(
    (e: TouchEvent) => {
      if (!active) return;
      const t = e.touches[0];
      if (!t) return;
      if (startsInsideScrollable(e.target)) {
        phase.current = "vertical";
        return;
      }
      startX.current = t.clientX;
      startY.current = t.clientY;
      phase.current = "tracking";
    },
    [active],
  );

  const onTouchMove = useCallback(
    (e: TouchEvent) => {
      if (!active) return;
      if (phase.current === "idle" || phase.current === "vertical") return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - startX.current;
      const dy = t.clientY - startY.current;
      if (phase.current === "tracking") {
        if (Math.abs(dx) < DIRECTION_LOCK_PX && Math.abs(dy) < DIRECTION_LOCK_PX) {
          return;
        }
        // Mostly-vertical or leftward-only gestures aren't ours — let the
        // page scroll / let the existing taps through.
        if (Math.abs(dy) > Math.abs(dx) || dx <= 0) {
          phase.current = "vertical";
          setOffset(0);
          return;
        }
        phase.current = "horizontal";
      }
      if (dx <= 0) {
        setOffset(0);
        return;
      }
      // Linear up to the threshold, then rubber-band toward maxOffset so
      // users get a soft stop instead of dragging the row across the screen.
      const next =
        dx <= threshold
          ? dx
          : threshold + (maxOffset - threshold) * (1 - Math.exp(-(dx - threshold) / 40));
      setOffset(next);
    },
    [active, threshold, maxOffset],
  );

  const onTouchEnd = useCallback(() => {
    if (!active) {
      reset();
      return;
    }
    const committed = phase.current === "horizontal" && offset >= threshold;
    reset();
    if (committed) onTrigger();
  }, [active, offset, onTrigger, reset, threshold]);

  return {
    enabled: active,
    offset,
    isPastThreshold: offset >= threshold,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: reset,
    },
  };
}
