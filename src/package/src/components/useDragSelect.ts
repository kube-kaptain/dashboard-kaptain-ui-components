// SPDX-License-Identifier: MIT
// Copyright (c) 2025-2026 Kaptain contributors (Fred Cooke)
//
// What a pointer does on a graph laid out along time: a tap picks a place,
// and a drag sideways marks out a stretch. Places are parts of the graph's
// width, 0 at its left and 1 at its right.
//
// The graph should have touch-action: pan-y, so that a finger moved sideways
// on it is the graph's and one moved up or down still scrolls the page.

import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';

// How far a pointer has to move sideways before it is a drag and not a tap.
const DRAG_PX = 5;

export interface Stretch {
  from: number;
  to: number;
}

export interface DragSelect {
  // The stretch being marked out, while one is. Null otherwise.
  marking: Stretch | null;
  handlers: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerUp: (event: PointerEvent<HTMLElement>) => void;
    onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  };
}

interface Down {
  pointer: number;
  x: number;
  left: number;
  width: number;
  dragged: boolean;
}

// onTap is told the place and how wide the graph is, in pixels, so that it
// can tell how near is near. With no onMark a drag is only a tap that ends
// somewhere else.
export function useDragSelect(onTap: (place: number, width: number) => void, onMark?: (from: number, to: number) => void): DragSelect {
  const down = useRef<Down | null>(null);
  const [marking, setMarking] = useState<Stretch | null>(null);

  function placeOf(held: Down, x: number): number {
    return Math.max(0, Math.min(1, (x - held.left) / held.width));
  }

  function between(held: Down, x: number): Stretch {
    const one = placeOf(held, held.x);
    const other = placeOf(held, x);
    return { from: Math.min(one, other), to: Math.max(one, other) };
  }

  return {
    marking,
    handlers: {
      onPointerDown: (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (box.width <= 0) return;
        down.current = { pointer: event.pointerId, x: event.clientX, left: box.left, width: box.width, dragged: false };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Not every pointer can be held on to. The drag still works while
          // it stays over the graph.
        }
      },
      onPointerMove: (event) => {
        const held = down.current;
        if (!held || held.pointer !== event.pointerId || !onMark) return;
        if (!held.dragged && Math.abs(event.clientX - held.x) < DRAG_PX) return;
        held.dragged = true;
        setMarking(between(held, event.clientX));
      },
      onPointerUp: (event) => {
        const held = down.current;
        if (!held || held.pointer !== event.pointerId) return;
        down.current = null;
        setMarking(null);
        if (held.dragged && onMark) {
          const marked = between(held, event.clientX);
          if ((marked.to - marked.from) * held.width >= DRAG_PX) onMark(marked.from, marked.to);
          return;
        }
        onTap(placeOf(held, event.clientX), held.width);
      },
      onPointerCancel: () => {
        down.current = null;
        setMarking(null);
      },
    },
  };
}
