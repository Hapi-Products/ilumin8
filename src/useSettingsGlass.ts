import { useLayoutEffect } from 'react';
import { onMac } from './platform';
import { call } from './types';

const activeAttribute = 'data-native-settings-control';
const clippingOverflow = /^(auto|scroll|hidden|clip|overlay)$/;
const maxControls = 64;

function isVisible(button: HTMLElement, bounds: DOMRect, width: number, height: number) {
  if (!button.checkVisibility() || bounds.width <= 0 || bounds.height <= 0 ||
      bounds.left < 0 || bounds.top < 0 || bounds.right > width || bounds.bottom > height) return false;

  for (let parent = button.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipsX = clippingOverflow.test(style.overflowX);
    const clipsY = clippingOverflow.test(style.overflowY);
    if (!clipsX && !clipsY) continue;
    const outer = parent.getBoundingClientRect();
    const left = outer.left + parent.clientLeft;
    const top = outer.top + parent.clientTop;
    if ((clipsX && (bounds.left < left || bounds.right > left + parent.clientWidth)) ||
        (clipsY && (bounds.top < top || bounds.bottom > top + parent.clientHeight))) return false;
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
      const controls = [];
      for (const button of root.querySelectorAll<HTMLButtonElement>('.settings-body button.icon-button')) {
        if (controls.length >= maxControls) break;
        const symbol = button.dataset.settingsSymbol ?? button.querySelector<HTMLElement>('[data-native-symbol]')?.dataset.nativeSymbol;
        if (!symbol) continue;
        const bounds = button.getBoundingClientRect();
        if (!isVisible(button, bounds, width, height)) continue;
        const id = identifiers.get(button) ?? ++nextId;
        identifiers.set(button, id);
        buttons.add(button);
        controls.push({
          id, symbol, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, disabled: button.disabled,
          pressed: button === pressed, appearance: button.classList.contains('primary') ? 'primary' :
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
    function release() { if (pressed) { pressed = null; schedule(); } }

    const changes = new MutationObserver(schedule);
    changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'disabled', 'hidden', 'style', 'open'] });
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    window.addEventListener('scroll', schedule, true);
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
      window.removeEventListener('pointerdown', pointerDown);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      cancelAnimationFrame(frame);
      for (const button of current) button.removeAttribute(activeAttribute);
    };
  }, [accent, ready]);
}
