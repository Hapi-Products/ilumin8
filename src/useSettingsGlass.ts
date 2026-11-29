import { useLayoutEffect } from 'react';
import { onMac } from './platform';
import { call } from './types';

const activeAttribute = 'data-native-settings-control';
const clippingOverflow = /^(auto|scroll|hidden|clip|overlay)$/;
const maxControls = 64;
const iconButtons = '.settings-detail button.icon-button';

type ClipBounds = { left: number; top: number; right: number; bottom: number };

function clipsTo(element: HTMLElement): ClipBounds {
  const { overflowX, overflowY } = getComputedStyle(element);
  const clipsX = clippingOverflow.test(overflowX);
  const clipsY = clippingOverflow.test(overflowY);
  const bounds = clipsX || clipsY ? element.getBoundingClientRect() : undefined;
  const left = clipsX && bounds ? bounds.left + element.clientLeft : -Infinity;
  const top = clipsY && bounds ? bounds.top + element.clientTop : -Infinity;
  return {
    left, top,
    right: clipsX ? left + element.clientWidth : Infinity,
    bottom: clipsY ? top + element.clientHeight : Infinity
  };
}

function isVisible(button: HTMLElement, bounds: DOMRect, width: number, height: number, clips: Map<HTMLElement, ClipBounds>) {
  if (!button.checkVisibility() || bounds.width <= 0 || bounds.height <= 0 ||
      bounds.left < 0 || bounds.top < 0 || bounds.right > width || bounds.bottom > height) return false;

  for (let parent = button.parentElement; parent; parent = parent.parentElement) {
    let clip = clips.get(parent);
    if (!clip) {
      clip = clipsTo(parent);
      clips.set(parent, clip);
    }
    if (bounds.left < clip.left || bounds.right > clip.right || bounds.top < clip.top || bounds.bottom > clip.bottom) return false;
  }
  return true;
}

export function useSettingsGlass(ready: boolean, accent: string | undefined) {
  useLayoutEffect(() => {
    if (!ready || !onMac) return;
    const windowElement = document.querySelector<HTMLElement>('.settings-window');
    if (!windowElement) return;
    const root = windowElement;
    const identifiers = new WeakMap<HTMLElement, number>();
    let nextId = 0;
    let frame = 0;
    let lastRequest = '';
    let lastRevision = 0;
    let current = new Set<HTMLElement>();
    let pressed: HTMLElement | null = null;
    let cancelled = false;

    async function align() {
      frame = 0;
      const width = window.innerWidth;
      const height = window.innerHeight;
      const buttons = new Set<HTMLElement>();
      const clips = new Map<HTMLElement, ClipBounds>();
      const controls = [];
      for (const button of root.querySelectorAll<HTMLButtonElement>(iconButtons)) {
        if (controls.length >= maxControls) break;
        const symbol = button.dataset.settingsSymbol ?? button.querySelector<HTMLElement>('[data-native-symbol]')?.dataset.nativeSymbol;
        if (!symbol) continue;
        const bounds = button.getBoundingClientRect();
        if (!isVisible(button, bounds, width, height, clips)) continue;
        const id = identifiers.get(button) ?? ++nextId;
        identifiers.set(button, id);
        buttons.add(button);
        controls.push({
          id, symbol, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, disabled: button.disabled,
          hovered: button.matches(':hover'), pressed: button === pressed,
          appearance: button.classList.contains('primary') ? 'primary' :
            button.classList.contains('danger') ? 'danger' : 'regular'
        });
      }
      const layout = { width, height, accent, controls };
      const request = JSON.stringify(layout);
      if (request === lastRequest) return;
      lastRequest = request;
      const revision = ++lastRevision;
      const native = await call<boolean>('settingsControls', layout).catch(() => false);
      if (cancelled || revision !== lastRevision) return;
      for (const button of current) if (!native || !buttons.has(button)) button.removeAttribute(activeAttribute);
      current = native ? buttons : new Set();
      for (const button of current) button.setAttribute(activeAttribute, 'true');
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { void align(); });
    }
    function pointerDown(event: PointerEvent) {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      pressed = event.target.closest<HTMLElement>('[' + activeAttribute + ']');
      if (pressed) schedule();
    }
    function hoverChanged(event: PointerEvent) {
      const target = event.target instanceof Element ? event.target.closest(iconButtons) : null;
      const previous = event.relatedTarget instanceof Element ? event.relatedTarget.closest(iconButtons) : null;
      if (target !== previous) schedule();
    }
    function release() { if (pressed) { pressed = null; schedule(); } }

    const changes = new MutationObserver(schedule);
    changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'disabled', 'hidden', 'style', 'open'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    window.addEventListener('scroll', schedule, true);
    root.addEventListener('pointerover', hoverChanged);
    root.addEventListener('pointerout', hoverChanged);
    window.addEventListener('pointerdown', pointerDown);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    schedule();
    return () => {
      cancelled = true;
      changes.disconnect();
      resize.disconnect();
      window.removeEventListener('scroll', schedule, true);
      root.removeEventListener('pointerover', hoverChanged);
      root.removeEventListener('pointerout', hoverChanged);
      window.removeEventListener('pointerdown', pointerDown);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      cancelAnimationFrame(frame);
      for (const button of current) button.removeAttribute(activeAttribute);
    };
  }, [accent, ready]);
}
