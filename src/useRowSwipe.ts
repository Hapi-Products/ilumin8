import { useEffect, useState, type RefObject } from 'react';

type Swipe = { row: string; direction: 'left' | 'right' };
const swipeThreshold = 36;

function rowAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-swipe-row]')?.dataset.swipeRow : undefined;
}

export function useRowSwipe(root: RefObject<HTMLDivElement | null>) {
  const [swipe, setSwipe] = useState<Swipe | null>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let row: string | undefined;
    let distance = 0;
    let lastWheel = 0;
    let revealed = false;

    function onWheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.25) return;
      const current = rowAt(event.target);
      if (!current) return;
      if (event.cancelable) event.preventDefault();
      if (current !== row || event.timeStamp - lastWheel > 160 || Math.sign(distance) !== Math.sign(event.deltaX)) {
        distance = 0;
        revealed = false;
      }
      row = current;
      lastWheel = event.timeStamp;
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? window.innerWidth : 1;
      distance += event.deltaX * scale;
      if (!revealed && Math.abs(distance) >= swipeThreshold) {
        revealed = true;
        setSwipe({ row, direction: distance > 0 ? 'left' : 'right' });
      }
    }
    function onPointerDown(event: PointerEvent) {
      const current = rowAt(event.target);
      setSwipe(value => value?.row === current ? value : null);
    }
    function onEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setSwipe(null);
    }

    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('keydown', onEscape);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('keydown', onEscape);
    };
  }, [root]);

  return { swipe, clearSwipe: () => setSwipe(null) };
}
