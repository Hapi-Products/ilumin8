import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { LanguageContext, useText } from './locale';
import { resolveSettingsPanel, settingsSidebarSections, SettingsDialog, type SettingsPanel } from './Settings';
import { call, statiProfileName, type Bootstrap, type Display, type Settings, type StatiProfile, type StatiStatus } from './types';
import { setInterfaceAccent } from './interface-accent';
import { useSettingsGlass } from './useSettingsGlass';
import './settings-window.css';

export function SettingsWindow({ initialPanel }: { initialPanel: string }) {
  const [model, setModel] = useState<Bootstrap>();
  const [panel, setPanel] = useState<SettingsPanel>(() => resolveSettingsPanel(initialPanel));
  const [searchTarget, setSearchTarget] = useState<{ id: string }>();
  const [visible, setVisible] = useState(true);
  const [nativeSidebar, setNativeSidebar] = useState(false);
  const [failure, setFailure] = useState('');
  const [account, setAccount] = useState<StatiProfile>();
  const language = model?.settings.uiLanguage ?? 'en';
  const appearance = model?.settings.appearance === 'system' || !model
    ? model?.darkAppearance ? 'dark' : 'light'
    : model.settings.appearance;
  const t = useText(language);
  const accent = model?.settings.accentColor || model?.systemAccent;
  useSettingsGlass(!!model, accent);

  const refresh = useCallback(async () => {
    const value = await call<Bootstrap>('bootstrap');
    setModel(value);
  }, []);
  const patch = useCallback(async (value: Partial<Settings>) => {
    const settings = await call<Settings>('setSettings', value);
    setModel(previous => previous && { ...previous, settings });
  }, []);
  const displaysChanged = useCallback((displays: Display[]) => {
    setModel(previous => previous && { ...previous, displays });
  }, []);
  const close = () => { void call('closePreferences').catch(error => setFailure(error.message)); };

  useEffect(() => {
    let active = true;
    const unsubscribe = window.ilumin8?.on(event => {
      switch (event.type) {
        case 'settings-panel':
          setPanel(resolveSettingsPanel(event.panel));
          setSearchTarget(event.target ? { id: event.target } : undefined);
          break;
        case 'settings-visibility': setVisible(event.visible); break;
        case 'stati': if (active) setAccount(event.status.profile); break;
        case 'system-accent': setModel(previous => previous && { ...previous, systemAccent: event.accent }); break;
        case 'appearance': setModel(previous => previous && { ...previous, darkAppearance: event.dark }); break;
        case 'configuration': setModel(previous => previous && { ...previous, settings: event.settings }); break;
        case 'displays': void call<Display[]>('displays').then(displaysChanged).catch(error => setFailure(error.message)); break;
        case 'profiles': case 'translations': void refresh().catch(error => setFailure(error.message)); break;
      }
    });
    void call<string>('preferencesLocation').then(value => setPanel(resolveSettingsPanel(value))).catch(error => setFailure(error.message));
    void refresh().catch(error => setFailure(error.message));
    void call<StatiStatus>('statiStatus').then(value => { if (active) setAccount(value.profile); }).catch(() => {});
    return () => { active = false; unsubscribe?.(); };
  }, [displaysChanged, refresh]);

  useLayoutEffect(() => {
    document.documentElement.dataset.appearance = appearance;
    document.documentElement.lang = language;
    setInterfaceAccent(document.documentElement, accent);
  }, [appearance, language, accent]);

  const syncSidebar = useEffectEvent(() => call<boolean>('settingsSidebar', {
    sections: settingsSidebarSections(t),
    selected: panel, searchPlaceholder: t('Search settings'), emptyLabel: t('No matching settings'),
    ...(account ? { account: { name: statiProfileName(account), subtitle: t('Stați account'), avatar: account.avatar } } : {})
  }));
  const initialized = !!model;
  useEffect(() => {
    if (!initialized) return;
    let active = true;
    void syncSidebar().then(value => { if (active) setNativeSidebar(value); })
      .catch(error => { if (active) setFailure(error.message); });
    return () => { active = false; };
  }, [initialized, language, panel, accent, account?.firstName, account?.lastInitial, account?.avatar]);

  if (!model) return <main className="settings-window-startup" role={failure ? 'alert' : 'status'}>{failure || t('Loading settings…')}</main>;
  return <LanguageContext.Provider value={language}>
    <SettingsDialog model={model} start={panel} close={close} patch={patch} refresh={refresh} displaysChanged={displaysChanged}
      onSelectPanel={(next, target) => { setPanel(next); setSearchTarget(target ? { id: target } : undefined); }}
      searchTarget={searchTarget} nativeSidebar={nativeSidebar} visible={visible} account={account} />
    {failure && <p className="settings-window-error" role="alert">{failure}</p>}
  </LanguageContext.Provider>;
}
