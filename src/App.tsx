import { formatScheduleDate } from '../app/schedule-date.mjs';
import { createPortal } from 'react-dom';
import { setInterfaceAccent } from './interface-accent';
import { Gift, PanelTopOpen } from 'lucide-react';
import { createRef, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, Eclipse, FolderOpen, Image as LogoIcon, Layers, Monitor, Pause, PenLine, Play, Plus, Search, Settings as SettingsIcon, Square, Trash2, Undo2, Video, X } from './icons';
import { BibleLibrary } from './Bible';
import { scriptureReference, type ScriptureVerseReference } from './bible-reference';
import { MediaGrid } from './MediaGrid';
import { cueRuns, repeatPosition, songPresentationSlides } from '../app/song-order.mjs';
import { shortcutActions, shortcutBinding, shortcutDefaults, shortcutLabel } from '../shared/shortcuts';
import { Dialog, IconButton } from './components';
import { ItemEditor, newItem } from './Editor';
import { OnlineSongResults } from './ResurseSearch';
import { LanguageContext, useText } from './locale';
import { SettingsDialog, type SettingsPanel } from './Settings';
import { Stage } from './Stage';
import { LyricLines } from './LyricLines';
import { OperatorGuide } from './OperatorGuide';
import { withDefaultBackground } from './backgrounds';
import { WallpaperSettings } from './WallpaperGallery';
import { layoutSavedScripture } from './bible-layout';
import { onMac, onWindows } from './platform';
import { brandIcon, call, newId, type Action, type Bootstrap, type Deck, type Display, type Entry, type Item, type LyricRange, type Media, type PhoneParticipant, type PhoneRemoteStatus, type Presentation, type Profile, type Schedule, type Settings, type Translation } from './types';
import { useMacGlass } from './useMacGlass';
import { useRowSwipe } from './useRowSwipe';
import { LibrarySwitcher } from './LibrarySwitcher';

const fullCueText = onMac || onWindows;
const tabs = [['songs', 'Songs'], ['bible', onMac ? 'Scripture' : 'Bible'], ['media', 'Media']] as const;
type Tab = typeof tabs[number][0];
type ItemTab = Exclude<Tab, 'bible'>;
type ScheduleAction = 'new' | 'export' | 'import' | 'rename' | 'delete';
type ScheduleMenuChoice = { kind: 'action'; action: ScheduleAction } | { kind: 'schedule' | 'profile'; id: string };
type ScriptureBrowse = { item: Item; index: number; entryId?: string; slideId?: string };
type Modal = { name: 'settings'; panel: SettingsPanel } | { name: 'edit'; item: Item; entryId?: string; scheduleId?: string; existing: boolean; wholeSong?: boolean; importedDraft?: boolean } | { name: 'new' | 'guide' | 'wallpapers' } | { name: 'rename' | 'delete'; schedule: Schedule } | { name: 'delete-library'; item: Item };
function itemCount(count: number, localized: (text: string) => string) { return count + ' ' + localized(count === 1 ? 'item' : 'items'); }
function move<T>(values: T[], index: number, delta: number) {
  const next = values.slice();
  const [value] = next.splice(index, 1);
  next.splice(index + delta, 0, value);
  return next;
}

function SlideList({ deck, live = false, select, chapter = false, focus, addToSchedule, busy, songSectionColor, lyricRange }: {
  deck: Deck | null; live?: boolean; chapter?: boolean; select: (index: number) => void;
  focus?: ScriptureBrowse; addToSchedule?: (index: number) => void; busy?: boolean; songSectionColor?: string; lyricRange?: LyricRange;
}) {
  const t = useText();
  const list = useRef<HTMLDivElement>(null);
  const cueTextId = useId();
  const highlight = deck?.kind === 'song' && songSectionColor;
  const centerScripture = live && deck?.kind === 'scripture';
  useEffect(() => {
    const viewport = list.current;
    const selected = viewport?.querySelector(focus ? '[data-scripture-focus]' : '[aria-current="true"]');
    if (!viewport) return;
    if (!centerScripture) {
      selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return;
    }
    if (!selected) {
      viewport.scrollTop = 0;
      return;
    }
    const frame = viewport.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    viewport.scrollTo({
      top: viewport.scrollTop + row.top - frame.top + (row.height - frame.height) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    });
  }, [centerScripture, deck?.index, deck?.entryId, deck?.title, focus]);
  return <div className={centerScripture ? 'slide-list scripture-cues' : 'slide-list'} ref={list}
    style={highlight ? { '--song-section-color': songSectionColor } as CSSProperties : undefined}>
    {deck && cueRuns(deck).map((run, row) => {
      const { first: index, last } = run;
      const slide = deck.slides[index];
      const active = deck.index >= index && deck.index <= last;
      const repeat = repeatPosition(run, active ? deck.index : index);
      const key = slide.id + ':' + index;
      const verseNumber = centerScripture ? /:\s*(\d+)$/.exec(slide.heading ?? slide.label)?.[1] : undefined;
      const repeatLabel = repeat && (active ? t('Repeat {position} of {count}').replace('{position}', String(repeat.position)) : t('Repeat {count} times'))
        .replace('{count}', String(repeat.count));
      const cue = <button type="button" key={key}
        aria-label={chapter ? slide.label : t(live ? 'Show live slide' : 'Preview slide') + ' ' + (row + 1) + ' · ' + slide.label + (repeatLabel ? ' · ' + repeatLabel : '')}
        aria-describedby={fullCueText && slide.text ? cueTextId + '-' + index : undefined}
        data-scripture-focus={focus?.index === index ? '' : undefined}
        aria-current={active ? 'true' : undefined} onClick={() => select(index)}
        className={'slide-row' + (active ? (live ? ' live-current' : ' preview-current') : '')}>
        {!verseNumber && <span className="slide-number">{String(row + 1).padStart(2, '0')}</span>}
        <span className="slide-row-copy">
          {verseNumber ? <span className="scripture-verse-number">{verseNumber.padStart(2, '0')}</span> : <strong className={highlight ? 'song-section-label' : undefined}>{slide.label}</strong>}
          {fullCueText && slide.text ? <span id={cueTextId + '-' + index} className={slide.secondary ? 'cue-text parallel' : 'cue-text'}>
            <span dir="auto"><LyricLines text={slide.text} range={deck.kind === 'song' && active ? lyricRange : undefined} /></span>
            {slide.secondary && <span dir="auto">{slide.secondary}</span>}
          </span> : <span>{slide.text.split('\n').find(line => line.trim()) ?? (slide.mediaType ? t(slide.mediaType === 'video' ? 'Video' : 'Image') : t('Background image'))}</span>}
          {repeat && <span className="cue-repeat" aria-hidden="true">×{repeat.count}{active && ` · ${repeat.position}/${repeat.count}`}</span>}
        </span>
      </button>;
      return addToSchedule ? <div className="scripture-cue" key={key}>
        {cue}
        <IconButton className="scripture-add" label={t('Add to schedule') + ' · ' + (slide.heading ?? slide.label)}
          disabled={busy} onClick={() => addToSchedule(index)}><Plus size={16} /></IconButton>
      </div> : cue;
    })}
  </div>;
}

