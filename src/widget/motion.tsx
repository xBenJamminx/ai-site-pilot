/**
 * The few parts of framer-motion the chat uses, on top of the browser's own
 * animations. The self-contained builds use it in place of framer-motion,
 * which would make up 40% of the download.
 *
 * Differences: elements leave without an exit animation, and the hover and
 * press scaling is left out.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

type Values = { opacity?: number; x?: number; y?: number; scale?: number };

interface MotionProps {
  initial?: Values;
  animate?: Values;
  exit?: Values;
  transition?: { duration?: number; delay?: number; [key: string]: unknown };
  whileHover?: Values;
  whileTap?: Values;
  drag?: boolean;
  dragConstraints?: React.RefObject<HTMLElement | null>;
  dragElastic?: number;
  dragMomentum?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  children?: React.ReactNode;
}

const toKeyframe = ({ opacity = 1, x = 0, y = 0, scale = 1 }: Values): Keyframe => ({
  opacity,
  transform: `translate(${x}px, ${y}px) scale(${scale})`,
});

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

function useDrag(ref: React.RefObject<HTMLElement | null>, props: MotionProps) {
  const latest = useRef(props);
  latest.current = props;
  const enabled = Boolean(props.drag);

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    let x = 0;
    let y = 0;
    let stop: (() => void) | null = null;

    const onDown = (down: PointerEvent) => {
      if (down.button !== 0 || (down.target as Element).closest('button, a, input')) return;
      const startX = x;
      const startY = y;
      let dragging = false;
      const children = [...el.children] as HTMLElement[];
      const panel = children[children.length - 1].getBoundingClientRect();
      const bounds = latest.current.dragConstraints?.current?.getBoundingClientRect();

      const onMove = (move: PointerEvent) => {
        let dx = move.clientX - down.clientX;
        let dy = move.clientY - down.clientY;
        if (!dragging && Math.hypot(dx, dy) < 4) return;
        if (!dragging) {
          dragging = true;
          latest.current.onDragStart?.();
        }
        if (bounds) {
          dx = clamp(dx, bounds.left - panel.left, bounds.right - panel.right);
          dy = clamp(dy, bounds.top - panel.top, bounds.bottom - panel.bottom);
        }
        x = startX + dx;
        y = startY + dy;
        // Move the children, not this wrapper: a moved wrapper would become the
        // reference for the fixed position of the panel and make it jump.
        for (const child of children) child.style.translate = `${x}px ${y}px`;
      };
      stop = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        stop = null;
      };
      const onEnd = () => {
        stop?.();
        if (dragging) latest.current.onDragEnd?.();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };

    el.style.userSelect = 'none';
    el.addEventListener('pointerdown', onDown);
    return () => {
      stop?.();
      el.style.userSelect = '';
      el.removeEventListener('pointerdown', onDown);
    };
  }, [enabled, ref]);
}

function createMotion(tag: 'div' | 'button') {
  return function Motion(props: MotionProps & Record<string, unknown>) {
    const {
      initial, animate, exit, transition, whileHover, whileTap,
      drag, dragConstraints, dragElastic, dragMomentum, onDragStart, onDragEnd,
      ...rest
    } = props;
    const ref = useRef<HTMLElement | null>(null);
    useDrag(ref, props);

    // Only when it appears, as framer-motion does for props that never change
    useLayoutEffect(() => {
      const el = ref.current;
      if (!el?.animate || !initial || !animate) return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      el.animate([toKeyframe(initial), toKeyframe(animate)], {
        duration: (transition?.duration ?? 0.25) * 1000,
        delay: (transition?.delay ?? 0) * 1000,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        fill: 'backwards',
      });
    }, []);

    const setRef = useCallback((el: HTMLElement | null) => {
      ref.current = el;
    }, []);
    return React.createElement(tag, { ...rest, ref: setRef });
  };
}

export const motion = { div: createMotion('div'), button: createMotion('button') };

export function AnimatePresence({ children }: { children?: React.ReactNode; mode?: string }) {
  return <>{children}</>;
}
