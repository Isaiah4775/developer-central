import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

interface SplitPaneProps {
  direction: "row" | "column";
  first: ReactNode;
  second: ReactNode;
  /** Pixel size of the pane selected by `sizeTarget`. */
  size: number;
  min: number;
  max: number;
  sizeTarget: "first" | "second";
  onResize: (size: number) => void;
  label: string;
  className?: string;
}

/**
 * Accessible two-pane splitter: pointer drag plus arrow-key resizing, with
 * `role="separator"` semantics so the layout is operable without a mouse.
 * Dependency-free on purpose; the app only needs this one behaviour.
 */
export function SplitPane({
  direction,
  first,
  second,
  size,
  min,
  max,
  sizeTarget,
  onResize,
  label,
  className,
}: SplitPaneProps) {
  const [dragging, setDragging] = useState(false);
  const dragState = useRef<{ start: number; origin: number } | null>(null);

  const clamp = useCallback(
    (value: number) => Math.min(max, Math.max(min, Math.round(value))),
    [max, min],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragState.current = {
      start: direction === "row" ? event.clientX : event.clientY,
      origin: size,
    };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragState.current) return;
    const current = direction === "row" ? event.clientX : event.clientY;
    const delta = current - dragState.current.start;
    const grow = sizeTarget === "second" ? -1 : 1;
    onResize(clamp(dragState.current.origin + delta * grow));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragState.current) return;
    dragState.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 40 : 12;
    const back = direction === "row" ? "ArrowLeft" : "ArrowUp";
    const forward = direction === "row" ? "ArrowRight" : "ArrowDown";
    const invert = sizeTarget === "second" ? -1 : 1;

    if (event.key === back) {
      event.preventDefault();
      onResize(clamp(size - step * invert));
    } else if (event.key === forward) {
      event.preventDefault();
      onResize(clamp(size + step * invert));
    }
  };

  const sizedStyle =
    direction === "row" ? { width: size } : { height: size };

  return (
    <div className={`split split--${direction} ${className ?? ""}`.trim()}>
      <div
        className={`split__pane ${sizeTarget === "first" ? "" : "split__pane--fill"}`.trim()}
        style={sizeTarget === "first" ? sizedStyle : undefined}
      >
        {first}
      </div>
      <div
        className={`split__handle ${dragging ? "split__handle--dragging" : ""}`.trim()}
        role="separator"
        aria-label={label}
        aria-orientation={direction === "row" ? "vertical" : "horizontal"}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={size}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      />
      <div
        className={`split__pane ${sizeTarget === "second" ? "" : "split__pane--fill"}`.trim()}
        style={sizeTarget === "second" ? sizedStyle : undefined}
      >
        {second}
      </div>
    </div>
  );
}
