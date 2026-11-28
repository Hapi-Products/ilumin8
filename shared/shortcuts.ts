export const shortcutActions = [
  'previewPrevious', 'previewNext', 'livePrevious', 'liveNext', 'goLive', 'toggleOutput', 'clearOutput', 'blackOutput'
] as const;

export type ShortcutAction = typeof shortcutActions[number];
// An omitted action inherits its default. A null override explicitly unassigns it.
export type KeyBindings = Partial<Record<ShortcutAction, string | null>>;

export function shortcutDefaults(onMac: boolean): KeyBindings {
  return {
    previewPrevious: 'ArrowUp', previewNext: 'ArrowDown', livePrevious: 'ArrowLeft', liveNext: 'ArrowRight',
    goLive: (onMac ? 'Meta' : 'Control') + '+Enter', clearOutput: 'KeyC', blackOutput: 'KeyB'
  };
}

export function shortcutBinding(event: KeyboardEvent) {
  if (!event.code || /^(?:Control|Alt|Shift|Meta)(?:Left|Right)$/.test(event.code)) return '';
  return [
    event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', event.code
  ].filter(Boolean).join('+');
}

export function shortcutLabel(binding: string | null | undefined, mac = false) {
  if (!binding) return '—';
  const keys: Record<string, string> = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space'
  };
  const modifiers: Record<string, string> = mac
    ? { Control: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘', Enter: '↩', Backspace: '⌫', Delete: '⌦', Tab: '⇥' }
    : { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };
  return binding.split('+').map(key => modifiers[key] ?? keys[key] ?? key.replace(/^(Key|Digit)/, '')).join(mac ? '' : ' + ');
}
