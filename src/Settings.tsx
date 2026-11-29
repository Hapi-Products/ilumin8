import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { onMac } from './platform';
import { ArrowDown, BookOpen, Braces, ClipboardCopy, FolderOpen, HardDrive, Image as ImageIcon, Keyboard, Layers, Monitor, Palette, Plus, Search, Trash2 } from './icons';
import { ApplicationUpdates } from './ApplicationUpdates';
import { Dialog, FontField, IconButton, LanguageField } from './components';
import { useText } from './locale';
import { SettingsAction } from './SettingsAction';
import { BibleSelection, BibleTranslationStyle } from './BiblesSettings';
import { shortcutActions, shortcutBinding, shortcutDefaults, shortcutLabel, type ShortcutAction } from '../shared/shortcuts';
import { DisplayControl } from './DisplayControl';
import { ServiceScheduleDates } from './ServiceScheduleDates';
import { SongInboxSettings } from './SongInboxSettings';
import { WallpaperSettings } from './WallpaperGallery';
import { StatiSettings } from './StatiSettings';
import { PhoneRemoteSettings } from './PhoneRemoteSettings';
import { call, newId, statiProfileName, type StatiProfile, type ApiConfig, type ApiStatus, type Bootstrap, type Display, type Kind, type Media, type Profile, type Scope, type Settings, type SongFolderStatus } from './types';
import symbols from '../app/sf-symbols.json';
import { settingsIndex, settingsSearchWords } from './settings-search';

const panels = [
  ['appearance', 'Appearance & language', Palette, symbols.Palette], ['profiles', 'Service profiles', Layers, symbols.Layers],
  ['bible', 'Bibles', BookOpen, symbols.BookOpen], ['library', 'Libraries', FolderOpen, symbols.FolderOpen],
  ['displays', 'Displays', Monitor, symbols.Monitor], ['backgrounds', 'Backgrounds', ImageIcon, symbols.Image],
  ['features', 'Features', Layers, symbols.Layers], ['shortcuts', 'Controls', Keyboard, symbols.Keyboard], ['api', 'Integrations', Braces, symbols.Braces],
  ['backup', 'Backup & restore', HardDrive, symbols.HardDrive], ['updates', 'Updates', ArrowDown, symbols.ArrowDown]
] as const;
export type SettingsPanel = typeof panels[number][0];
export function resolveSettingsPanel(value: unknown): SettingsPanel {
  return panels.find(([id]) => id === value)?.[0] ?? 'appearance';
}
export function settingsSidebarSections(translate: (text: string) => string) {
  return panels.map(([id, title, , symbol]) => ({ id, title: translate(title), symbol, destinations: settingsIndex(id, translate) }));
}

const descriptions: Record<Scope, string> = {
  'library:read': 'Read songs', 'bible:read': 'Read Bible translations and verses', 'schedule:read': 'Read schedules and profiles',
  'schedule:write': 'Create, edit, and delete schedules', 'status:read': 'Read live status and slides', 'preview:read': 'Read Preview slides',
  'displays:read': 'Read connected displays', 'live:control': 'Control audience output'
};

