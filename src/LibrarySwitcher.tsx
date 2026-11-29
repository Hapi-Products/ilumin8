import { useRef, type CSSProperties, type PointerEvent } from 'react';
import { onMac } from './platform';

export function LibrarySwitcher<T extends string>({ options, current, label, select }: {
  options: ReadonlyArray<readonly [T, string]>;
  current: T;
  label: string;
  select: (option: T) => void;
}) {
  const drag = useRef<{ pointer: number; origin: number; active: boolean } | null>(null);
  const selected = options.findIndex(([id]) => id === current);

  function move(event: PointerEvent<HTMLDivElement>) {
    const tracking = drag.current;
    if (!tracking || tracking.pointer !== event.pointerId) return;
    const track = event.currentTarget;
    if (!tracking.active) {
      if (Math.abs(event.clientX - tracking.origin) < 5) return;
      tracking.active = true;
      track.setPointerCapture(event.pointerId);
      track.dataset.dragging = '';
    }
    const { left, width } = track.getBoundingClientRect();
    const requested = (event.clientX - left - 3) / ((width - 6) / options.length) - .5;
    const position = Math.max(0, Math.min(options.length - 1, requested));
    track.style.setProperty('--segment-position', String(position));
  }

  function end(event: PointerEvent<HTMLDivElement>, accept: boolean) {
    if (drag.current?.pointer !== event.pointerId) return;
    const active = drag.current.active;
    drag.current = null;
    if (!active) return;
    const track = event.currentTarget;
    const position = Number(track.style.getPropertyValue('--segment-position'));
    delete track.dataset.dragging;
    track.style.removeProperty('--segment-position');
    if (accept) {
      const option = options[Math.round(position)]?.[0];
      if (option && option !== current) select(option);
    }
  }

  return <div className="tabs" role="group" aria-label={label} data-mac-glass-group={onMac ? '' : undefined}
    style={{ '--segment-count': options.length, '--segment-selected': selected } as CSSProperties}
    onPointerDown={event => {
      if (onMac && options.length > 1 && event.isPrimary && event.button === 0 &&
          (event.target as HTMLElement).closest('button[aria-pressed="true"]')) {
        drag.current = { pointer: event.pointerId, origin: event.clientX, active: false };
      }
    }}
    onPointerLeave={event => { if (!drag.current?.active) end(event, false); }}
    onPointerMove={move}
    onPointerUp={event => end(event, true)}
    onPointerCancel={event => end(event, false)}
    onLostPointerCapture={event => end(event, false)}>
    {options.map(([id, title]) => <button key={id} type="button" aria-pressed={current === id}
      onClick={() => { if (current !== id) select(id); }}>{title}</button>)}
  </div>;
}
