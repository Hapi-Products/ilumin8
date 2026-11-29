import type { SettingsPanel } from './Settings';

const entries: Record<SettingsPanel, [id: string, title: string, ...keywords: string[]][]> = {
  appearance: [
    ['appearance-mode', 'Appearance', 'Light', 'Dark', 'System'],
    ['accent', 'Accent color', 'Tint', 'Automatic'],
    ['interface-language', 'Interface language', 'English', 'Română'],
    ['section-labels', 'Highlight song section labels', 'Song section highlight color'],
    ['audience-logo', 'Audience logo', 'Church logo', 'Ilumin8 logo', 'Logo background', 'Logo drop shadow'],
    ['payment-slide', 'Payment slide', 'Choose payment image', 'Zelle'],
    ['songTextEffects-shadow', 'Song text shadow', 'Song text effects', 'Text shadow'],
    ['songTextEffects-outline', 'Song text outline', 'Song text effects', 'Text outline'],
    ['scriptureTextEffects-shadow', 'Scripture text shadow', 'Scripture text effects', 'Bible', 'Text shadow'],
    ['scriptureTextEffects-outline', 'Scripture text outline', 'Scripture text effects', 'Bible', 'Text outline']
  ],
  profiles: [
    ['profile-name', 'Profile name'],
    ['profile-language', 'Default content language'],
    ['profile-font', 'Font', 'Typeface'],
    ['schedule-date', 'Service date and time', 'Schedule date format']
  ],
  bible: [
    ['scripture-picker', 'Scripture picker', 'Columns', 'Dropdowns', 'VerseVIEW'],
    ['import-bible', 'Import translation', 'Bible translations', 'VerseVIEW', 'Zefania'],
    ['primary-bible', 'Primary Bible'],
    ['secondary-bible', 'Second translation', 'Bilingual'],
    ['bible-style', 'Verse appearance', 'Slide text color', 'Scripture font', 'Bold', 'Italic'],
    ['scripture-church-name', 'Church name on scripture slides', 'Footer']
  ],
  library: [['song-folder', 'Shared song library', 'Sync folder', 'OneDrive', 'iCloud Drive', 'Google Drive', 'Dropbox'], ['song-inbox', 'Song import folder', 'Watched folder', 'Incompatible Files']],
  displays: [
    ['display-roles', 'Display roles', 'Audience', 'Online', 'Stage', 'Projector', 'Start displays', 'Save setup', 'Identify'],
    ['stage-options', 'Stage options', 'Timer', 'Countdown', 'Clock with seconds', 'Show next cue'],
    ['display-layouts', 'Advanced layouts', 'Lower third', 'Stacked translations']
  ],
  backgrounds: [['wallpapers', 'Wallpapers', 'Wallpaper', 'Import wallpapers…', 'Background image', 'Video']],
  features: [['song-file-marker', 'Require a marker in song filenames', 'NV', 'Song filename marker'], ['display-launch', 'Open live displays', 'When a cue goes live', 'Close live displays after the last song cue'], ['resurse', 'Search Resurse Creștine'], ['workspace-layout', 'Save workspace layout', 'library', 'schedule']],
  shortcuts: [
    ['keyboard-shortcuts', 'Enable shortcuts', 'Keyboard shortcuts', 'Change shortcut', 'Go Live'],
    ['bluetooth', 'Enable presentation remote', 'Bluetooth', 'Page Up', 'Page Down'],
    ['phone-clicker', 'Phone clicker', 'Create pairing QR code', 'Network settings']
  ],
  api: [
    ['stati-account', 'Stați account', 'Pair', 'Sign out', 'Sync', 'Delete account'],
    ['developer-api', 'Developer API', 'API access', 'Network with TLS', 'Pair a device', 'Paired devices']
  ],
  backup: [['create-backup', 'Create backup'], ['restore-backup', 'Restore workspace']],
  updates: [['app-updates', 'Check for updates', 'Restart and update'], ['launch-at-login', 'Open Ilumin8 at login', 'Startup']]
};

export function settingsIndex(panel: SettingsPanel, t: (label: string) => string) {
  return entries[panel].map(([id, title, ...keywords]) => ({ id, title: t(title), keywords: [title, ...keywords, ...keywords.map(t)] }));
}

export function settingsSearchWords(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
