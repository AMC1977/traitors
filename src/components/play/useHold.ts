'use client';

import { useCallback, useState } from 'react';

/** Pointer/keyboard handlers that report true only while a finger (or key) is held down. */
export function useHold() {
  const [held, setHeld] = useState(false);
  const down = useCallback((e: React.PointerEvent) => {
    try {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    setHeld(true);
  }, []);
  const up = useCallback(() => setHeld(false), []);
  const handlers = {
    onPointerDown: down,
    onPointerUp: up,
    onPointerCancel: up,
    onLostPointerCapture: up,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setHeld(true);
      }
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') setHeld(false);
    },
    onBlur: up,
  };
  return { held, handlers };
}
