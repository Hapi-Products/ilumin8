import { useLayoutEffect, type RefObject } from 'react';
import { call, type GlassControl, type GlassLayout, type GlassPanelKind } from './types';

const controlsSelector = 'button.button, button.icon-button, .menu > summary.icon-button';
const excludedControls = '.row-main, .slide-row, .row-actions > button, .preview-play, .search-box .icon-button, .swipe-action, :disabled, [aria-disabled="true"]';
const groupSelector = '[data-mac-glass-group]';
const controlAttribute = 'data-mac-glass-control';
const dialogAttribute = 'data-mac-glass-dialog';
const dialogCutout = '--mac-glass-dialog-cutout';
const maxControls = 80;
const clippingOverflow = /^(auto|scroll|hidden|clip|overlay)$/;

function rectOf(element: HTMLElement) {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
}

function fullyVisible(control: HTMLElement, rect: ReturnType<typeof rectOf>, viewport: { width: number; height: number }) {
  const { x, y, width, height } = rect;
  if (width <= 0 || height <= 0 || x < 0 || y < 0 || x + width > viewport.width || y + height > viewport.height ||
      !control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;

  for (let parent = control.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipsX = clippingOverflow.test(style.overflowX);
    const clipsY = clippingOverflow.test(style.overflowY);
    if (!clipsX && !clipsY) continue;
    const bounds = parent.getBoundingClientRect();
    const left = bounds.left + parent.clientLeft;
    const top = bounds.top + parent.clientTop;
    if (clipsX && (x < left || x + width > left + parent.clientWidth) ||
        clipsY && (y < top || y + height > top + parent.clientHeight)) return false;
  }
  return true;
}

function controlAppearance(control: HTMLElement): GlassControl['appearance'] {
  if (control.classList.contains('primary')) return 'primary';
  if (control.matches('[aria-pressed="true"], .menu[open] > summary')) return 'selected';
}

export function useMacGlass(app: RefObject<HTMLDivElement | null>, enabled: boolean, reduced: boolean) {
  useLayoutEffect(() => {
    if (!enabled || !app.current) return;
    const root: HTMLDivElement = app.current;

    const { dataset } = document.documentElement;
    const preference = window.matchMedia('(prefers-reduced-transparency: reduce)');
    let reduceTransparency = reduced || preference.matches;
    let dialog: HTMLDialogElement | null = null;
    let frame = 0;
    let lastLayout = '';
    let markedControls = new Map<HTMLElement, string>();

    function setReduced(value: boolean) {
      reduceTransparency = value;
      if (value) dataset.reduceTransparency = 'true';
      else delete dataset.reduceTransparency;
      scheduleLayout();
    }

    function sendLayout() {
      frame = 0;
      const windowWidth = window.innerWidth;
      const windowHeight = window.innerHeight;
      const layout: GlassLayout = { width: windowWidth, height: windowHeight, panels: [], controls: [] };
      const activeDialog = root.querySelector<HTMLDialogElement>('dialog[open]');
      if (dialog !== activeDialog) {
        if (dialog) {
          sizes.unobserve(dialog);
          dialog.removeAttribute(dialogAttribute);
        }
        dialog = activeDialog;
        if (dialog) sizes.observe(dialog, { box: 'border-box' });
      }

      for (const pane of root.querySelectorAll<HTMLElement>('[data-glass-panel]')) {
        const rect = rectOf(pane);
        if (rect.width > 0 && rect.height > 0) layout.panels.push({ kind: pane.dataset.glassPanel as GlassPanelKind, ...rect });
      }
      if (dialog) {
        const rect = rectOf(dialog);
        layout.panels.push({ kind: 'dialog', ...rect });
        dialog.toggleAttribute(dialogAttribute, !reduceTransparency);
        if (!reduceTransparency) {
          // The AppKit dialog matte sits behind Chromium. Keep the web workspace visible around it.
          const { x, y, width, height } = rect;
          const left = `${x}px`, top = `${y}px`, right = `${x + width}px`, bottom = `${y + height}px`;
          root.style.setProperty(dialogCutout, `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left} ${top}, ${right} ${top}, ${right} ${bottom}, ${left} ${bottom}, ${left} ${top})`);
        }
      }
      if (!dialog || reduceTransparency) root.style.removeProperty(dialogCutout);

      const nextControls = new Map<HTMLElement, string>();
      if (!reduceTransparency) {
        const scope = dialog ?? root;
        for (const control of scope.querySelectorAll<HTMLElement>(groupSelector + ', ' + controlsSelector)) {
          if (layout.controls.length === maxControls) break;
          const group = control.matches(groupSelector);
          if (!group && (control.closest(groupSelector) || control.matches(excludedControls))) continue;
          const rect = rectOf(control);
          if (!fullyVisible(control, rect, layout)) continue;
          const appearance = controlAppearance(control);
          layout.controls.push(appearance ? { ...rect, appearance } : rect);
          nextControls.set(control, group ? 'group' : appearance ?? 'regular');
        }
      }
      for (const control of markedControls.keys()) {
        if (!nextControls.has(control)) control.removeAttribute(controlAttribute);
      }
      for (const [control, appearance] of nextControls) {
        if (markedControls.get(control) !== appearance) control.setAttribute(controlAttribute, appearance);
      }
      markedControls = nextControls;

      const key = JSON.stringify(layout);
      if (key === lastLayout) return;
      lastLayout = key;
      void call('layoutGlass', layout).catch(() => {
        if (lastLayout === key) lastLayout = '';
      });
    }

    function scheduleLayout() {
      if (!frame) frame = requestAnimationFrame(sendLayout);
    }

    const sizes = new ResizeObserver(scheduleLayout);
    const changes = new MutationObserver(scheduleLayout);
    const changed = (event: MediaQueryListEvent) => setReduced(event.matches);
    dataset.workspaceGlass = 'true';
    setReduced(reduceTransparency);
    sizes.observe(root);
    const workspace = root.querySelector('main.workspace');
    if (workspace) sizes.observe(workspace, { box: 'border-box' });
    changes.observe(root, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'disabled', 'aria-disabled', 'aria-pressed', 'hidden', 'open']
    });
    preference.addEventListener('change', changed);
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('scroll', scheduleLayout, true);
    return () => {
      sizes.disconnect();
      changes.disconnect();
      preference.removeEventListener('change', changed);
      window.removeEventListener('resize', scheduleLayout);
      window.removeEventListener('scroll', scheduleLayout, true);
      if (frame) cancelAnimationFrame(frame);
      for (const control of markedControls.keys()) control.removeAttribute(controlAttribute);
      dialog?.removeAttribute(dialogAttribute);
      root.style.removeProperty(dialogCutout);
      delete dataset.workspaceGlass;
      delete dataset.reduceTransparency;
    };
  }, [app, enabled, reduced]);
}
