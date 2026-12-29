'use client';

import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

export function PanelResizeHandle({ selector, property, storageKey, label, initialWidth, minWidth, maxWidth, direction = 1, className }: {
  selector: string; property: string; storageKey: string; label: string;
  initialWidth: number; minWidth: number; maxWidth: number; direction?: 1 | -1; className: string;
}) {
  const widthRef = useRef(initialWidth);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const handle = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = document.querySelector<HTMLElement>(selector);
    let stored = Number.NaN;
    try { stored = Number(window.localStorage.getItem(storageKey)); } catch {}
    const next = Number.isFinite(stored) && stored >= minWidth && stored <= maxWidth ? stored : initialWidth;
    widthRef.current = next;
    target?.style.setProperty(property, `${next}px`);
    handle.current?.setAttribute('aria-valuenow', String(Math.round(next)));
  }, [initialWidth, maxWidth, minWidth, property, selector, storageKey]);

  function apply(next: number, save: boolean) {
    const target = document.querySelector<HTMLElement>(selector);
    const bounded = Math.min(maxWidth, Math.max(minWidth, next));
    widthRef.current = bounded;
    target?.style.setProperty(property, `${bounded}px`);
    handle.current?.setAttribute('aria-valuenow', String(Math.round(bounded)));
    if (save) { try { window.localStorage.setItem(storageKey, String(bounded)); } catch {} }
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    drag.current = { x: event.clientX, width: widthRef.current };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    apply(drag.current.width + (event.clientX - drag.current.x) * direction, false);
  }

  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = null;
    try { window.localStorage.setItem(storageKey, String(widthRef.current)); } catch {}
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Home') apply(minWidth, true);
    else if (event.key === 'End') apply(maxWidth, true);
    else if (event.key === 'ArrowLeft') apply(widthRef.current - 16 * direction, true);
    else if (event.key === 'ArrowRight') apply(widthRef.current + 16 * direction, true);
    else return;
    event.preventDefault();
  }

  return <div ref={handle} className={`panel-resize-handle ${className}`} role="separator" aria-label={label}
    aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={maxWidth} aria-valuenow={Math.round(initialWidth)}
    tabIndex={0} onKeyDown={keyDown} onPointerDown={pointerDown} onPointerMove={pointerMove}
    onPointerUp={pointerUp} onPointerCancel={pointerUp}>
    <span aria-hidden="true" />
  </div>;
}
