import { useEffect, useState } from 'react';
import { call, type Display, type OutputConfiguration, type OutputLayout, type OutputRole, type StageOptions } from './types';
import { useText } from './locale';

const roles: [OutputRole, string][] = [['audience', 'Audience'], ['stream', 'Online'], ['stage', 'Stage']];
const layouts: [OutputLayout, string][] = [['full', 'Full screen'], ['lower-third', 'Lower third'], ['stacked', 'Stacked translations']];

export function DisplayControl({ displays, changed }: { displays: Display[]; changed: (displays: Display[]) => void }) {
  const t = useText();
  const [config, setConfig] = useState<OutputConfiguration>();
  const [saved, setSaved] = useState<OutputConfiguration>();
  const [minutes, setMinutes] = useState('5');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const routes = config?.routes ?? [];
  const available = displays.filter(display => !display.operator);
  const selected = routes.filter(route => available.some(display => display.id === route.id));
  const hasChanges = Boolean(config && saved &&
    (JSON.stringify(config.routes) !== JSON.stringify(saved.routes) || JSON.stringify(config.stage) !== JSON.stringify(saved.stage)));
  const active = displays.some(display => display.output || display.stage || display.stream);
  const duration = Number(minutes);
  useEffect(() => {
    let mounted = true;
    void call<OutputConfiguration>('outputConfiguration').then(value => {
      if (mounted) { setConfig(value); setSaved(value); }
    }).catch(error => { if (mounted) setError(error.message); });
    const unsubscribe = window.ilumin8?.on(event => {
      if (event.type === 'stage-timer') setConfig(current => current && { ...current, timerEndAt: event.timerEndAt });
    });
    return () => { mounted = false; unsubscribe?.(); };
  }, []);

  function select(id: number, choice: '' | OutputRole) {
    setConfig(current => {
      if (!current) return current;
      const next = current.routes.filter(route => route.id !== id && (!choice || choice === 'audience' || route.role !== choice));
      if (choice) next.push({ id, role: choice, layout: choice === 'stream' ? 'lower-third' : 'full' });
      return { ...current, routes: next };
    });
    setError('');
  }

  function setLayout(id: number, layout: OutputLayout) {
    setConfig(current => current && { ...current, routes: current.routes.map(route => route.id === id ? { ...route, layout } : route) });
  }

  function setStageOption(key: keyof StageOptions, value: boolean) {
    setConfig(current => current && { ...current, stage: { ...current.stage, [key]: value } });
  }

  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try { await action(); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  async function setTimer(seconds: number | null) {
    const timerEndAt = await call<number | null>('setStageTimer', seconds);
    setConfig(current => current && { ...current, timerEndAt });
  }

  async function saveSetup() {
    if (!config) return;
    const value = await call<OutputConfiguration>('saveOutputConfiguration', { ...config, routes: selected });
    setSaved(value);
    setConfig(value);
  }

  return <div className="settings-stack">
    {!available.length && <p className="muted">{t('Connect an extended display to send output.')}</p>}
    {available.length > 0 && <div className="preferences-group">
      {available.map(display => {
        const assigned = routes.find(route => route.id === display.id)?.role ?? '';
        return <div className="setting-record display-setting" key={display.id}>
          <strong dir="auto">{display.label}</strong>
          <div className="button-line">
            <select aria-label={display.label + ' ' + t('display role')} disabled={busy || !config}
              value={assigned} onChange={event => select(display.id, event.target.value as '' | OutputRole)}>
              <option value="">{t('Off')}</option>
              {roles.map(([role, label]) => <option key={role} value={role}>{t(label)}</option>)}
            </select>
            <button className="button" type="button" aria-label={t('Identify') + ' · ' + display.label}
              title={active ? t('Stop presentation displays before identifying a screen.') : undefined}
              disabled={busy || !config || active}
              onClick={() => void run(() => call<void>('identifyDisplay', { id: display.id, role: assigned }))}>{t('Identify')}</button>
          </div>
        </div>;
      })}
    </div>}

    <div className="button-line" data-setting="display-roles" tabIndex={-1}>
      <button className="button" type="button" disabled={busy || !hasChanges} onClick={() => void run(saveSetup)}>
        {t('Save setup')}
      </button>
      {active ? <button className="button" type="button" disabled={busy} onClick={() => void run(async () => {
        changed(await call<Display[]>('closeOutput'));
      })}>{t('Stop displays')}</button> :
        <button className="button primary" type="button" disabled={busy || !selected.length} onClick={() => void run(async () => {
          if (hasChanges) await saveSetup();
          changed(await call<Display[]>('openOutput', selected));
        })}>{t('Start displays')}</button>}
    </div>

    {selected.some(route => route.role === 'stage') && config && <details className="display-options">
      <summary data-setting="stage-options">{t('Stage options')}</summary>
      <label className="switch-row"><span>{t('Clock with seconds')}</span><input type="checkbox" checked={config.stage.clock} onChange={event => setStageOption('clock', event.target.checked)} /></label>
      <label className="switch-row"><span>{t('Show next cue')}</span><input type="checkbox" checked={config.stage.nextCue} onChange={event => setStageOption('nextCue', event.target.checked)} /></label>
      <div className="fields-row">
        <label className="field">{t('Timer duration (minutes)')}<input type="number" min="1" max="180" value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
        <button className="button" type="button" disabled={busy || !Number.isInteger(duration) || duration < 1 || duration > 180}
          onClick={() => void run(() => setTimer(duration * 60))}>{t('Start timer')}</button>
        {config.timerEndAt != null && <button className="button" type="button" disabled={busy}
          onClick={() => void run(() => setTimer(null))}>{t('Stop timer')}</button>}
      </div>
    </details>}

    {selected.length > 0 && <details className="display-options">
      <summary data-setting="display-layouts">{t('Advanced layouts')}</summary>
      {selected.map(route => {
        const display = available.find(candidate => candidate.id === route.id)!;
        return <label className="setting-record" key={route.id}>
          <span>{display.label}</span>
          <select aria-label={display.label + ' ' + t('output layout')} disabled={busy}
            value={route.layout ?? (route.role === 'stream' ? 'lower-third' : 'full')}
            onChange={event => setLayout(display.id, event.target.value as OutputLayout)}>
            {layouts.map(([layout, label]) => <option key={layout} value={layout}>{t(label)}</option>)}
          </select>
        </label>;
      })}
    </details>}
    {error && <p role="alert" className="form-error">{t(error)}</p>}
  </div>;
}
