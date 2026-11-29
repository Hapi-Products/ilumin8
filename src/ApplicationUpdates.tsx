import { useEffect, useState } from 'react';
import { call, type UpdateState } from './types';
import { useText } from './locale';
import { SettingsAction } from './SettingsAction';

export function ApplicationUpdates() {
  const t = useText();
  const [status, setStatus] = useState<UpdateState>();
  const [busy, setBusy] = useState(false);
  const [launchAtLogin, setLaunchAtLogin] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let mounted = true;
    void call<UpdateState>('updateStatus').then(value => { if (mounted) setStatus(value); })
      .catch(error => { if (mounted) setError(error.message); });
    void call<boolean | null>('launchAtLogin').then(value => { if (mounted) setLaunchAtLogin(value); }).catch(() => {});
    const unsubscribe = window.ilumin8?.on(event => { if (event.type === 'app-update') setStatus(event.data); });
    return () => { mounted = false; unsubscribe?.(); };
  }, []);
  async function run(method: 'checkForUpdates' | 'installUpdate') {
    setError('');
    setBusy(true);
    try { setStatus(await call<UpdateState>(method)); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  async function changeStartup(enabled: boolean) {
    setError('');
    setBusy(true);
    try { setLaunchAtLogin(await call<boolean>('setLaunchAtLogin', enabled)); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  const working = busy || status?.phase === 'checking' || status?.phase === 'downloading' || status?.phase === 'installing';
  return <div className="settings-stack">
    {status && <>
      <div className="setting-record">
        <div><strong>Ilumin8 {status.version}</strong>{status.nextVersion && <p className="muted">{t('Available version')} {status.nextVersion}</p>}</div>
      </div>
      <p role={status.phase === 'error' ? 'alert' : 'status'}>{t(status.message)}</p>
      {status.phase === 'downloading' && <progress aria-label={t('Update download')} max={100} value={status.percent} />}
    </>}
    <div className="button-line">
      <SettingsAction name="ArrowDown" symbol="arrow.clockwise" label={t('Check for updates')} disabled={working || status?.phase === 'ready'} onClick={() => void run('checkForUpdates')} />
      {status?.phase === 'ready' && <SettingsAction name="ArrowDown" symbol="arrow.down.circle" label={t('Restart and update')} className="primary" disabled={working} onClick={() => void run('installUpdate')} />}
    </div>
    {launchAtLogin !== null && <label className="setting-record settings-toggle" data-setting="launch-at-login" tabIndex={-1}>
      <span>{t('Open Ilumin8 at login')}</span><input type="checkbox" role="switch" checked={launchAtLogin} disabled={busy}
        onChange={event => void changeStartup(event.target.checked)} />
    </label>}
    {error && <p role="alert" className="form-error">{t(error)}</p>}
  </div>;
}
