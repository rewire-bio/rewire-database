"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import styles from "./ModelReach.module.css";

/** Horizontal scroll container with visible scrollbar affordances, click buttons, and mouse drag-to-pan. */
export function ReachScrollFrame({ label, children }: { label: string; children: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startScrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
    moved: false,
  });
  const suppressClickRef = useRef(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const update = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 1);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    update();
    const el = scrollRef.current;
    if (!el) return;

    const onScroll = () => update();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", update);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(update);
      observer.observe(el);
      if (el.firstElementChild) observer.observe(el.firstElementChild);
    }

    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", update);
      observer?.disconnect();
    };
  }, [update]);

  const scrollBy = (dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = dir * Math.max(220, Math.round(el.clientWidth * 0.55));
    el.scrollBy({ left: step, behavior: "smooth" });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    dragRef.current = { active: true, startX: e.clientX, startScrollLeft: el.scrollLeft, moved: false };
    suppressClickRef.current = false;
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = scrollRef.current;
    if (!drag.active || !el) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) <= 6) return;
    if (!drag.moved) {
      drag.moved = true;
      suppressClickRef.current = true;
    }
    el.scrollLeft = drag.startScrollLeft - dx;
  };

  const onPointerEnd = () => {
    dragRef.current.active = false;
    if (suppressClickRef.current) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  return (
    <div className={styles.scrollFrame}>
      {(canScrollLeft || canScrollRight) && (
        <div className={styles.scrollControls}>
          <span className={styles.scrollHint}>Scroll columns</span>
          <button
            type="button"
            className={styles.scrollBtn}
            aria-label="Scroll matrix left"
            disabled={!canScrollLeft}
            onClick={() => scrollBy(-1)}
          >
            ←
          </button>
          <button
            type="button"
            className={styles.scrollBtn}
            aria-label="Scroll matrix right"
            disabled={!canScrollRight}
            onClick={() => scrollBy(1)}
          >
            →
          </button>
        </div>
      )}
      <div
        ref={scrollRef}
        className={styles.scroll}
        tabIndex={0}
        role="region"
        aria-label={label}
        data-can-scroll-left={canScrollLeft ? "true" : undefined}
        data-can-scroll-right={canScrollRight ? "true" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
      >
        {children}
      </div>
    </div>
  );
}
