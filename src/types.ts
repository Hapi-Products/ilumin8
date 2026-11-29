import type { Audience, Bootstrap as SharedBootstrap, Presentation, Settings } from '../shared/contracts';
import type { ScriptureVerseReference } from './bible-reference';
export type * from '../shared/contracts';
export type Bootstrap = SharedBootstrap & { recentBibleReferences: ScriptureVerseReference[] };

type WorkspaceEvent =
  | { type: 'presentation'; data: Presentation }
  | { type: 'appearance'; dark: boolean }
  | { type: 'system-accent'; accent?: string }
  | { type: 'app-update'; data: UpdateState }
  | { type: 'configuration'; settings: Settings }
  | { type: 'settings-panel'; panel: string; target?: string }
  | { type: 'settings-visibility'; visible: boolean }
  | { type: 'library-docked'; tab: Settings['libraryTab'] }
  | { type: 'new-library-song' | 'new-library-item' }
  | { type: 'operator-error'; message: string }
  | { type: 'open-inbox-song' }
  | { type: 'song-inbox' }
  | { type: 'stage-timer'; timerEndAt: number | null }
  | { type: 'stati'; status: StatiStatus }
  | { type: 'displays' | 'library' | 'profiles' | 'schedules' | 'translations' | 'settings' | 'display-settings' | 'new-schedule' | 'import-songs' | 'import-media' | 'song-folder' | 'wallpapers' | 'wallpaper-list' | 'show-guide' | 'show-updates' | 'show-phone-remote' | 'save-workspace-layout' | 'toggle-output' | 'take-preview' | 'return-preview' | 'next-cue' | 'previous-cue' | 'clear-output' | 'search-scripture' | 'phone-participants' };
export type StatiProfile = { firstName: string; lastInitial?: string; avatar?: string };
export const statiProfileName = (person: StatiProfile) => person.firstName + (person.lastInitial ? ' ' + person.lastInitial + '.' : '');
export type StatiStatus = {
  paired: boolean; name: string | null; profile?: StatiProfile;
  invitation?: { url: string; expiresAt: number; qr?: string };
  sources: { id: string; name: string }[];
  source: string | null; publish: boolean; busy: boolean; lastSync: number | null; error: string;
  sourcesAvailable: boolean;
};
export type PhoneParticipant = {
  id: string; firstName: string; avatar?: string; access: 'control' | 'view' | 'blocked';
  scheduleAccess: boolean; timerAccess: boolean; slideAccess?: boolean; online: boolean; verified: boolean;
};
export type PhoneRemoteStatus = {
  enabled: boolean;
  configured: boolean;
  participants?: PhoneParticipant[];
  requiresProfile?: boolean;
  paired: number;
  inviteExpiresAt: number | null;
  approvalRequests: { id: string; requestedAt: number; label?: string; scheduleAccess?: boolean; slideAccess?: boolean; timerAccess?: boolean }[];
};
export type PhoneRemoteInvitation = { url: string; expiresAt: number; qr: string };
export type UpdateState = {
  version: string;
  phase: 'idle' | 'disabled' | 'checking' | 'downloading' | 'current' | 'ready' | 'installing' | 'error';
  message: string;
  nextVersion?: string;
  percent?: number;
};
export type SongInboxStatus = { folder: string | null; notice?: string };
export type SongFolderStatus = {
  connected: { folder: string; provider: string } | null;
  choices: { id: string; label: string; provider: string }[];
  ready: boolean;
  songs: number;
  conflicts: number;
  skipped: number;
  pending: number;
  error: string | null;
};
type Reply = { ok: true; value: unknown } | { ok: false; error: string };
declare global {
  interface Window {
    ilumin8?: { call: (method: string, data?: unknown) => Promise<Reply>; on: (fn: (event: WorkspaceEvent) => void) => () => void };
    audience?: { close: () => void; snapshot: () => Promise<Audience | null>; on: (fn: (event: Audience) => void) => () => void };
  }
}
export async function call<T>(method: string, data?: unknown): Promise<T> {
  if (!window.ilumin8) throw new Error('Start Ilumin8 from the desktop application.');
  const response = await window.ilumin8.call(method, data);
  if (!response.ok) throw new Error(response.error);
  return response.value as T;
}
export const mediaUrl = (id: string) => 'ilumin8-media://asset/' + id;
export const brandIcon = './ilumin8.png';
export const newId = () => crypto.randomUUID();
