import { useEffect, useState } from 'react';
import { useText } from './locale';
import { SettingsAction } from './SettingsAction';
import { call, type SongInboxStatus } from './types';

export function SongInboxSettings() {
  const t = useText();
  const [status, setStatus] = useState<SongInboxStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => void call<SongInboxStatus>('songInboxStatus').then(value => { if (active) setStatus(value); })
      .catch(failure => { if (active) setError(failure.message); });
    load();
    const stop = window.ilumin8?.on(event => { if (event.type === 'song-inbox') load(); });
    return () => { active = false; stop?.(); };
  }, []);

  async function run(action: 'connectSongInbox' | 'disconnectSongInbox' | 'openSongInbox' | 'checkSongInbox') {
    setBusy(true);
    setError('');
    try {
      const next = await call<SongInboxStatus | undefined>(action);
      if (next) setStatus(next);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="preferences-group" data-setting="song-inbox" tabIndex={-1} aria-label={t('Song import folder')}>
    <div className="setting-record">
      <div className="settings-row-copy"><strong>{t('Song import folder')}</strong>
        <p className="muted">{status?.folder ?? t('Choose a folder dedicated to song imports. Unsupported files move to Incompatible Files.')}</p>
      </div>
      <div className="button-line">
        {status?.folder ? <>
          <SettingsAction name="ArrowDown" symbol="arrow.clockwise" label={t('Check import folder')} disabled={busy} onClick={() => void run('checkSongInbox')} />
          <SettingsAction name="FolderOpen" label={t('Open import folder')} disabled={busy} onClick={() => void run('openSongInbox')} />
          <SettingsAction name="X" label={t('Disconnect import folder')} disabled={busy} onClick={() => void run('disconnectSongInbox')} />
        </> : <SettingsAction name="Plus" label={t('Choose import folder')} disabled={busy || !status} onClick={() => void run('connectSongInbox')} />}
      </div>
    </div>
    {status?.notice && <p className="settings-row-note muted" role="status">{status.notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