function Desk({ initial }: { initial: Bootstrap }) {
  const [model, setModel] = useState(initial);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [matches, setMatches] = useState<Partial<Record<ItemTab, { key: string; items: Item[] }>>>({});
  const [queries, setQueries] = useState({ songs: '', media: '' });
  const [focusRequested, setFocusRequested] = useState<Tab | null>(null);
  const [scriptureBrowse, setScriptureBrowse] = useState<ScriptureBrowse | null>(null);
  const [recentBibleReferences, setRecentBibleReferences] = useState(initial.recentBibleReferences);
  const [participants, setParticipants] = useState<PhoneParticipant[]>([]);
  const [playingPreview, setPlayingPreview] = useState(false);
  const [selectedLibrary, setSelectedLibrary] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [libraryRevision, updateLibrary] = useState(0);
  const [scheduleRevision, updateSchedules] = useState(0);
  const [saving, setSaving] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const app = useRef<HTMLDivElement>(null);
  const libraryDock = useRef<HTMLDivElement>(null);
  const [librarySwitcherHost] = useState(() => document.createElement('div'));
  const [libraryHosts] = useState(() => Object.fromEntries(tabs.map(([id]) => {
    const host = document.createElement('div');
    host.className = 'library-host';
    return [id, host];
  })) as Record<Tab, HTMLDivElement>);
  const [libraryWindows, setLibraryWindows] = useState<Partial<Record<Tab, Window>>>({});
  const libraryModalOpen = onMac && modal !== null && Object.keys(libraryWindows).length > 0;
  useLayoutEffect(() => {
    if (!libraryModalOpen) return;
    void call('setLibraryModalVisible', true).catch(() => {});
    return () => { void call('setLibraryModalVisible', false).catch(() => {}); };
  }, [libraryModalOpen]);
  const { swipe, clearSwipe } = useRowSwipe(app);
  const inputs = useMemo(() => ({ songs: createRef<HTMLInputElement>(), bible: createRef<HTMLInputElement>(), media: createRef<HTMLInputElement>() }), []);
  const nativeScheduleSheet = useRef(false);
  const initialPreview = useRef(false);
  const pendingSchedule = useRef(false);
  const profile = model.profiles.find(value => value.id === model.settings.profileId) ?? model.profiles[0];
  const schedule = schedules.find(value => value.id === model.settings.scheduleId && value.profileId === profile.id) ?? schedules.find(value => value.profileId === profile.id);
  const { preview, live, mode, startedAt } = model.presentation;
  const currentLiveSlide = live?.slides[live.index];
  const { backgroundId, backgroundType, presentationRemote, shortcuts, showLibrary, showSchedule, libraryTab, libraryPosition, saveWorkspaceLayout } = model.settings;
  const dockedTabs = tabs.filter(([id]) => !libraryWindows[id]);
  const tab = libraryWindows[libraryTab] ? dockedTabs[0]?.[0] : libraryTab;
  const scriptureMode = tab === 'bible' || !!(scriptureBrowse && libraryWindows.bible);
  const effectivePreview = useMemo(() => preview ? withDefaultBackground(preview, { backgroundId, backgroundType }) : null, [preview, backgroundId, backgroundType]);
  const bindings = useMemo(() => ({ ...shortcutDefaults(onMac), ...model.settings.keyBindings }), [model.settings.keyBindings]);
  const outputActive = model.displays.some(value => value.output || value.stream || value.stage);
  const appearance = model.settings.appearance === 'system' ? (model.darkAppearance ? 'dark' : 'light') : model.settings.appearance;
  const workspaceGlass = onMac && model.workspaceGlass === true;
  useMacGlass(app, workspaceGlass, model.reduceTransparency === true);
  const t = useText(model.settings.uiLanguage);
  const scheduleName = schedule?.name ?? t('No schedule open');
  const scheduleDate = formatScheduleDate(schedule?.startsAt, model.settings.uiLanguage, model.settings.scheduleDateFormat);
  const accent = model.settings.accentColor || model.systemAccent;
  const fail = useCallback((message: string) => { setProblem(message); setNotice(''); }, []);
  const report = (error: unknown) => fail((error as Error).message);
  function inform(message: string) { setNotice(message); setProblem(''); }

  const refresh = useCallback(async () => {
    const value = await call<Bootstrap>('bootstrap');
    setModel(previous => ({ ...value, presentation: previous.presentation.revision > value.presentation.revision ? previous.presentation : value.presentation }));
  }, []);
  const applyPresentation = useCallback((value: Presentation) => {
    setModel(previous => previous.presentation.revision > value.revision ? previous : { ...previous, presentation: value });
  }, []);
  const displaysChanged = useCallback((displays: Display[]) => setModel(previous => ({ ...previous, displays })), []);
  const patch = useCallback(async (value: Partial<Settings>) => {
    const settings = await call<Settings>('setSettings', value);
    setModel(previous => ({ ...previous, settings }));
  }, []);
  const focusLibrarySearch = useCallback((panel: Tab = tab ?? libraryTab) => {
    const popup = libraryWindows[panel];
    if (popup) {
      popup.focus();
      setFocusRequested(panel);
      return;
    }
    if (showLibrary && panel === libraryTab) setFocusRequested(panel);
    else void patch({ showLibrary: true, libraryTab: panel }).then(() => setFocusRequested(panel)).catch(error => fail(error.message));
  }, [tab, libraryTab, libraryWindows, showLibrary, patch, fail]);

  const syncLibraryTitle = useEffectEvent((popup: Window, label: string) => {
    const title = 'Ilumin8 · ' + t(label);
    if (popup.document.title !== title) popup.document.title = title;
  });
  useLayoutEffect(() => {
    const switcherHadFocus = librarySwitcherHost.contains(document.activeElement);
    for (const [panel, label] of tabs) {
      const popup = libraryWindows[panel];
      const host = libraryHosts[panel];
      const floating = popup && !popup.closed;
      if (floating) {
        if (host.parentElement !== popup.document.body) popup.document.body.append(host);
        const root = popup.document.documentElement;
        root.dataset.appearance = appearance;
        if (onWindows) root.dataset.platform = 'windows';
        root.lang = model.settings.uiLanguage;
        syncLibraryTitle(popup, label);
        setInterfaceAccent(root, accent);
      } else if (showLibrary && panel === tab) {
        if (host.parentElement !== libraryDock.current) libraryDock.current?.append(host);
      } else host.remove();
    }
    const switcherSlot = tab && showLibrary && libraryHosts[tab].querySelector('[data-library-switcher]');
    if (switcherSlot && librarySwitcherHost.parentElement !== switcherSlot) {
      switcherSlot.append(librarySwitcherHost);
      if (switcherHadFocus) librarySwitcherHost.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    }
    if (focusRequested && (libraryWindows[focusRequested] || (showLibrary && focusRequested === tab))) {
      inputs[focusRequested].current?.focus();
      setFocusRequested(null);
    }
  }, [libraryHosts, librarySwitcherHost, libraryWindows, appearance, model.settings.uiLanguage, accent, focusRequested, showLibrary, tab, inputs]);

  const removeLibraryWindow = useCallback((panel: Tab, popup?: Window) => {
    libraryDock.current?.append(libraryHosts[panel]);
    setLibraryWindows(previous => {
      if (!previous[panel] || (popup && previous[panel] !== popup)) return previous;
      const next = { ...previous };
      delete next[panel];
      return next;
    });
  }, [libraryHosts]);

  function toggleLibraryWindow(panel: Tab) {
    const open = libraryWindows[panel];
    if (open && !open.closed) { open.close(); return; }
    const popup = window.open('about:blank', 'ilumin8-library-' + panel, 'popup');
    if (!popup) { fail(t('Could not open the Library window.')); return; }
    popup.document.title = 'Ilumin8 · ' + t(tabs.find(([id]) => id === panel)![1]);
    popup.document.body.className = 'library-popup';
    for (const stylesheet of document.querySelectorAll('link[rel="stylesheet"], style')) {
      const copy = stylesheet.cloneNode(true) as HTMLElement;
      if (stylesheet instanceof HTMLLinkElement) copy.setAttribute('href', stylesheet.href);
      popup.document.head.append(copy);
    }
    popup.addEventListener('pagehide', () => removeLibraryWindow(panel, popup), { once: true });
    setLibraryWindows(previous => ({ ...previous, [panel]: popup }));
    if (onMac) void call<boolean>('libraryToolbar', panel).then(native => {
      if (native && !popup.closed) popup.document.body.dataset.nativeToolbar = '';
    }).catch(() => {});
  }

  const startDialog = useCallback((next: Modal, input = '') => {
    if (next.name === 'edit') window.focus();
    if ((onMac || onWindows) && next.name === 'settings') {
      void call<boolean>('openPreferences', next.panel).then(opened => {
        if (opened) setModal(current => current?.name === 'guide' ? null : current);
        else setModal(next);
      }).catch(error => fail(error.message));
      return;
    }
    setName(input);
    setModal(next);
    setProblem('');
  }, [fail]);
  const openLibraryEditor = useCallback((panel: 'songs' | 'media') => {
    startDialog({ name: 'edit', item: newItem(panel === 'songs' ? 'song' : 'custom', profile.language), existing: false });
  }, [profile.language, startDialog]);
  const command = useCallback(async (action: Action, payload?: unknown) => {
    const value = await call<Presentation>('presentation', { action, payload });
    applyPresentation(value);
  }, [applyPresentation]);
  const runCommand = (action: Action, payload?: unknown) => { void command(action, payload).catch(report); };
  function previewItem(item: Item, entryId?: string) {
    if (item.kind !== 'scripture' || entryId) setScriptureBrowse(null);
    runCommand('preview', prepare(item, profile, model.translations, entryId));
  }
  const rememberBibleReference = useCallback((reference: ScriptureVerseReference) => {
    void call<ScriptureVerseReference[]>('rememberBibleReference', reference).then(setRecentBibleReferences).catch(error => fail(error.message));
  }, [fail]);
  const rememberLiveScripture = useEffectEvent((label: string) => {
    const primary = model.translations.find(value => value.id === profile.translation) ?? model.translations[0];
    const secondary = model.translations.find(value => value.id === profile.secondary);
    const reference = primary && scriptureReference(label, primary.books, secondary?.books);
    if (reference?.verse !== undefined) rememberBibleReference(reference);
  });
  const liveVerseLabel = live?.kind === 'scripture' && mode === 'slide' ? currentLiveSlide?.label : undefined;
  useEffect(() => { if (liveVerseLabel) rememberLiveScripture(liveVerseLabel); }, [liveVerseLabel, live?.entryId]);
  useLayoutEffect(() => {
    document.documentElement.dataset.appearance = appearance;
    document.documentElement.lang = model.settings.uiLanguage;
    setInterfaceAccent(document.documentElement, accent);
  }, [appearance, model.settings.uiLanguage, accent]);

  async function toggleDisplays() { displaysChanged(await call<Display[]>('toggleOutputs')); }
  function browseScripture(item: Item | null, index: number, explicit: boolean) {
    setScriptureBrowse(item && (explicit || live?.kind !== 'scripture')
      ? { item, index, entryId: live?.entryId, slideId: currentLiveSlide?.id } : null);
  }
  function takeScripture(item: Item, index: number) {
    setScriptureBrowse({ item, index: -1 });
    runCommand('take', { ...prepare(item, profile, model.translations), index });
  }

  const updateParticipants = useCallback(async () => {
    const status = await call<PhoneRemoteStatus>('phoneStatus');
    setParticipants(status.participants ?? []);
  }, []);
  useEffect(() => { void updateParticipants().catch(() => {}); }, [updateParticipants, schedule?.id]);
  function restrictParticipant(id: string, access: PhoneParticipant['access']) {
    void call<PhoneRemoteStatus>('phoneSetAccess', { id, access }).then(value => setParticipants(value.participants ?? [])).catch(report);
  }

  const saveLayoutFromToolbar = useEffectEvent(() => saveLayout());
  const openNewSchedule = useEffectEvent(() => { void editScheduleName(); });
  const handleMenu = useEffectEvent((type: string) => {
    if (type === 'search-scripture') {
      focusLibrarySearch('bible');
    } else if (type === 'toggle-output') void toggleDisplays().catch(report);
    else if (type === 'take-preview' && preview) runCommand('take-preview');
    else if (type === 'return-preview' && !preview && live) runCommand('return-preview');
    else if (type === 'next-cue' && live) runCommand('next');
    else if (type === 'previous-cue' && live) runCommand('previous');
    else if (type === 'clear-output') runCommand('clear');
  });
  const openInboxSong = useEffectEvent(async () => {
    if (modal) return;
    const item = await call<Item | null>('takeInboxSong');
    if (item) {
      setSelectedLibrary(item.id);
      previewItem(item);
      inform(item.title);
    }
  });
  useEffect(() => { if (!modal) void openInboxSong().catch(report); }, [modal]);
  useEffect(() => window.ilumin8?.on(event => {
    switch (event.type) {
      case 'presentation': applyPresentation(event.data); break;
      case 'system-accent': setModel(previous => ({ ...previous, systemAccent: event.accent })); break;
      case 'appearance': setModel(previous => ({ ...previous, darkAppearance: event.dark })); break;
      case 'configuration': setModel(previous => ({ ...previous, settings: event.settings })); break;
      case 'displays': void call<Display[]>('displays').then(displaysChanged).catch(error => fail(error.message)); break;
      case 'library-docked': removeLibraryWindow(event.tab); break;
      case 'new-library-song': if (!modal) openLibraryEditor('songs'); break;
      case 'new-library-item': if (!modal) openLibraryEditor('media'); break;
      case 'open-inbox-song': void openInboxSong().catch(report); break;
      case 'save-workspace-layout': saveLayoutFromToolbar(); break;
      case 'library': updateLibrary(current => current + 1); break;
      case 'schedules': updateSchedules(current => current + 1); break;
      case 'profiles': case 'translations': void refresh().catch(error => fail(error.message)); break;
      case 'settings': if (!modal) startDialog({ name: 'settings', panel: 'appearance' }); break;
      case 'display-settings': if (!modal) startDialog({ name: 'settings', panel: 'displays' }); break;
      case 'wallpapers': if (!modal) startDialog({ name: 'wallpapers' }); break;
      case 'show-guide': if (!modal) startDialog({ name: 'guide' }); break;
      case 'show-updates': if (!modal || modal.name === 'settings') startDialog({ name: 'settings', panel: 'updates' }); break;
      case 'show-phone-remote': if (!modal || modal.name === 'settings') startDialog({ name: 'settings', panel: 'shortcuts' }); break;
      case 'app-update': if (event.data.phase === 'error') fail(event.data.message); break;
      case 'operator-error': fail(event.message); break;
      case 'phone-participants': void updateParticipants().catch(() => {}); break;
      case 'search-scripture': case 'toggle-output': case 'take-preview': case 'return-preview':
      case 'next-cue': case 'previous-cue': case 'clear-output': if (!modal) handleMenu(event.type); break;
      case 'new-schedule': if (!modal) openNewSchedule(); break;
      case 'import-songs': if (!modal) void importSongs().catch(report); break;
      case 'import-media': if (!modal) void importMedia().catch(report); break;
    }
  }), [applyPresentation, displaysChanged, fail, refresh, startDialog, modal, updateParticipants, removeLibraryWindow, openLibraryEditor]);

  useEffect(() => {
    let current = true;
    void call<Schedule[]>('schedules', profile.id).then(value => { if (current) setSchedules(value); }).catch(error => { if (current) fail(error.message); });
    return () => { current = false; };
  }, [profile.id, scheduleRevision, fail]);

  useEffect(() => {
    if (!schedule || initialPreview.current) return;
    initialPreview.current = true;
    if (preview) return;
    const entry = schedule.entries.find(entry => entry.item.kind === 'song') ?? schedule.entries[0];
    if (entry) void command('preview', prepare(entry.item, profile, model.translations, entry.id)).catch(error => fail(error.message));
  }, [schedule, preview, profile, model.translations, command, fail]);

  useEffect(() => {
    if (!showLibrary) return;
    let current = true;
    const timer = setTimeout(() => {
      for (const panel of ['songs', 'media'] as const) {
        if (panel !== tab && !libraryWindows[panel]) continue;
        const query = queries[panel];
        const key = JSON.stringify([query, libraryRevision]);
        const kind = panel === 'songs' ? 'song' : 'media';
        void call<Item[]>('items', { query, kind }).then(items => {
          if (current) setMatches(previous => ({ ...previous, [panel]: { key, items } }));
        }).catch(error => { if (current) fail(error.message); });
      }
    }, 100);
    return () => { current = false; clearTimeout(timer); };
  }, [showLibrary, tab, libraryWindows, queries, libraryRevision, fail]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (modal || nativeScheduleSheet.current || event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        void call<Display[]>('closeOutput').then(displaysChanged).catch(error => fail(error.message));
        return;
      }
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const binding = shortcutBinding(event);
      let action: Action | undefined;
      if (presentationRemote && live) {
        if (binding === 'PageUp') action = 'previous';
        if (binding === 'PageDown') action = 'next';
      }
      if (shortcuts) {
        if (binding === (onMac ? 'Meta' : 'Control') + '+KeyK') {
          event.preventDefault();
          focusLibrarySearch();
          return;
        }
        switch (shortcutActions.find(key => bindings[key] && bindings[key] === binding)) {
          case 'previewPrevious': case 'previewNext': {
            const backwards = binding === bindings.previewPrevious;
            if (live) action = backwards ? 'previous-part' : 'next-part';
            else if (preview) {
              event.preventDefault();
              const index = preview.index + (backwards ? -1 : 1);
              if (index >= 0 && index < preview.slides.length) {
                void command('preview', { ...preview, index }).catch(error => fail(error.message));
              }
              return;
            }
            break;
          }
          case 'livePrevious': if (live) action = 'previous'; break;
          case 'liveNext': if (live) action = 'next'; break;
          case 'goLive': if (preview) action = 'take-preview'; break;
          case 'clearOutput': action = 'clear'; break;
          case 'blackOutput': action = mode === 'black' ? 'resume' : 'black'; break;
          case 'toggleOutput':
            event.preventDefault();
            void call<Display[]>('toggleOutputs').then(displaysChanged).catch(error => fail(error.message));
            return;
        }
      }
      if (action) {
        event.preventDefault();
        void command(action).catch(error => fail(error.message));
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [bindings, shortcuts, presentationRemote, modal, preview, live, mode, command, fail, displaysChanged, focusLibrarySearch]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function saveSchedule(value: Schedule) {
    const saved = await call<Schedule>('saveSchedule', value);
    setSchedules(current => [saved, ...current.filter(candidate => candidate.id !== saved.id)]);
    return saved;
  }
  async function activateSchedule(value: Schedule) {
    await patch({ scheduleId: value.id, profileId: value.profileId });
    const first = value.entries[0];
    await command('preview', first ? prepare(first.item, profile, model.translations, first.id) : null);
    setModal(null);
  }
  async function updateCurrent(fn: (s: Schedule) => Schedule, target = schedule) {
    if (pendingSchedule.current) throw new Error(t('Another schedule change is saving. Try again in a moment.'));
    pendingSchedule.current = true;
    setScheduleBusy(true);
    try {
      const draft = { id: newId(), name: profile.name, profileId: profile.id, entries: [] };
      for (let attempt = 0; attempt < 2; attempt++) {
        const current = (await call<Schedule[]>('schedules', profile.id)).find(candidate => candidate.id === target?.id);
        if (target && !current) throw new Error(t('This schedule was removed. Open another schedule.'));
        const saved = await call<Schedule | null>('updateSchedule', { value: fn(current ?? draft), expected: current ?? null });
        if (!saved) continue;
        setSchedules(current => [saved, ...current.filter(candidate => candidate.id !== saved.id)]);
        if (!current) await patch({ scheduleId: saved.id });
        return;
      }
      throw new Error(t('The schedule changed while saving. Try again.'));
    } finally {
      pendingSchedule.current = false;
      setScheduleBusy(false);
    }
  }
  function add(item: Item, cue = true) {
    void (async () => {
      const entry = { id: newId(), item };
      await updateCurrent(current => ({ ...current, entries: [...current.entries, entry] }));
      if (cue) previewItem(item, entry.id);
      inform(t('Added to schedule') + ' · ' + item.title);
    })().catch(report);
  }
  function editEntry(entry: Entry) { startDialog({ name: 'edit', item: entry.item, entryId: entry.id, scheduleId: schedule?.id, existing: false }); }
  function submitScheduleName(nextName: string, target?: Schedule) {
    return target
      ? updateCurrent(value => ({ ...value, name: nextName }), target).then(close)
      : saveSchedule({ id: newId(), profileId: profile.id, name: nextName, entries: [] }).then(activateSchedule);
  }
  async function editScheduleName(target?: Schedule) {
    if (nativeScheduleSheet.current) return;
    if (onMac) {
      nativeScheduleSheet.current = true;
      setProblem('');
      try {
        const sheet = await call<{ supported: boolean; name?: string | null }>('scheduleNameSheet', {
          title: t(target ? 'Rename schedule' : 'New schedule'),
          field: t('Schedule name'), confirm: t(target ? 'Save' : 'Create'), cancel: t('Cancel'), initial: target?.name ?? ''
        });
        if (sheet.supported) {
          if (sheet.name) await submitScheduleName(sheet.name, target);
          return;
        }
      } catch (error) {
        report(error);
        return;
      } finally { nativeScheduleSheet.current = false; }
    }
    if (target) startDialog({ name: 'rename', schedule: target }, target.name);
    else startDialog({ name: 'new' });
  }
  async function scheduleAction(action: ScheduleAction) {
    switch (action) {
      case 'new': await editScheduleName(); break;
      case 'rename': if (schedule) await editScheduleName(schedule); break;
      case 'delete': if (schedule) startDialog({ name: action, schedule }); break;
      case 'export':
        if (schedule && await call<boolean>('exportSchedule', schedule.id)) inform(t('Schedule exported.'));
        break;
      case 'import': {
        const value = await call<Schedule | null>('importSchedule', profile.id);
        if (value) await activateSchedule(value);
        break;
      }
    }
  }
  async function showScheduleMenu(button: HTMLButtonElement) {
    const { left, bottom } = button.getBoundingClientRect();
    try {
      const choice = await call<ScheduleMenuChoice | null>('scheduleMenu', {
        x: left, y: bottom,
        labels: ['New', 'Rename', 'Export', 'Import', 'Delete', 'Service profiles', 'Schedule', 'Actions'].map(t)
      });
      if (!choice) return;
      if (choice.kind === 'action') {
        await scheduleAction(choice.action);
      } else if (choice.kind === 'schedule' && choice.id !== schedule?.id) {
        const updated = await call<Schedule[]>('schedules', profile.id);
        const value = updated.find(candidate => candidate.id === choice.id);
        if (!value) throw new Error(t('This schedule was removed. Open another schedule.'));
        await activateSchedule(value);
      } else if (choice.kind === 'profile' && choice.id !== profile.id) {
        await patch({ profileId: choice.id, scheduleId: 'none' });
        await command('preview', null);
      }
    } catch (error) { report(error); }
  }
  async function importSongs() {
    const { draft, songs } = await call<{ draft?: Item; songs: Item[] }>('importSong', profile.language);
    if (draft) startDialog({ name: 'edit', item: draft, existing: false, wholeSong: true, importedDraft: true });
    else if (songs.length) inform(songs.length + ' ' + t('songs imported'));
  }
  async function importMedia() {
    const media = await call<Media | null>('pickMedia');
    if (!media) return;
    const value = newItem(media.type, profile.language);
    await call('saveItem', { ...value, title: media.name.replace(/\.[^.]+$/, ''), slides: [{ ...value.slides[0], label: media.name, mediaId: media.id, mediaType: media.type }] });
    inform(t('Media imported.'));
  }
  const previewIndex = preview?.index ?? 0;
  const previewRuns = cueRuns(preview);
  const previewRow = previewRuns.findIndex(run => previewIndex <= run.last);
  const previewSlide = effectivePreview?.slides[previewIndex];
  const textEffects = (kind: Deck['kind']) => kind === 'song' ? model.settings.songTextEffects
    : kind === 'scripture' ? model.settings.scriptureTextEffects : undefined;
  useEffect(() => { setPlayingPreview(false); }, [previewSlide?.id, previewSlide?.mediaId, previewIndex]);
  const liveIndex = live?.index ?? 0;
  const browsed = scriptureMode && (!live?.entryId || scriptureBrowse?.entryId === live.entryId) ? scriptureBrowse : null;
  const chapterDeck = browsed ? prepare(browsed.item, profile, model.translations) : null;
  if (chapterDeck) chapterDeck.index = live?.kind === 'scripture' && mode === 'slide'
    ? chapterDeck.slides.findIndex(slide => slide.id === currentLiveSlide?.id) : -1;
  const scriptureFocus = browsed && browsed.index >= 0 && browsed.slideId === currentLiveSlide?.id ? browsed : undefined;
  const close = () => setModal(null);
  const songSectionColor = model.settings.songSectionHighlight ? model.settings.songSectionColor : undefined;
  const toggle = (modeName: 'black' | 'logo' | 'payment') => runCommand(mode === modeName ? 'resume' : modeName);

  const previewMonitor = <div className="canvas-wrap">
    <Stage slide={previewSlide} textEffects={textEffects(preview?.kind)} playing={playingPreview} scriptureChurchName={preview?.kind === 'scripture' ? model.settings.scriptureChurchName : undefined} placeholder={<div className="canvas-empty"><strong>{t('Nothing in Preview')}</strong><span>{t('Choose an item from the schedule or library.')}</span></div>} />
    {previewSlide?.mediaType === 'video' && <IconButton className="preview-play" label={t(playingPreview ? 'Pause video preview' : 'Play video preview')} onClick={() => setPlayingPreview(value => !value)}>
      {playingPreview ? <Pause size={17} /> : <Play size={17} />}
    </IconButton>}
  </div>;
  const liveTitle = chapterDeck?.title ?? live?.title;
  const audienceMonitor = <div className="canvas-wrap" data-mode={mode}>
    <Stage slide={live?.slides[liveIndex]} textEffects={textEffects(live?.kind)} playing mode={mode} startedAt={startedAt} logoId={model.settings.logoId} branding={model.settings}
      scriptureChurchName={live?.kind === 'scripture' ? model.settings.scriptureChurchName : undefined}
      placeholder={<div className="canvas-empty"><strong>{t('No slides live')}</strong><span>{t('Send a slide from Preview to begin.')}</span></div>} />
  </div>;

  const goLiveShortcut = shortcuts && bindings.goLive ? shortcutLabel(bindings.goLive, onMac) : '';
  const takeAction = <button type="button" className="button compact primary take-button"
    title={t('Show the selected cue on the audience displays') + (goLiveShortcut ? ` (${goLiveShortcut})` : '')}
    onClick={() => runCommand('take-preview')}>{t('Go Live')} <ArrowRight size={16} /></button>;
  const activeLines = model.presentation.lyricRange;
  const hasMoreLines = activeLines && activeLines.start + activeLines.count <
    (currentLiveSlide?.text.split(/\r?\n/).filter(line => line.trim()).length ?? 0);
  const liveActions = <div className="live-controls">
    <div className="step-buttons" role="group" aria-label={t('Slides')} data-mac-glass-group={onMac ? '' : undefined}>
      <IconButton label={t('Previous')} disabled={!live || (liveIndex === 0 && !activeLines?.start)} onClick={() => runCommand(activeLines ? 'previous-part' : 'previous')}><ChevronLeft size={20} /></IconButton>
      <IconButton label={t('Next')} disabled={!live || (liveIndex >= live.slides.length - 1 && !hasMoreLines && !(outputActive && mode === 'slide' && live.kind === 'song' && model.settings.stopDisplaysAtSongEnd))} onClick={() => runCommand(activeLines ? 'next-part' : 'next')}><ChevronRight size={20} /></IconButton>
    </div>
    <div className="visibility-buttons" role="group" aria-label={t('Audience output')} data-mac-glass-group={onMac ? '' : undefined}>
      {!preview && live && <IconButton className="button" label={t('Return Live to Preview')} onClick={() => runCommand('return-preview')}><Undo2 size={17} /></IconButton>}
      <IconButton className="button" label={t('Clear')} disabled={!live && mode === 'clear'} title={t('Remove the cue from Live')} onClick={() => runCommand('clear')}><Square size={21} /></IconButton>
      <IconButton className="button" label={t('Black')} aria-pressed={mode === 'black'} title={t('Temporarily blank the audience displays')} onClick={() => toggle('black')}><Eclipse size={21} /></IconButton>
      <IconButton className="button" label={t('Logo')} aria-pressed={mode === 'logo'} title={t('Temporarily show the audience logo')} onClick={() => toggle('logo')}><LogoIcon size={21} /></IconButton>
    </div>
  </div>;

  function saveLayout() {
    if (!saveWorkspaceLayout) return;
    void call('saveWorkspaceLayout').then(() => inform(t('Workspace layout saved.'))).catch(report);
  }

  function renderLibrary(panel: Tab) {
    const floating = Boolean(libraryWindows[panel]);
    const query = panel === 'bible' ? '' : queries[panel];
    const result = panel === 'bible' ? undefined : matches[panel];
    const loaded = result?.key === JSON.stringify([query, libraryRevision]);
    const items = loaded ? result.items : [];
    const setQuery = (value: string) => setQueries(previous => ({ ...previous, [panel]: value }));
    return <section id={floating ? 'content-library-' + panel : tab === panel ? 'content-library' : undefined} className="library panel" data-glass-panel="library">
      <div className="sidebar-heading"><h2>{floating ? t(tabs.find(([id]) => id === panel)![1]) : t('Content library')}</h2><div className="heading-actions">
        <IconButton label={t(floating ? 'Dock Library' : 'Pop out Library')} onClick={() => toggleLibraryWindow(panel)}>
          {floating ? <X size={17} /> : <PanelTopOpen size={18} />}
        </IconButton>
        {panel !== 'bible' && <IconButton label={t(panel === 'songs' ? 'New song' : 'New item')}
          onClick={() => openLibraryEditor(panel)}><Plus size={22} /></IconButton>}
      </div></div>
      {!floating && <div data-library-switcher />}
      {panel === 'bible' ? <BibleLibrary key={profile.id + ':' + profile.translation + ':' + profile.secondary} translations={model.translations} profile={profile} picker={model.settings.scripturePicker} input={inputs.bible} error={fail}
        recent={recentBibleReferences} onRecent={rememberBibleReference} onBrowse={browseScripture} onTake={takeScripture}
        onSchedule={item => add(item, false)} scheduleBusy={scheduleBusy} /> : <>
        <label className="search-box"><Search size={16} /><input ref={inputs[panel]} aria-label={t(panel === 'songs' ? 'Search songs' : 'Search media')} placeholder={t(panel === 'songs' ? 'Search songs' : 'Search media')} maxLength={300} value={query}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && items[0]) { setSelectedLibrary(items[0].id); previewItem(items[0]); } }} />
          {query ? <IconButton label={t('Clear search')} onClick={() => { setQuery(''); inputs[panel].current?.focus(); }}><X size={14} /></IconButton> : shortcuts && <kbd>{onMac ? '⌘ K' : 'Ctrl K'}</kbd>}
        </label>
        {panel === 'media' ? <MediaGrid items={items} selected={selectedLibrary} busy={scheduleBusy} loading={!loaded}
          onSelect={item => { setSelectedLibrary(item.id); previewItem(item); }}
          onAdd={add} onEdit={item => startDialog({ name: 'edit', item, existing: true })}
          onRemove={item => startDialog({ name: 'delete-library', item })} /> : <div className="library-scroll">
          {items.map(item => {
            const row = 'library:' + item.id;
            const action = swipe?.row === row ? (swipe.direction === 'left' ? 'delete' : 'add') : undefined;
            return <div key={item.id} data-swipe-row={row} data-swipe-action={action} className={'library-row' + (selectedLibrary === item.id ? ' selected-row' : '')}>
            <button type="button" title={item.title} aria-label={item.title} aria-current={selectedLibrary === item.id ? 'true' : undefined}
              className="row-main" onClick={() => { clearSwipe(); setSelectedLibrary(item.id); previewItem(item); }}>
              <span className="row-copy"><strong>{item.title}</strong>{item.author && <span>{item.author}</span>}</span>
            </button>
            {action ? <IconButton className="swipe-action" label={t(action === 'delete' ? 'Delete {title}' : 'Add {title} to schedule').replace('{title}', () => item.title)} disabled={action === 'add' && scheduleBusy}
              onClick={() => { clearSwipe(); if (action === 'delete') startDialog({ name: 'delete-library', item }); else add(item); }}>{action === 'delete' ? <Trash2 size={20} /> : <Plus size={20} />}</IconButton>
              : <div className="row-actions">
              <IconButton label={t('Edit item') + ' · ' + item.title} onClick={() => startDialog({ name: 'edit', item, existing: true })}><PenLine size={18} /></IconButton>
              <IconButton label={t('Add to schedule') + ' · ' + item.title} disabled={scheduleBusy} onClick={() => add(item)}><Plus size={20} /></IconButton>
            </div>}
          </div>; })}
          {!items.length && <div className="empty-line">{t(loaded ? 'No matching items.' : 'Searching…')}</div>}
          {model.settings.resurseCrestine && <OnlineSongResults query={query}
            open={item => startDialog({ name: 'edit', item, existing: false, wholeSong: true, importedDraft: true })} />}
        </div>}
      </>}
    </section>;
  }

  const schedulePane = <section key="schedule" id="service-schedule" className="schedule panel" data-glass-panel="schedule" hidden={!showSchedule}>
          <div className="sidebar-heading schedule-heading">
            <h2>{t(onMac ? 'Schedule' : 'Service schedule')}</h2>
            <button className="button schedule-dropdown" type="button" aria-haspopup="menu"
              aria-label={t('Service schedule') + ' · ' + scheduleName} title={scheduleName} disabled={scheduleBusy}
              onClick={event => void showScheduleMenu(event.currentTarget)}>
              <span className="schedule-name"><span>{scheduleName}</span>{scheduleDate && <small>{scheduleDate}</small>}</span><ChevronDown size={15} />
            </button>
          </div>
          {schedule && <p className="schedule-count muted">{itemCount(schedule.entries.length, t)}</p>}
          {participants.some(person => person.online || person.access !== 'control') && <div className="schedule-participants" aria-label={t('Service participants')}>
            {participants.filter(person => person.online || person.access !== 'control').map(person => <details className="participant-menu menu" key={person.id}>
              <summary className="participant-badge" title={person.firstName + ' · ' + t(person.access === 'control' ? 'Online' : person.access === 'view' ? 'View only' : 'Blocked for this service')}
                aria-label={person.firstName + ' · ' + t('Service access')}>
                {person.avatar ? <img src={person.avatar} alt="" /> : <span>{person.firstName}</span>}
                {person.online && <i className="status-dot" />}
              </summary>
              <div className="menu-content">
                {person.access !== 'control' && <button onClick={event => { event.currentTarget.closest('details')!.open = false; restrictParticipant(person.id, 'control'); }}>{t('Restore access')}</button>}
                {person.access !== 'view' && <button onClick={event => { event.currentTarget.closest('details')!.open = false; restrictParticipant(person.id, 'view'); }}>{t('View only')}</button>}
                {person.access !== 'blocked' && <button className="danger" onClick={event => { event.currentTarget.closest('details')!.open = false; restrictParticipant(person.id, 'blocked'); }}>{t('Block for this service')}</button>}
              </div>
            </details>)}
          </div>}
          <div className="schedule-scroll">
            {schedule?.entries.map((entry, index) => {
              const current = preview?.entryId === entry.id;
              const avatar = entry.addedBy ? participants.find(person => person.id === entry.addedBy?.id)?.avatar : undefined;
              const row = 'schedule:' + entry.id;
              const action = swipe?.row === row ? (swipe.direction === 'left' ? 'remove' : 'edit') : undefined;
              const remove = () => void updateCurrent(value => ({ ...value, entries: value.entries.filter(candidate => candidate.id !== entry.id) })).catch(report);
              return <div key={entry.id} data-swipe-row={row} data-swipe-action={action} className={'schedule-row' + (current ? ' selected-row' : '')}>
                <button type="button" title={entry.item.title} aria-label={entry.item.title} className="row-main" aria-current={current ? 'true' : undefined} onClick={() => { clearSwipe(); previewItem(entry.item, entry.id); }}>
                  <span className="row-number" aria-hidden="true">{index + 1}.</span>
                  <span className="row-copy"><strong>{entry.item.title}</strong>
                    {entry.addedBy && <span className="added-by">{t('Added by')} {avatar ? <img src={avatar} alt={entry.addedBy.firstName} /> : entry.addedBy.firstName}</span>}
                  </span>
                </button>
                {action ? <IconButton className="swipe-action" label={t(action === 'remove' ? 'Remove {title} from schedule' : 'Edit {title}').replace('{title}', () => entry.item.title)} disabled={action === 'remove' && scheduleBusy}
                  onClick={() => { clearSwipe(); if (action === 'remove') remove(); else editEntry(entry); }}>{action === 'remove' ? <X size={20} /> : <PenLine size={20} />}</IconButton>
                  : (onMac || current) && <div className="row-actions" role="group" aria-label={entry.item.title}>
                  <IconButton label={t('Edit item')} onClick={() => editEntry(entry)}><PenLine size={18} /></IconButton>
                  <IconButton label={t('Move up')} disabled={index === 0 || scheduleBusy} onClick={() => void updateCurrent(value => {
                    const at = value.entries.findIndex(candidate => candidate.id === entry.id);
                    return at > 0 ? { ...value, entries: move(value.entries, at, -1) } : value;
                  }).catch(report)}><ArrowUp size={18} /></IconButton>
                  <IconButton label={t('Move down')} disabled={index === schedule.entries.length - 1 || scheduleBusy} onClick={() => void updateCurrent(value => {
                    const at = value.entries.findIndex(candidate => candidate.id === entry.id);
                    return at >= 0 && at < value.entries.length - 1 ? { ...value, entries: move(value.entries, at, 1) } : value;
                  }).catch(report)}><ArrowDown size={18} /></IconButton>
                  <IconButton label={t('Remove from schedule')} disabled={scheduleBusy} onClick={remove}><X size={18} /></IconButton>
                </div>}
              </div>;
            })}
            {!schedule?.entries.length && <div className="empty-line">{t('No items scheduled.')}</div>}
          </div>
        </section>;
  const libraryPane = <div key="library" className="library-dock" ref={libraryDock} hidden={!showLibrary || !tab} />;

  return <LanguageContext.Provider value={model.settings.uiLanguage}><div ref={app} className={'app' + (onMac ? ' mac-operator' : '') + (model.nativeGlass ? ' native-glass' : '') + (workspaceGlass ? ' workspace-glass' : '')}>
    {!model.nativeGlass && <header className="app-header">
      <div className="brand">
        <img src={appearance === 'dark' ? './ilumin8-dark.png' : brandIcon} alt="" /><strong>Ilumin8</strong>
        {mode === 'slide' && live?.kind === 'song' && <span className="song-live-indicator" role="img" aria-label={t('Song live')} />}
      </div>
      <div className="workspace-toolbar" role="group" aria-label={t('Workspace layout')}>
        <IconButton label={t('Library')} aria-controls="content-library" aria-pressed={showLibrary}
          onClick={() => void patch({ showLibrary: !showLibrary }).catch(report)}><FolderOpen size={18} /></IconButton>
        <IconButton label={t('Schedule')} aria-controls="service-schedule" aria-pressed={showSchedule}
          onClick={() => void patch({ showSchedule: !showSchedule }).catch(report)}><Layers size={18} /></IconButton>
      </div>
      <div className="header-tools">
        {saveWorkspaceLayout && <IconButton label={t('Save workspace layout')} className="button primary" onClick={saveLayout}><Check size={18} /></IconButton>}
        <IconButton label={t('Payment slide')} disabled={!model.settings.paymentImageId} aria-pressed={mode === 'payment'}
          onClick={() => toggle('payment')}><Gift size={19} /></IconButton>
        <IconButton label={t('Wallpapers')} aria-haspopup="dialog" onClick={() => startDialog({ name: 'wallpapers' })}><LogoIcon size={21} /></IconButton>
        <IconButton className={'output-button' + (outputActive ? ' connected' : '')} label={t('Audience output')} onClick={() => startDialog({ name: 'settings', panel: 'displays' })}><Monitor size={22} /></IconButton>
        <IconButton label={t(outputActive ? 'Disable live displays' : 'Enable live displays')} aria-pressed={outputActive}
          className={outputActive ? 'output-enabled' : ''} onClick={() => void toggleDisplays().catch(report)}><Video size={17} /></IconButton>
        <IconButton label={t('Settings')} className="header-settings" onClick={() => startDialog({ name: 'settings', panel: 'appearance' })}><SettingsIcon size={22} /></IconButton>
      </div>
    </header>}

    <main className={'workspace' + (scriptureMode ? ' scripture-workspace' : '')}>
      <aside className={'sidebar' + (libraryPosition === 'above' ? ' library-first' : '')} hidden={(!showLibrary || !tab) && !showSchedule} aria-label={t('Service schedule') + ' / ' + t('Content library')}>
        {libraryPosition === 'above' ? [libraryPane, schedulePane] : [schedulePane, libraryPane]}
        {tabs.map(([panel]) => createPortal(renderLibrary(panel), libraryHosts[panel], panel))}
        {tab && createPortal(<LibrarySwitcher current={tab} label={t('Content library')}
          options={dockedTabs.map(([id, name]) => [id, t(name)] as const)}
          select={id => void patch({ libraryTab: id }).catch(report)} />, librarySwitcherHost)}
      </aside>

      <div className="presentation-workspace">
        {!scriptureMode && <section className="presentation-panel preview-panel panel" aria-label={t('Preview')} data-glass-panel="preview">
          <header className="deck-heading">
            <div className="deck-title">
              {onMac && preview?.title && <p className="deck-label">{t('Preview')}</p>}
              <h3 title={preview?.title}>{preview?.title ?? t(onMac ? 'Preview' : 'No cue queued')}</h3>
            </div>
            {preview && <div className="preview-actions">
              <span className="slide-count">{previewRow + 1} / {previewRuns.length}</span>
              {takeAction}
            </div>}
          </header>
          <SlideList deck={preview} songSectionColor={songSectionColor} select={index => { if (preview) runCommand('preview', { ...preview, index }); }} />
          {previewMonitor}
        </section>}

        <section className="presentation-panel live-panel panel" aria-label={t('Live')} data-glass-panel="live">
          <header className="deck-heading">
            <div className="deck-title">
              {onMac && liveTitle && <p className="deck-label">{t('Live')}</p>}
              <h3 title={liveTitle}>{liveTitle ?? t(onMac ? 'Live' : 'Audience output')}</h3>
            </div>
            {liveActions}
          </header>
          {scriptureMode && preview && <section className="scripture-preview" aria-label={t('Preview')}>
            <span className="muted">{t('Preview')}</span>
            <strong title={preview.title}>{preview.title}</strong>
            {takeAction}
          </section>}
          <SlideList deck={chapterDeck ?? live} live songSectionColor={songSectionColor} lyricRange={model.presentation.lyricRange} chapter={Boolean(chapterDeck)} focus={scriptureFocus} busy={scheduleBusy}
            addToSchedule={browsed ? index => {
              const slide = browsed.item.slides[index];
              add({ ...browsed.item, id: newId(), title: slide.heading ?? slide.label, slides: [slide] }, false);
            } : undefined}
            select={index => {
              if (browsed) takeScripture(browsed.item, index);
              else runCommand('jump', index);
            }} />
          {audienceMonitor}
        </section>
      </div>
    </main>

    <div className="workspace-feedback" aria-live="polite">
      {!modal && (problem ? <div className="workspace-message error">
        <span role="alert">{problem}</span>
        <IconButton label={t('Dismiss error')} onClick={() => setProblem('')}><X size={14} /></IconButton>
      </div> : notice && <div className="workspace-message">{notice}</div>)}
    </div>

    {modal?.name === 'settings' && <SettingsDialog key={modal.panel} model={model} start={modal.panel} close={close} patch={patch} refresh={refresh} displaysChanged={displaysChanged} />}
    {modal?.name === 'guide' && <OperatorGuide close={close} openSettings={panel => startDialog({ name: 'settings', panel })} />}
    {modal?.name === 'wallpapers' && <Dialog title={t('Wallpapers')} close={close} className="wallpaper-picker">
      <div className="dialog-body"><WallpaperSettings selected={backgroundId} backgroundType={backgroundType} patch={patch} /></div>
    </Dialog>}
    {modal?.name === 'edit' && <ItemEditor initial={modal.item} startWholeSong={modal.wholeSong} importedDraft={modal.importedDraft}
      quickSong={!modal.item.title && modal.item.kind === 'song' && !modal.importedDraft}
      canAddToSchedule={Boolean(schedule)} close={close} canDelete={modal.existing} inSchedule={!!modal.entryId}
      remove={async id => { await call('deleteItem', id); close(); inform(t('Item removed from library.')); }}
      save={async (item, copyToLibrary, addToSchedule) => {
        const saved = await call<Item>('saveEditor', { item, scheduleId: modal.scheduleId, entryId: modal.entryId,
          copyToLibrary, addToScheduleId: addToSchedule ? schedule?.id : undefined });
        const isPreviewed = (modal.entryId && preview?.entryId === modal.entryId) || (!preview?.entryId && selectedLibrary === saved.id);
        if (isPreviewed) await command('preview', prepare(saved, profile, model.translations, modal.entryId));
        close(); inform(t('Item saved.') + ' · ' + saved.title);
      }} />}
    {(modal?.name === 'new' || modal?.name === 'rename') && <Dialog title={t(modal.name === 'new' ? 'New schedule' : 'Rename')} close={close}>
      <form className="dialog-form" onSubmit={event => {
        event.preventDefault();
        setSaving(true);
        const request = submitScheduleName(name, modal.name === 'rename' ? modal.schedule : undefined);
        void request.catch(report).finally(() => setSaving(false));
      }}>
        <div className="dialog-body"><label className="field">{t('Schedule name')}<input autoFocus required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
          {problem && <p className="form-error" role="alert">{problem}</p>}</div>
        <footer className="dialog-footer"><button type="button" className="button" onClick={close}>{t('Cancel')}</button><button className="button primary" disabled={saving || !name.trim()}>{t(modal.name === 'new' ? 'Create' : 'Save')}</button></footer>
      </form>
    </Dialog>}
    {modal?.name === 'delete' && <Dialog title={t('Delete schedule')} close={close}>
      <div className="dialog-body"><p>{t('Delete this saved schedule?')} <strong>{modal.schedule.name}</strong></p>{problem && <p className="form-error" role="alert">{problem}</p>}</div>
      <footer className="dialog-footer"><button className="button" onClick={close}>{t('Cancel')}</button><button className="button danger" onClick={() => void call('deleteSchedule', modal.schedule.id).then(close).catch(report)}>{t('Delete schedule')}</button></footer>
    </Dialog>}
    {modal?.name === 'delete-library' && <Dialog title={t('Delete from library')} close={close}>
      <div className="dialog-body"><p>{t('Delete this item from the library?')} <strong>{modal.item.title}</strong></p>{problem && <p className="form-error" role="alert">{problem}</p>}</div>
      <footer className="dialog-footer"><button className="button" onClick={close}>{t('Cancel')}</button><button className="button danger" disabled={saving} onClick={() => {
        setSaving(true);
        void call('deleteItem', modal.item.id).then(() => { close(); inform(t('Item removed from library.')); }).catch(report).finally(() => setSaving(false));
      }}>{t('Delete')}</button></footer>
    </Dialog>}
  </div></LanguageContext.Provider>;
}

function prepare(item: Item, profile: Profile, translations: Translation[], entryId?: string): Deck {
  const order = songPresentationSlides(item);
  const credit = item.kind === 'song' && item.source
    ? [item.source.author, item.source.copyright, 'Resurse Creștine · CC BY-NC-SA 3.0'].filter(Boolean).join(' · ')
    : '';
  return { title: item.title, entryId, kind: item.kind, lowerThirdParts: item.lowerThirdParts, index: 0, slides: order.map(slide => ({
    ...(item.kind === 'scripture' ? layoutSavedScripture(slide, translations) : slide),
    ...(credit && { caption: [slide.caption, credit].filter(Boolean).join(' · ').slice(0, 18000) }),
    theme: slide.theme ?? profile.theme, font: slide.font ?? profile.font, transition: slide.transition ?? profile.transition
  })) };
}

export function App() {
  const [model, setModel] = useState<Bootstrap | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => { void call<Bootstrap>('bootstrap').then(setModel).catch(error => setProblem(error.message)); }, []);
  if (!model) return <div className="startup"><img src={brandIcon} alt="" /><strong>Ilumin8</strong><span role="status">{problem || 'Opening workspace…'}</span></div>;
  return <Desk initial={model} />;
}
