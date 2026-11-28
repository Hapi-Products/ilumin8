import { WebSocket } from 'ws';
import type { Action, Deck, Device, Display, Item, Presentation, Profile, Schedule, Translation, Verse, VerseQuery } from '../shared/contracts.js';
export type * from '../shared/contracts.js';

export type PresentationStatus = Pick<Presentation, 'revision'> & Partial<Omit<Presentation, 'revision'>>;
export type Pairing = { device: Device; token: string };
export type IntegrationEvent =
  | { type: 'presentation'; data: PresentationStatus }
  | { type: 'connected' | 'schedules' | 'profiles' | 'library' | 'translations' | 'displays' };

export class Ilumin8ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'Ilumin8ApiError';
  }
}

export class Ilumin8Client {
  private readonly address: string;
  get url() { return new URL(this.address); }

  constructor(address: string, private readonly token?: string) {
    this.address = new URL(address).href;
    if (this.url.username || this.url.password || this.url.pathname !== '/' || this.url.search || this.url.hash) {
      throw new Error('Provide the Ilumin8 API address shown in Settings.');
    }
    if (this.url.protocol !== 'https:' && !(this.url.protocol === 'http:' && this.url.hostname === '127.0.0.1')) {
      throw new Error('Network connections require HTTPS.');
    }
  }

  private endpoint(path: string, values?: Record<string, string | number | undefined>) {
    const url = new URL('/v1/' + path, this.url);
    for (const [key, value] of Object.entries(values ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url;
  }

  private async request<T>(url: URL, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Ilumin8ApiError(response.status, typeof data.error === 'string' ? data.error : 'Ilumin8 rejected the request.');
    return data as T;
  }

  pair(code: string) { return this.request<Pairing>(this.endpoint('pair'), 'POST', { code }); }
  songs(query?: string) { return this.request<Item[]>(this.endpoint('songs', { q: query })); }
  translations() { return this.request<Translation[]>(this.endpoint('bible/translations')); }
  chapters(translation: string, book: number) { return this.request<number[]>(this.endpoint('bible/chapters', { translation, book })); }
  verses(query: VerseQuery) {
    const { query: q, ...reference } = query;
    return this.request<Verse[]>(this.endpoint('bible/verses', { ...reference, q }));
  }
  schedules(profile?: string) { return this.request<Schedule[]>(this.endpoint('schedules', { profile })); }
  schedule(id: string) { return this.request<Schedule>(this.endpoint('schedules/' + encodeURIComponent(id))); }
  profiles() { return this.request<Profile[]>(this.endpoint('profiles')); }
  saveSchedule(schedule: Omit<Schedule, 'id'> & { id?: string }) { return this.request<Schedule>(this.endpoint('schedules'), 'POST', schedule); }
  deleteSchedule(id: string) { return this.request<{ deleted: true }>(this.endpoint('schedules/' + encodeURIComponent(id)), 'DELETE'); }
  status() { return this.request<PresentationStatus>(this.endpoint('status')); }
  preview() { return this.request<Deck | null>(this.endpoint('preview')); }
  displays() { return this.request<Display[]>(this.endpoint('displays')); }
  control(action: 'preview', payload: Deck | null): Promise<PresentationStatus>;
  control(action: 'jump', payload: number): Promise<PresentationStatus>;
  control(action: 'take', payload?: Deck): Promise<PresentationStatus>;
  control(action: Exclude<Action, 'preview' | 'jump' | 'take'>): Promise<PresentationStatus>;
  control(action: Action, payload?: Deck | null | number) {
    return this.request<PresentationStatus>(this.endpoint('live'), 'POST', { action, payload });
  }

  events(handlers: { event: (event: IntegrationEvent) => void; error: (error: Error) => void; closed?: (code: number) => void }) {
    if (!this.token) throw new Error('Pair the device first.');
    const address = this.endpoint('events');
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(address, { headers: { Authorization: 'Bearer ' + this.token }, handshakeTimeout: 10000, maxPayload: 32 * 1024 * 1024 });
    socket.on('message', message => {
      let event;
      try { event = JSON.parse(String(message)) as IntegrationEvent; }
      catch { handlers.error(new Error('Ilumin8 returned an invalid event.')); return; }
      handlers.event(event);
    });
    socket.on('error', handlers.error);
    socket.on('close', code => handlers.closed?.(code));
    return () => socket.close(1000);
  }
}
