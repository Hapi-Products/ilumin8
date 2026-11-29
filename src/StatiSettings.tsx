import { useEffect, useState } from 'react';
import { Check, CircleHelp, X } from './icons';
import { ExternalLink, Link2, RefreshCw, Unplug } from 'lucide-react';
import { IconButton } from './components';
import { useText } from './locale';
import { call, statiProfileName, type StatiStatus } from './types';
import './stati-settings.css';

export function StatiSettings() {
  const t = useText();
  const [status, setStatus] = useState<StatiStatus>();
  const [name, setName] = useState('Ilumin8');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const invitation = status?.invitation;
  const pairing = Boolean(invitation);
  useEffect(() => {
    let active = true;
    const refresh = () => void call<StatiStatus>('statiStatus')
      .then(value => { if (active) setStatus(value); })
      .catch(error => { if (active) setError(error.message); });
    refresh();
    const unsubscribe = window.ilumin8?.on(event => {
      if (event.type === 'stati') setStatus(value => ({
        ...event.status,
        invitation: event.status.invitation?.url === value?.invitation?.url ? value?.invitation : event.status.invitation
      }));
    });
    const timer = window.setInterval(() => { if (pairing) refresh(); }, 2500);
    return () => { active = false; unsubscribe?.(); window.clearInterval(timer); };
  }, [pairing]);

  async function run(action: () => Promise<StatiStatus | void>) {
    setBusy(true);
    setError('');
    try { const value = await action(); if (value) setStatus(value); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  const configure = (value: Pick<Partial<StatiStatus>, 'source' | 'publish'>) => void run(async () => {
    const updated = await call<StatiStatus>('statiConfigure', value);
    setStatus(updated);
    return updated.source || updated.publish ? call<StatiStatus>('statiSync') : updated;
  });
  const disabled = busy || status?.busy === true;
  const person = status?.profile;
  const profileName = person ? statiProfileName(person) : '';
  const photoInitial = person ? Array.from(person.firstName)[0]?.toLocaleUpperCase() : '';

  return <section className="settings-stack stati-settings" aria-label={t('Stați account')} data-setting="stati-account" tabIndex={-1}>
    {status?.paired && <header className="stati-account-heading">
      <div className="stati-account-profile">
        {person && <span className="stati-profile-avatar" aria-hidden="true">
          {person.avatar ? <img src={person.avatar} alt="" /> : photoInitial}
        </span>}
        <div><h3 dir="auto">{person ? profileName : t('Stați account')}</h3>
          {person && <p className="muted">{t('Stați account')}</p>}
        </div>
      </div>
      <div className="button-line">
        <IconButton label={t('Sync now')} className="settings-action" data-settings-symbol="arrow.clockwise"
          disabled={disabled || (!status.publish && !status.source)}
          onClick={() => void run(() => call<StatiStatus>('statiSync'))}><RefreshCw size={17} /></IconButton>
        <IconButton label={t('Disconnect')} className="settings-action" data-settings-symbol="rectangle.portrait.and.arrow.right"
          aria-expanded={confirm} disabled={disabled} onClick={() => setConfirm(!confirm)}><Unplug size={17} /></IconButton>
      </div>
    </header>}
    {confirm && status?.paired && <div className="preferences-group setting-record">
      <span>{t('Disconnect Stați from this computer? Your local songs will be kept.')}</span>
      <div className="button-line">
        <IconButton label={t('Cancel')} onClick={() => setConfirm(false)}><X size={17} /></IconButton>
        <IconButton label={t('Confirm disconnect')} className="settings-action danger" data-settings-symbol="checkmark"
          disabled={disabled} onClick={() => void run(async () => {
            const value = await call<StatiStatus>('statiDisconnect');
            setConfirm(false);
            return value;
          })}><Check size={17} /></IconButton>
      </div>
    </div>}
    <div className="preferences-group">
      {!status?.paired && <div className="setting-record">
        <div>
          <h3>{t('Stați account')}</h3>
          <p className="muted">{t('Share songs with the Stați app on worship tablets and phones.')}</p>
        </div>
        <button type="button" className="button" onClick={() => void run(() => call<void>('statiDownloads'))}>{t('Get Stați')}</button>
      </div>}
      {status && !status.paired && !invitation && <div className="setting-record">
        <label className="field grow">{t('Computer name')}<input maxLength={60} value={name} onChange={event => setName(event.target.value)} /></label>
        <IconButton label={t('Connect Stați')} data-settings-symbol="link" disabled={disabled || !name.trim()}
          onClick={() => void run(() => call<StatiStatus>('statiPair', name))}><Link2 size={17} /></IconButton>
      </div>}
      {invitation && <div className="stati-pairing">
        {invitation.qr && <img src={invitation.qr} alt={t('Stați pairing QR code')} width={174} height={174} />}
        <div>
          <p>{t('Scan in Stați using Add computer, or open the pairing page to sign in with your passkey.')}</p>
          <div className="button-line">
            <IconButton label={t('Open pairing page')} data-settings-symbol="arrow.up.right.square" disabled={disabled}
              onClick={() => void run(() => call<void>('statiOpenPairing'))}><ExternalLink size={17} /></IconButton>
            <IconButton label={t('Cancel Stați pairing')} disabled={disabled} onClick={() => void run(() => call<StatiStatus>('statiDisconnect'))}><X size={17} /></IconButton>
          </div>
        </div>
      </div>}
      {status?.paired && <>
        <div className="setting-record"><span>{t('Paired computer')}</span><strong>{status.name}</strong></div>
        <div className="setting-record">
          <span>{t('Manage or delete your Stați account')}</span>
          <IconButton label={t('Open account settings')} data-settings-symbol="arrow.up.right.square" disabled={disabled}
            onClick={() => void run(() => call<void>('statiManageAccount'))}><ExternalLink size={17} /></IconButton>
        </div>
        <label className="field">{t('Import from Stați')}<select value={status.source ?? ''} disabled={disabled || !status.sourcesAvailable}
          onChange={event => configure({ source: event.target.value || null })}>
          <option value="">{t('Choose a library')}</option>
          {status.sources.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></label>
        {!status.sourcesAvailable && <p className="stati-status muted"><CircleHelp size={16} />{t('Stați library import requires the updated Stați service.')}</p>}
        {status.sourcesAvailable && !status.sources.length && <p className="stati-status muted">{t('No existing Stați libraries are available for this account.')}</p>}
        <label className="settings-toggle setting-record"><span>{t('Publish songs to Stați')}</span><input type="checkbox" role="switch" checked={status.publish} disabled={disabled}
          onChange={event => configure({ publish: event.target.checked })} /></label>
        <p className="setting-record muted" role="status">{status.busy ? t('Syncing songs…') : status.lastSync
          ? t('Last synced') + ' ' + new Date(status.lastSync).toLocaleString() : t('Songs stay available offline.')}</p>
      </>}
    </div>
    {(error || status?.error) && <p className="form-error" role="alert">{error || status?.error}</p>}
  </section>;
}
