"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Pause, Play } from "lucide-react";

export function ReviewScroller({ children, itemCount, paused = false }: {
  children: ReactNode;
  itemCount: number;
  paused?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const direction = useRef(1);
  const resumeAfter = useRef(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [inView, setInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [edges, setEdges] = useState({ previous: false, next: false });

  const updateEdges = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    const previous = element.scrollTop > 2;
    const next = element.scrollTop + element.clientHeight < element.scrollHeight - 2;
    setEdges(current => current.previous === previous && current.next === next ? current : { previous, next });
  }, []);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(motion.matches);
    updateMotion();
    motion.addEventListener("change", updateMotion);

    const observer = "IntersectionObserver" in window
      ? new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.15 })
      : null;
    if (observer && viewport.current) observer.observe(viewport.current);
    else setInView(true);

    // Release a touch even if the pointer ends outside the review box.
    const releasePointer = () => {
      setTouching(false);
      resumeAfter.current = performance.now() + 4000;
    };
    window.addEventListener("pointerup", releasePointer);
    window.addEventListener("pointercancel", releasePointer);
    return () => {
      motion.removeEventListener("change", updateMotion);
      observer?.disconnect();
      window.removeEventListener("pointerup", releasePointer);
      window.removeEventListener("pointercancel", releasePointer);
    };
  }, []);

  useEffect(() => {
    updateEdges();
    if (!("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(updateEdges);
    if (viewport.current) observer.observe(viewport.current);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [itemCount, updateEdges]);

  useEffect(() => {
    const element = viewport.current;
    if (!element || !autoPlay || paused || hovered || focused || touching || !inView || reducedMotion) return;
    let frame = 0;
    let lastTime = 0;
    // Keep fractional pixels so slow scrolling also works on standard DPI screens.
    let offset = element.scrollTop;
    const animate = (now: number) => {
      frame = requestAnimationFrame(animate);
      if (document.hidden || now < resumeAfter.current) {
        lastTime = 0;
        offset = element.scrollTop;
        return;
      }
      const elapsed = lastTime ? Math.min(now - lastTime, 64) : 0;
      lastTime = now;
      const end = element.scrollHeight - element.clientHeight;
      if (end <= 0 || !elapsed) return;
      offset = Math.max(0, Math.min(end, offset + direction.current * 32 * elapsed / 1000));
      element.scrollTop = offset;
      // Reverse gently at each end, keeping one interactive copy of every review.
      if (offset >= end || offset <= 0) {
        direction.current = offset >= end ? -1 : 1;
        resumeAfter.current = now + 1800;
      }
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [autoPlay, paused, hovered, focused, touching, inView, reducedMotion]);

  const moveReview = (step: number) => {
    const element = viewport.current;
    if (!element || !content.current) return;
    resumeAfter.current = performance.now() + 5000;
    direction.current = step;
    const top = element.getBoundingClientRect().top + element.clientTop;
    const positions = Array.from(content.current.children, card =>
      card.getBoundingClientRect().top - top + element.scrollTop
    );
    const target = step > 0
      ? positions.find(position => position > element.scrollTop + 8) ?? element.scrollHeight
      : positions.reverse().find(position => position < element.scrollTop - 8) ?? 0;
    element.scrollTo({ top: target, behavior: reducedMotion ? "auto" : "smooth" });
  };

  const controlClass = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-neutral-200 bg-canvas transition-colors hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-30";

  return (
    <div className="overflow-hidden rounded-3xl border border-neutral-200 bg-canvas shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 sm:px-5">
        <div>
          <p className="text-sm font-bold">Customer stories</p>
          <p id="review-scroll-help" className="mt-1 text-xs text-neutral-500">
            <span className="hidden sm:inline">Hover to pause · </span>Scroll or swipe to explore
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!reducedMotion && <button type="button" aria-controls="customer-review-scroll" aria-label={autoPlay ? "Pause automatic review scrolling" : "Start automatic review scrolling"} onClick={() => setAutoPlay(value => !value)} className={controlClass}>
            {autoPlay ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
          </button>}
          <button type="button" aria-controls="customer-review-scroll" aria-label="Previous review" disabled={!edges.previous} onClick={() => moveReview(-1)} className={controlClass}><ArrowUp className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" aria-controls="customer-review-scroll" aria-label="Next review" disabled={!edges.next} onClick={() => moveReview(1)} className={controlClass}><ArrowDown className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      </div>
      <div ref={viewport} id="customer-review-scroll" className="review-auto-scroll" role="region" aria-label="Customer reviews" aria-describedby="review-scroll-help" tabIndex={0}
        onScroll={updateEdges}
        onPointerEnter={event => { if (event.pointerType !== "touch") setHovered(true); }}
        onPointerLeave={() => setHovered(false)}
        onPointerDown={() => setTouching(true)}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
        onWheel={() => { resumeAfter.current = performance.now() + 5000; }}
        onKeyDown={() => { resumeAfter.current = performance.now() + 5000; }}>
        <div ref={content} className="space-y-4 p-3 sm:space-y-5 sm:p-5">
          {children}
        </div>
      </div>
    </div>
  );
}