function Integrations({ scopes }: { scopes: Scope[] }) {
  const t = useText();
  const [status, setStatus] = useState<ApiStatus>({ url: null, devices: [] });
  const [mode, setMode] = useState<ApiConfig['mode']>('off');
  const [port, setPort] = useState(4778);
  const [host, setHost] = useState('');
  const [address, setAddress] = useState('');
  const [certificate, setCertificate] = useState('');
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [checked, setChecked] = useState<Scope[]>(['status:read']);
  const [invite, setInvite] = useState<{ code: string; expiresAt: number } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    function refresh() { void call<ApiStatus>('apiStatus').then(value => { if (current) setStatus(value); }).catch(error => { if (current) setMessage(error.message); }); }
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => { current = false; clearInterval(timer); };
  }, []);
  async function run(action: () => Promise<void>) {
    setMessage('');
    setBusy(true);
    try { await action(); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="settings-stack">
    <p className="muted">{t('The Ilumin8 API lets another app read schedules or control the live presentation. Each device gets only the permissions you approve.')}</p>
    <div className="button-line"><strong>{status.url ? t('API running') : t('API off')}</strong>
      {status.url && <code>{status.url}</code>}
      {status.url && <IconButton label={t('Copy API address')} onClick={() => void run(async () => { await call('copy', status.url); setMessage(t('Address copied.')); })}><ClipboardCopy size={16} /></IconButton>}
    </div>
    {status.url ? <SettingsAction name="Square" label={t('Stop API')} disabled={busy} onClick={() => void run(async () => { setStatus(await call('apiStart', { mode: 'off' })); setMode('off'); setInvite(null); })} /> : <>
      <div className="fields-row">
        <label className="field grow">{t('API access')}<select aria-label={t('API access')} value={mode} onChange={event => setMode(event.target.value as ApiConfig['mode'])}>
          <option value="off">{t('Off')}</option><option value="local">{t('This computer only')}</option><option value="network">{t('Network with TLS')}</option>
        </select></label>
        {mode !== 'off' && <label className="field">{t('Port')}<input type="number" min={1024} max={65535} value={port} onChange={event => setPort(Number(event.target.value))} /></label>}
      </div>
      {mode === 'network' && <>
        <label className="field">{t('Network interface IP address')}<input value={host} placeholder="192.168.1.20" onChange={event => setHost(event.target.value)} /></label>
        <label className="field">{t('Certificate hostname (optional)')}<input value={address} placeholder="clicker.example.org" onChange={event => setAddress(event.target.value)} /></label>
        <div className="button-line">
          <SettingsAction name={certificate ? 'Check' : 'FolderOpen'} symbol={certificate ? 'checkmark.seal.fill' : 'checkmark.seal'} label={t('Choose TLS certificate')} disabled={busy} onClick={() => void run(async () => { const file = await call<string | undefined>('tlsFile', 'certificate'); if (file) setCertificate(file); })} />
          <SettingsAction name={key ? 'Check' : 'FolderOpen'} symbol={key ? 'key.fill' : 'key'} label={t('Choose TLS key')} disabled={busy} onClick={() => void run(async () => { const file = await call<string | undefined>('tlsFile', 'key'); if (file) setKey(file); })} />
        </div>
        <p className="muted">{t('Use a certificate your devices trust. If you enter its hostname, it must point to this computer on the local network.')}</p>
      </>}
      {mode !== 'off' && <SettingsAction name="Play" label={t('Start API')} className="primary" disabled={busy || port < 1024 || port > 65535 || (mode === 'network' && (!host || !certificate || !key))} onClick={() => void run(async () => {
        setStatus(await call('apiStart', mode === 'local' ? { mode, port } :
          { mode, port, host: host.trim(), address: address.trim() || undefined, certificate, key }));
      })} />}
    </>}
    {status.url && <>
      <hr />
      <h3>{t('Pair a device')}</h3>
      <p className="muted">{t('Enter the API address and one-time pairing code in the other app. You can revoke the device’s access here.')}</p>
      <label className="field">{t('Device name')}<input value={name} onChange={event => setName(event.target.value)} maxLength={100} /></label>
      <div className="permission-list">{scopes.map(scope => <label className="check" key={scope}>
        <input type="checkbox" checked={checked.includes(scope)} onChange={event => setChecked(current => event.target.checked ? [...current, scope] : current.filter(key => key !== scope))} />{t(descriptions[scope])}
      </label>)}</div>
      <SettingsAction name="Plus" label={t('Create pairing code')} disabled={!name.trim() || !checked.length || busy} onClick={() => void run(async () => { setInvite(await call('apiInvite', { name, scopes: checked })); })} />
      {invite && <div className="pairing-code">
        <code>{invite.code}</code><IconButton label={t('Copy pairing code')} onClick={() => void run(async () => { await call('copy', invite.code); setMessage(t('Pairing code copied.')); })}><ClipboardCopy size={16} /></IconButton>
        <span>{t('One use. Expires at')} {new Date(invite.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
      </div>}
    </>}
    <hr /><h3>{t('Paired devices')}</h3>
    {status.devices.length === 0 && <p className="muted">{t('No devices paired.')}</p>}
    {status.devices.map(device => <div className="setting-record" key={device.id}><div><strong>{device.name}</strong><p className="muted">{device.scopes.map(scope => t(descriptions[scope])).join(' · ')}</p></div>
      <SettingsAction name="X" label={t('Revoke')} className="danger" disabled={busy} onClick={() => void run(async () => { setStatus(await call('apiRevoke', device.id)); })} /></div>)}
    {message && <p role="status">{message}</p>}
  </div>;
}

function SongFolderSettings() {
  const t = useText();
  const [status, setStatus] = useState<SongFolderStatus>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void call<SongFolderStatus>('songFolderStatus').then(value => {
        if (mounted) setStatus(value);
      }).catch(error => { if (mounted) setProblem(error.message); });
    };
    refresh();
    const unsubscribe = window.ilumin8?.on(event => { if (event.type === 'song-folder') refresh(); });
    return () => { mounted = false; unsubscribe?.(); };
  }, []);
  async function run(method: string, value?: string) {
    setBusy(true);
    setProblem('');
    try {
      const next = await call<SongFolderStatus | undefined>(method, value);
      if (next) setStatus(next);
    } catch (error) { setProblem((error as Error).message); }
    finally { setBusy(false); }
  }
  const connected = status?.connected;
  const [provider, setProvider] = useState('');
  return <section className="preferences-group shared-folder-group" data-setting="song-folder" tabIndex={-1} aria-label={t('Shared song library')}>
    <div className="setting-record">
      <div className="settings-row-copy">
        <strong>{t('Shared song library')}</strong>
        <p className="muted" title={connected?.folder}>
          {connected ? t(connected.provider) + ' · ' + (status.ready ? status.songs.toLocaleString() + ' ' + t('Songs').toLowerCase() : t('Waiting for the song folder'))
            : t('Connect a synced folder from iCloud Drive, OneDrive, Google Drive, or Dropbox.')}
        </p>
      </div>
      {connected ? <div className="button-line">
        <SettingsAction name="ArrowDown" symbol="arrow.clockwise" label={t('Check for changes')} disabled={busy} onClick={() => void run('checkSongFolder')} />
        <SettingsAction name="FolderOpen" label={t('Open song folder')} disabled={busy || !status.ready} onClick={() => void run('openSongFolder')} />
        <SettingsAction name="X" label={t('Disconnect')} disabled={busy} onClick={() => void run('disconnectSongFolder')} />
      </div> : <div className="button-line">
        <select value={provider} aria-label={t('Sync folder')} onChange={event => setProvider(event.target.value)}>
          <option value="">{t('Choose a folder…')}</option>
          {status?.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
          <option value="choose">{t('Choose synced folder…')}</option>
        </select>
        <SettingsAction name="Plus" label={t('Connect song folder')} disabled={busy || !status || !provider}
          onClick={() => void run('connectSongFolder', provider)} />
      </div>}
    </div>
    {connected && (Boolean(status.pending || status.conflicts || status.skipped)) && <div className="setting-record">
      <small className="muted">{[
        status.pending && t('Changes waiting to save') + ' · ' + status.pending,
        status.conflicts && t('Conflict copies') + ' · ' + status.conflicts,
        status.skipped && t('Files skipped') + ' · ' + status.skipped
      ].filter(Boolean).join(' / ')}</small>
    </div>}
    {(problem || status?.error) && <p role="alert" className="form-error">{problem || status?.error}</p>}
  </section>;
}

const accentChoices = [
  ['', 'Automatic'], ['#c28b24', 'Gold'], ['#007aff', 'Blue'], ['#7955c7', 'Purple'],
  ['#bc447e', 'Pink'], ['#b84535', 'Red'], ['#328259', 'Green'], ['#6d7483', 'Graphite']
] as const;
const shortcutNames: Record<ShortcutAction, string> = {
  previewPrevious: 'Previous lyric part or slide', previewNext: 'Next lyric part or slide',
  livePrevious: 'Previous live slide', liveNext: 'Next live slide', goLive: 'Take Preview live',
  toggleOutput: 'Turn displays on or off', clearOutput: 'Clear live slide', blackOutput: 'Black screen'
};

export function SettingsDialog({ model, start, close, patch, refresh, displaysChanged, onSelectPanel, searchTarget, nativeSidebar, visible = true, account }: {
  model: Bootstrap; start: SettingsPanel; close: () => void; patch: (value: Partial<Settings>) => Promise<void>;
  refresh: () => Promise<void>; displaysChanged: (displays: Display[]) => void;
  onSelectPanel?: (panel: SettingsPanel, target?: string) => void; searchTarget?: { id: string }; nativeSidebar?: boolean; visible?: boolean; account?: StatiProfile;
}) {
  const t = useText();
  const [modalPanel, setModalPanel] = useState(start);
  const [search, setSearch] = useState('');
  const windowMode = !!onSelectPanel;
  const pinnedHeading = windowMode && onMac;
  const panel = windowMode ? start : modalPanel;
  const headingId = useId();
  const body = useRef<HTMLDivElement>(null);
  const pageHeading = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [profile, updateProfile] = useState<Profile>(() => structuredClone(model.profiles.find(profile => profile.id === model.settings.profileId) ?? model.profiles[0]));
  useEffect(() => {
    if (panel === 'profiles') {
      updateProfile(structuredClone(model.profiles.find(candidate => candidate.id === model.settings.profileId) ?? model.profiles[0]));
    }
  }, [panel, model.settings.profileId]);
  const [language, setLanguage] = useState(profile.language);
  const [licensed, setLicensed] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [removeId, setRemoveId] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [editedTranslation, setEditedTranslation] = useState('');
  const [binding, setBinding] = useState<ShortcutAction>();
  const [apiExpanded, setApiExpanded] = useState(false);
  const profileForm = useId();
  const [library, setLibrary] = useState<{ kind: Kind; count: number }[]>([]);
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    setMessage('');
    setProblem('');
    setBinding(undefined);
    setRemoveId('');
    setShowImport(false);
  }, [panel]);
  useLayoutEffect(() => {
    if (!searchTarget || !body.current) return;
    const content = body.current;
    if (searchTarget.id === 'developer-api') setApiExpanded(true);
    if (searchTarget.id === 'bible-style' && model.translations[0]) setEditedTranslation(previous => previous || model.translations[0].id);
    if (searchTarget.id === 'import-bible') setShowImport(true);
    let highlight: HTMLElement | null = null;
    const frame = requestAnimationFrame(() => {
      highlight = content.querySelector<HTMLElement>(`[data-setting="${CSS.escape(searchTarget.id)}"]`) ?? pageHeading.current;
      if (!highlight) return;
      let disclosure = highlight.closest('details');
      while (disclosure) {
        disclosure.open = true;
        disclosure = disclosure.parentElement?.closest('details') ?? null;
      }
      highlight.setAttribute('data-search-highlight', '');
      highlight.scrollIntoView({ block: 'center' });
      highlight.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      highlight?.removeAttribute('data-search-highlight');
    };
  }, [panel, searchTarget, model.translations]);
  function setPanel(next: SettingsPanel) {
    if (onSelectPanel) onSelectPanel(next);
    else setModalPanel(next);
    setSearch('');
  }
  useEffect(() => {
    if (panel !== 'library') return;
    let active = true;
    const refreshCounts = () => {
      void call<{ kind: Kind; count: number }[]>('libraryInfo').then(value => { if (active) setLibrary(value); })
        .catch(error => { if (active) setProblem(error.message); });
    };
    refreshCounts();
    const unsubscribe = window.ilumin8?.on(event => { if (event.type === 'library') refreshCounts(); });
    return () => { active = false; unsubscribe?.(); };
  }, [panel]);
  const update = (patch: Partial<Profile>) => updateProfile(value => ({ ...value, ...patch }));
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    setProblem('');
    try { await operation(); return true; }
    catch (error) { setProblem((error as Error).message); return false; }
    finally { setBusy(false); }
  }
  const title = panels.find(candidate => candidate[0] === panel)![1];
  const { settings, translations, profiles, displays } = model;
  const activeProfile = profiles.find(candidate => candidate.id === settings.profileId) ?? profiles[0];
  const existingProfile = profiles.some(candidate => candidate.id === profile.id);
  const bindings = { ...shortcutDefaults(onMac), ...settings.keyBindings };
  const shortcutHint = useId();
  const words = settingsSearchWords(search);
  const matches = (...values: string[]) => {
    const candidates = values.flatMap(settingsSearchWords);
    return words.every(word => candidates.some(candidate => candidate.startsWith(word)));
  };
  const results = words.length ? settingsSidebarSections(t).flatMap(section => [
    ...section.destinations.filter(result => matches(result.title, ...result.keywords)).map(result => ({ ...result, panel: section.id, section: section.title, target: result.id })),
    ...(matches(section.title) ? [{ id: section.id, panel: section.id, section: '', title: section.title, target: undefined }] : [])
  ]) : [];
  function openResult(result: typeof results[number]) {
    onSelectPanel?.(result.panel, result.target);
    setSearch('');
  }
  const [churchName, setChurchName] = useState<string>();
  const sidebar = nativeSidebar ? <div className="settings-sidebar-reserve" aria-hidden="true" /> : <nav aria-label={t('Settings')}>
        {windowMode && <label className="settings-search"><Search size={14} /><input type="search" ref={searchInput} aria-label={t('Search settings')} placeholder={t('Search settings')} value={search} onChange={event => setSearch(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && results[0]) { event.preventDefault(); openResult(results[0]); } }} /></label>}
        {account && !words.length && <button className="settings-sidebar-account" type="button" onClick={() => setPanel('api')}>
          <span className="settings-sidebar-avatar" aria-hidden="true">
            {account.avatar ? <img alt="" src={account.avatar} /> : Array.from(account.firstName)[0]?.toLocaleUpperCase()}
          </span>
          <span><strong dir="auto">{statiProfileName(account)}</strong><small>{t('Stați account')}</small></span>
        </button>}
        {words.length ? results.map(result => <button className="settings-search-result" type="button" key={result.id} onClick={() => openResult(result)}>
          <span>{result.title}</span>{result.section && <small>{result.section}</small>}
        </button>) : panels.map(([id, label, Icon]) => <button type="button" aria-current={panel === id ? 'page' : undefined} className={panel === id ? 'selected-row' : ''} key={id} onClick={() => setPanel(id)}><span className="settings-nav-icon"><Icon size={17} /></span>{t(label)}</button>)}
        {!!words.length && !results.length && <p className="muted settings-empty-search" role="status">{t('No matching settings')}</p>}
      </nav>;
  const heading = <div className="settings-page-heading" ref={pageHeading} tabIndex={-1}>
          <h3 id={headingId}>{t(title)}</h3>
          <div className="button-line settings-heading-actions">
            {panel === 'profiles' && <>
              <SettingsAction name="Plus" label={t('Create profile')} onClick={() => {
                setRemoveId(''); updateProfile({ id: newId(), name: '', language: activeProfile.language, theme: activeProfile.theme, font: 'System', transition: 'cut' });
              }} />
              <SettingsAction name="Trash2" label={t('Delete profile')} className="danger" disabled={busy || !existingProfile || profiles.length === 1}
                onClick={() => setRemoveId(profile.id)} />
              <SettingsAction name="Check" label={t('Save')} type="submit" form={profileForm} className="primary" disabled={busy || !profile.name.trim()} />
            </>}
            {panel === 'bible' && <SettingsAction name={showImport ? 'X' : 'Plus'} label={t(showImport ? 'Cancel import' : 'Import translation')} onClick={() => {
              setShowImport(!showImport);
              setLicensed(false);
            }} />}
            {panel === 'library' && <SettingsAction name="FolderOpen" label={t('Open workspace folder')} onClick={() => void run(() => call('openLibraryFolder'))} />}
            {panel === 'shortcuts' && settings.shortcuts &&
              <SettingsAction name="ArrowDown" symbol="arrow.counterclockwise" label={t('Reset shortcuts')} disabled={busy || !Object.keys(settings.keyBindings ?? {}).length}
                onClick={() => { setBinding(undefined); void run(() => patch({ keyBindings: {} })); }} />}
          </div>
        </div>;
  const form = <div className="settings-body" ref={body} data-panel={panel}>
        {!pinnedHeading && heading}
        {panel === 'features' && <div className="settings-stack">
          <div className="preferences-group" data-setting="song-file-marker" tabIndex={-1}>
            <label className="settings-toggle setting-record"><span>{t('Require a marker in song filenames')}</span>
              <input type="checkbox" role="switch" checked={settings.songInboxUseMarker} disabled={busy}
                onChange={event => void run(() => patch({ songInboxUseMarker: event.target.checked }))} />
            </label>
            {settings.songInboxUseMarker && <label className="field">{t('Song filename marker')}
              <input key={settings.songInboxMarker} defaultValue={settings.songInboxMarker} maxLength={24} disabled={busy}
                onBlur={event => {
                  const marker = event.target.value.trim();
                  if (marker && marker !== settings.songInboxMarker) void run(() => patch({ songInboxMarker: marker }));
                  else event.target.value = settings.songInboxMarker;
                }} />
            </label>}
          </div>
          <div className="preferences-group" data-setting="display-launch" tabIndex={-1}>
            <label className="field">{t('Open live displays')}
              <select value={settings.displayLaunch} disabled={busy} onChange={event => {
                const value = event.target.value as Settings['displayLaunch'];
                void run(() => patch({ displayLaunch: value }));
              }}>
                <option value="manual">{t('Manually')}</option>
                <option value="on-live">{t('When a cue goes live')}</option>
                <option value="always">{t('When Ilumin8 opens')}</option>
              </select>
            </label>
            <label className="field settings-toggle"><span>{t('Close live displays after the last song cue')}</span>
              <input type="checkbox" role="switch" checked={settings.stopDisplaysAtSongEnd} disabled={busy}
                onChange={event => void run(() => patch({ stopDisplaysAtSongEnd: event.target.checked }))} />
            </label>
          </div>
          <div className="preferences-group">
            <label className="field settings-toggle" data-setting="resurse" tabIndex={-1}>
              <span>{t('Search Resurse Creștine')}</span>
              <input type="checkbox" role="switch" checked={settings.resurseCrestine}
                disabled={busy} onChange={event => void run(() => patch({ resurseCrestine: event.target.checked }))} />
            </label>
            <label className="field settings-toggle" data-setting="workspace-layout" tabIndex={-1}>
              <span>{t('Save workspace layout')}</span>
              <input type="checkbox" role="switch" checked={settings.saveWorkspaceLayout}
                disabled={busy} onChange={event => void run(() => patch({ saveWorkspaceLayout: event.target.checked }))} />
            </label>
          </div>
        </div>}
        {panel === 'appearance' && <div className="settings-stack">
          <div className="preferences-group">
            {nativeSidebar ? <div className="appearance-row" data-setting="appearance-mode" tabIndex={-1} role="radiogroup" aria-labelledby="appearance-mode-label">
              <span id="appearance-mode-label">{t('Appearance')}</span>
              <div className="appearance-options">
                {([['light', 'Light'], ['dark', 'Dark'], ['system', 'System']] as const).map(([value, label]) => <label className="appearance-option" key={value}>
                  <input type="radio" name="appearance" value={value} checked={settings.appearance === value} onChange={() => void run(() => patch({ appearance: value }))} />
                  <span className="appearance-preview" data-mode={value} aria-hidden="true"><span /><span /></span>
                  <span>{t(label)}</span>
                </label>)}
              </div>
            </div> : <label className="field" data-setting="appearance-mode" tabIndex={-1}>{t('Appearance')}<select value={settings.appearance} onChange={event => void run(() => patch({ appearance: event.target.value as Settings['appearance'] }))}>
              <option value="system">{t('System')}</option><option value="light">{t('Light')}</option><option value="dark">{t('Dark')}</option>
            </select></label>}
            <div className="setting-record accent-row" data-setting="accent" tabIndex={-1} role="radiogroup" aria-label={t('Accent color')}>
              <span>{t('Accent color')}</span>
              <div className="accent-swatches">{accentChoices.map(([value, label]) => <label key={label} title={t(label)}>
                <input type="radio" name="accent-color" aria-label={t(label)} checked={(settings.accentColor ?? '') === value}
                  onChange={() => void run(() => patch({ accentColor: value }))} />
                <span aria-hidden="true" style={{ backgroundColor: value || model.systemAccent || 'AccentColor' }} />
              </label>)}</div>
            </div>
            <label className="field" data-setting="interface-language" tabIndex={-1}>{t('Interface language')}<select value={settings.uiLanguage} onChange={event => void run(() => patch({ uiLanguage: event.target.value as Settings['uiLanguage'] }))}>
              <option value="en">{onMac ? 'EN · English' : 'English'}</option>
              <option value="ro">{onMac ? 'RO · Română' : 'Română'}</option>
            </select></label>
          </div>
          <div className="preferences-group">
            <label className="field settings-toggle" data-setting="section-labels" tabIndex={-1}>
              <span>{t('Highlight song section labels')}</span>
              <input type="checkbox" role="switch" checked={settings.songSectionHighlight}
                disabled={busy} onChange={event => void run(() => patch({ songSectionHighlight: event.target.checked }))} />
            </label>
            {settings.songSectionHighlight && <label className="setting-record">
              <span>{t('Song section highlight color')}</span>
              <input type="color" value={settings.songSectionColor} disabled={busy}
                onChange={event => void run(() => patch({ songSectionColor: event.target.value }))} />
            </label>}
          </div>
          <div className="preferences-group" data-setting="audience-logo" tabIndex={-1}>
            <label className="setting-record"><strong>{t('Audience logo')}</strong>
              <select className="settings-value" value={settings.logoStyle} disabled={busy}
                onChange={event => void run(() => patch({ logoStyle: event.target.value as Settings['logoStyle'] }))}>
                <option value="church">{t('Church logo')}</option>
                <option value="app">{t('Ilumin8 logo')}</option>
                <option value="background">{t('Background only')}</option>
              </select>
            </label>
            {([
              ['logoId', 'Church logo', 'Choose logo', 'Reset logo'],
              ['logoBackgroundId', 'Logo background', 'Choose logo background', 'Remove logo background']
            ] as const).filter(([key]) => key !== 'logoId' || settings.logoStyle === 'church').map(([key, label, choose, remove]) =>
              <div className="setting-record" key={key}><span>{t(label)}</span>
                <div className="button-line">
                  <SettingsAction name="ImagePlus" label={t(choose)} disabled={busy} onClick={() => void run(async () => {
                    const image = await call<Media | null>('pickMedia', 'image');
                    if (image) await patch({ [key]: image.id });
                  })} />
                  {settings[key] && <SettingsAction name="X" label={t(remove)} disabled={busy} onClick={() => void run(() => patch({ [key]: null }))} />}
                </div>
              </div>)}
            {settings.logoStyle !== 'background' && <label className="setting-record settings-toggle">
              <span>{t('Logo drop shadow')}</span>
              <input type="checkbox" role="switch" checked={settings.logoShadow} disabled={busy}
                onChange={event => void run(() => patch({ logoShadow: event.target.checked }))} />
            </label>}
          </div>
          <div className="preferences-group" data-setting="payment-slide" tabIndex={-1}>
            <div className="setting-record"><strong>{t('Payment slide')}</strong>
              <div className="button-line">
                <SettingsAction name="ImagePlus" label={t('Choose payment image')} disabled={busy} onClick={() => void run(async () => {
                  const image = await call<Media | null>('pickMedia', 'image');
                  if (image) await patch({ paymentImageId: image.id });
                })} />
                {settings.paymentImageId && <SettingsAction name="X" label={t('Remove payment image')} disabled={busy}
                  onClick={() => void run(() => patch({ paymentImageId: null }))} />}
              </div>
            </div>
          </div>
          {([
            ['songTextEffects', 'Song text effects'],
            ['scriptureTextEffects', 'Scripture text effects']
          ] as const).map(([key, name]) => <div className="preferences-group" role="group" aria-label={t(name)} key={key}>
            <div className="setting-record"><strong>{t(name)}</strong></div>
            {([['shadow', 'Text shadow'], ['outline', 'Text outline']] as const).map(([effect, label]) =>
              <label className="field settings-toggle" key={effect} data-setting={key + '-' + effect} tabIndex={-1}>
                <span>{t(label)}</span>
                <input type="checkbox" role="switch" checked={settings[key][effect]} disabled={busy}
                  onChange={event => void run(() => patch({ [key]: { ...settings[key], [effect]: event.target.checked } }))} />
              </label>)}
          </div>)}
        </div>}
        {panel === 'profiles' && <form id={profileForm} className="settings-stack" onSubmit={event => {
          event.preventDefault();
          void run(async () => { await call('saveProfile', profile); await refresh(); setMessage(t('Profile saved.')); });
        }}>
          <div className="preferences-group">
            <label className="field">{t('Service profiles')}<select value={existingProfile ? profile.id : ''} onChange={event => {
              const chosen = profiles.find(candidate => candidate.id === event.target.value);
              if (chosen) { setRemoveId(''); updateProfile(structuredClone(chosen)); }
            }}>
              {!existingProfile && <option value="">{t('New profile')}</option>}
              {profiles.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
            </select></label>
            <label className="field" data-setting="profile-name" tabIndex={-1}>{t('Profile name')}<input value={profile.name} onChange={event => update({ name: event.target.value })} maxLength={200} required /></label>
            <div data-setting="profile-language" tabIndex={-1}><LanguageField label={t('Default content language')} value={profile.language} change={language => update({ language })} /></div>
            <div data-setting="profile-font" tabIndex={-1}><FontField value={profile.font} change={font => update({ font })} /></div>
          </div>
          {removeId === profile.id && <div className="preferences-group">
            <div className="setting-record">
              <div><strong>{t('Delete this profile?')}</strong><p className="muted">{profile.name}</p></div>
              <div className="button-line">
                <SettingsAction name="X" label={t('Cancel')} onClick={() => setRemoveId('')} />
                <SettingsAction name="Trash2" label={t('Confirm delete')} className="danger" disabled={busy} onClick={() => void run(async () => {
                  await call('deleteProfile', profile.id);
                  updateProfile(structuredClone(activeProfile.id === profile.id ? profiles.find(candidate => candidate.id !== profile.id)! : activeProfile));
                  setRemoveId('');
                  await refresh();
                })} />
              </div>
            </div>
          </div>}
          {existingProfile && <ServiceScheduleDates key={profile.id} profileId={profile.id} settings={settings} busy={busy} patch={patch} />}
        </form>}
        {panel === 'bible' && <div className="settings-stack">
          <div className="preferences-group">
            <label className="field" data-setting="scripture-picker" tabIndex={-1}>{t('Scripture picker')}<select value={settings.scripturePicker} disabled={busy} onChange={event => {
              const scripturePicker = event.target.value === 'columns' ? 'columns' : 'dropdowns';
              void run(() => patch({ scripturePicker }));
            }}>
              <option value="dropdowns">{t('Dropdowns')}</option>
              <option value="columns">{t('Columns')}</option>
            </select></label>
          </div>
          <form className="preferences-group" data-setting="scripture-church-name" tabIndex={-1} onSubmit={event => {
            event.preventDefault();
            void run(async () => { await patch({ scriptureChurchName: (churchName ?? settings.scriptureChurchName).trim() }); setChurchName(undefined); });
          }}>
            <div className="setting-record">
              <label className="field grow">{t('Church name on scripture slides')}
                <input value={churchName ?? settings.scriptureChurchName} maxLength={100} placeholder={t('Optional')}
                  onChange={event => setChurchName(event.target.value)} />
              </label>
              {churchName !== undefined && churchName.trim() !== settings.scriptureChurchName && <SettingsAction name="Check"
                type="submit" label={t('Save church name')} className="primary" disabled={busy} />}
            </div>
          </form>
          {showImport && <div className="preferences-group" data-setting="import-bible" tabIndex={-1}>
            <LanguageField value={language} change={setLanguage} />
            <div className="setting-record">
              <label className="check"><input type="checkbox" checked={licensed} onChange={event => setLicensed(event.target.checked)} />{t('I have permission to use and present this translation.')}</label>
              <SettingsAction name="ArrowDown" symbol="tray.and.arrow.down" label={t('Choose translation file')} className="primary"
                disabled={!licensed || !language.trim() || busy} onClick={() => void run(async () => {
                  const bible = await call<{ title: string; count: number } | null>('importBible', { language, licensed });
                  if (bible) { await refresh(); setShowImport(false); setLicensed(false); setMessage(bible.title + ' · ' + bible.count.toLocaleString() + ' ' + t('verses imported')); }
                })} />
            </div>
            <p className="settings-row-note muted">{t('VerseVIEW (.db or .xml) and Zefania (.xml). Unzip downloads first.')}</p>
          </div>}
          {translations.length === 0 && !showImport && <p className="muted">{t('No Bible translations yet.')}</p>}
          {translations.length > 0 && <BibleSelection key={activeProfile.id} profile={activeProfile} translations={translations} background={settings}
            showPreview={!editedTranslation} busy={busy} save={value => run(async () => {
              await call('saveProfile', { ...activeProfile, ...value });
              await refresh();
            })} />}
          {translations.length > 0 && <div className="preferences-group">
            {translations.map(bible => <section className="translation-record" key={bible.id} aria-label={bible.title}>
              <div className="setting-record">
                <div className="settings-row-copy"><strong>{bible.title}</strong><p className="muted">{bible.count.toLocaleString()} {t('verses')}</p></div>
                <div className="button-line">
                  <SettingsAction name="PenLine" label={t('Verse appearance') + ' · ' + bible.title} aria-expanded={editedTranslation === bible.id}
                    onClick={() => { setEditedTranslation(editedTranslation === bible.id ? '' : bible.id); setRemoveId(''); }} />
                  <SettingsAction name="Trash2" label={t('Remove translation') + ' · ' + bible.title} className="danger" disabled={busy}
                    onClick={() => setRemoveId(removeId === bible.id ? '' : bible.id)} />
                </div>
              </div>
              {removeId === bible.id && <div className="setting-record translation-remove">
                <span>{t('Remove this translation?')}</span>
                <div className="button-line">
                  <SettingsAction name="X" label={t('Cancel')} onClick={() => setRemoveId('')} />
                  <SettingsAction name="Trash2" label={t('Confirm delete')} className="danger" disabled={busy} onClick={() => void run(async () => {
                    await call('removeBible', bible.id);
                    await refresh();
                    setRemoveId('');
                  })} />
                </div>
              </div>}
              {editedTranslation === bible.id && <BibleTranslationStyle bible={bible} background={settings} busy={busy}
                save={({ textColor, ...style }) => run(async () => {
                  await call('setBibleStyle', { id: bible.id, ...style, ...(textColor ? { color: textColor } : {}) });
                  await refresh();
                })} />}
            </section>)}
          </div>}
        </div>}
        {panel === 'library' && <div className="settings-stack">
          <dl className="preferences-group library-summary">
            <div className="setting-record"><dt>{t('Songs')}</dt><dd>{library.find(record => record.kind === 'song')?.count ?? 0}</dd></div>
            <div className="setting-record"><dt>{t('Bibles')}</dt><dd>{translations.length}</dd></div>
            <div className="setting-record"><dt>{t('Media and presentations')}</dt><dd>{library.filter(record => record.kind !== 'song' && record.kind !== 'scripture').reduce((total, record) => total + record.count, 0)}</dd></div>
          </dl>
          <SongFolderSettings />
          <SongInboxSettings />
        </div>}
        {panel === 'displays' && <DisplayControl displays={displays} changed={displaysChanged} />}
        {panel === 'backgrounds' && <div className="settings-stack" data-setting="wallpapers" tabIndex={-1}><WallpaperSettings selected={settings.backgroundId} backgroundType={settings.backgroundType} patch={patch} /></div>}
        {panel === 'shortcuts' && <div className="settings-stack">
          <div className="preferences-group">
            <label className="field settings-toggle" data-setting="keyboard-shortcuts" tabIndex={-1}>
              <span>{t('Enable shortcuts')}</span><input type="checkbox" role="switch" checked={settings.shortcuts}
                onChange={event => { const value = event.target.checked; setBinding(undefined); void run(() => patch({ shortcuts: value })); }} />
            </label>
            {settings.shortcuts && <>
              <p className="shortcut-hint muted" id={shortcutHint}>{t('Click a key to change it. Press Esc while editing to clear it.')}</p>
              <dl className="key-binding-list">{shortcutActions.map(action => {
                const recording = binding === action;
                const value = bindings[action];
                const label = t('Change shortcut') + ' · ' + t(shortcutNames[action]);
                const valueId = shortcutHint + '-' + action;
                return <div className="setting-record" key={action}>
                  <dt>{t(shortcutNames[action])}</dt>
                  <dd><button type="button" className="key-binding" aria-label={label} aria-describedby={valueId + ' ' + shortcutHint}
                    aria-pressed={recording} title={label} disabled={busy}
                    onBlur={() => { if (recording) { setBinding(undefined); setProblem(''); } }}
                    onClick={event => { event.currentTarget.focus(); setProblem(''); setBinding(recording ? undefined : action); }}
                    onKeyDown={event => {
                      if (!recording || event.nativeEvent.isComposing) return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (event.repeat) return;
                      const next = event.key === 'Escape' ? null : shortcutBinding(event.nativeEvent);
                      if (next === '') return;
                      if (next && shortcutActions.some(candidate => candidate !== action && bindings[candidate] === next)) {
                        setProblem(t('That shortcut is already in use.'));
                        return;
                      }
                      setBinding(undefined);
                      void run(() => patch({ keyBindings: { ...settings.keyBindings, [action]: next } }));
                    }}>
                      <span id={valueId}>{recording ? t('Press a key…') : value ? <kbd>{shortcutLabel(value, onMac)}</kbd> : t('None')}</span>
                    </button></dd>
                </div>;
              })}</dl>
            </>}
          </div>
          <div className="preferences-group">
            <label className="field settings-toggle" data-setting="bluetooth" tabIndex={-1}>
              <span>{t('Enable presentation remote')}</span><input type="checkbox" role="switch" checked={settings.presentationRemote}
                onChange={event => { const value = event.target.checked; void run(() => patch({ presentationRemote: value })); }} />
            </label>
            <p className="settings-row-note muted">{t('A Bluetooth clicker uses Page Up and Page Down while the operator window is active.')}</p>
          </div>
          <PhoneRemoteSettings openNetworkSettings={() => { setApiExpanded(true); setPanel('api'); }} />
        </div>}
        {panel === 'api' && <div className="settings-integrations">
          <StatiSettings />
          <details className="preferences-group api-disclosure" open={apiExpanded} onToggle={event => setApiExpanded(event.currentTarget.open)}><summary data-setting="developer-api" tabIndex={0}>{t('Developer API')}</summary><Integrations scopes={model.scopes} /></details>
        </div>}
        {panel === 'backup' && <div className="settings-stack">
          <div className="setting-record" data-setting="create-backup" tabIndex={-1}>
            <div><strong>{t('Save a copy of your workspace')}</strong><p className="muted">{t('Includes songs, Bible translations, schedules, profiles, and media.')}</p></div>
            <SettingsAction name="FileDown" label={t('Create backup')} disabled={busy} onClick={() => void run(async () => { const name = await call<string | undefined>('backup'); if (name) setMessage(t('Backup created') + ' · ' + name); })} />
          </div>
          <div className="setting-record" data-setting="restore-backup" tabIndex={-1}>
            <div><strong>{t('Open an earlier backup')}</strong><p className="muted">{t('Ilumin8 restarts with the backup and keeps your previous workspace on this computer.')}</p></div>
            <SettingsAction name="FolderOpen" label={t('Restore workspace')} disabled={busy} onClick={() => void run(() => call('restore'))} />
          </div>
        </div>}
        {panel === 'updates' && <div className="settings-stack" data-setting="app-updates" tabIndex={-1}><ApplicationUpdates /></div>}
        {problem && <p role="alert" className="form-error">{problem}</p>}
        {message && <p role="status" className="status-message">{message}</p>}
      </div>;
  const content = <div className="settings-layout">
      {sidebar}
      {pinnedHeading ? <section className="settings-detail" aria-labelledby={headingId}>{heading}{form}</section> : form}
    </div>;
  if (windowMode) {
    return <section role="dialog" aria-label={t('Settings')} className="settings-window" hidden={!visible} data-native-sidebar={nativeSidebar ? 'true' : undefined}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.repeat && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          if (search && event.target === searchInput.current) { event.preventDefault(); setSearch(''); }
          else close();
        }
        if (!nativeSidebar && (onMac ? event.metaKey : event.ctrlKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault();
          searchInput.current?.focus();
        }
      }}>{content}</section>;
  }
  return <Dialog title={t('Settings')} close={close} className="settings-dialog">{content}</Dialog>;
}
