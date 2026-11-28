import type { SettingsPanel } from './Settings';

const entries: Record<SettingsPanel, [id: string, title: string, ...keywords: string[]][]> = {
  appearance: [
    ['appearance-mode', 'Appearance', 'Light', 'Dark', 'System'],
    ['accent', 'Accent color', 'Tint', 'Automatic'],
    ['interface-language', 'Interface language', 'English', 'Română'],
    ['section-labels', 'Highlight song section labels', 'Song section highlight color'],
    ['audience-logo', 'Audience logo', 'Choose logo', 'Reset logo'],
    ['songTextEffects-shadow', 'Song text shadow', 'Song text effects', 'Text shadow'],
    ['songTextEffects-outline', 'Song text outline', 'Song text effects', 'Text outline'],
    ['scriptureTextEffects-shadow', 'Scripture text shadow', 'Scripture text effects', 'Bible', 'Text shadow'],
    ['scriptureTextEffects-outline', 'Scripture text outline', 'Scripture text effects', 'Bible', 'Text outline']
  ],
  profiles: [
    ['profile-name', 'Profile name'],
    ['profile-language', 'Default content language'],
    ['profile-font', 'Font', 'Typeface']
  ],
  bible: [
    ['scripture-picker', 'Scripture picker', 'Columns', 'Dropdowns', 'VerseVIEW'],
    ['import-bible', 'Import translation', 'Bible translations', 'VerseVIEW', 'Zefania'],
    ['primary-bible', 'Primary Bible'],
    ['secondary-bible', 'Second translation', 'Bilingual'],
    ['bible-style', 'Verse appearance', 'Slide text color', 'Scripture font', 'Bold', 'Italic', 'Publisher attribution']
  ],
  library: [['song-folder', 'Shared song library', 'Sync folder', 'OneDrive', 'iCloud Drive']],
  displays: [
    ['display-roles', 'Display roles', 'Audience', 'Online', 'Stage', 'Projector', 'Start displays', 'Save setup', 'Identify'],
    ['stage-options', 'Stage options', 'Timer', 'Countdown', 'Clock with seconds', 'Show next cue'],
    ['display-layouts', 'Advanced layouts', 'Lower third', 'Stacked translations']
  ],
  backgrounds: [['wallpapers', 'Wallpapers', 'Wallpaper', 'Import wallpapers…', 'Background image', 'Video']],
  features: [['resurse', 'Search Resurse Creștine']],
  shortcuts: [
    ['keyboard-shortcuts', 'Enable shortcuts', 'Keyboard shortcuts', 'Change shortcut', 'Go Live'],
    ['bluetooth', 'Enable presentation remote', 'Bluetooth', 'Page Up', 'Page Down'],
    ['phone-clicker', 'Phone clicker', 'Create pairing QR code', 'Network settings']
  ],
  api: [
    ['stati-account', 'Stați account', 'Pair', 'Sign out', 'Sync'],
    ['developer-api', 'Developer API', 'API access', 'Network with TLS', 'Pair a device', 'Paired devices']
  ],
  backup: [['create-backup', 'Create backup'], ['restore-backup', 'Restore workspace']],
  updates: [['app-updates', 'Check for updates', 'Restart and update']]
};

export function settingsIndex(panel: SettingsPanel, t: (label: string) => string) {
  return entries[panel].map(([id, title, ...keywords]) => ({ id, title: t(title), keywords: [title, ...keywords, ...keywords.map(t)] }));
}

export function settingsSearchWords(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
