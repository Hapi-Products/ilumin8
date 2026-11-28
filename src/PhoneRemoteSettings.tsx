import { useEffect, useState } from 'react';
import { IconButton } from './components';
import { Check, ClipboardCopy, Play, QrCode, Settings as SettingsIcon, Square, X } from './icons';
import { useText } from './locale';
import { call, type PhoneRemoteInvitation, type PhoneRemoteStatus } from './types';
import './phone-remote-settings.css';

export function PhoneRemoteSettings({ openNetworkSettings }: { openNetworkSettings: () => void }) {
  const t = useText();
  const [status, setStatus] = useState<PhoneRemoteStatus>();
  const [invitation, setInvitation] = useState<PhoneRemoteInvitation>();
  const [scheduleAccess, setScheduleAccess] = useState(false);
  const [slideAccess, setSlideAccess] = useState(true);
  const [timerAccess, setTimerAccess] = useState(false);
  const [guestAccess, setGuestAccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (busy) return;
    let mounted = true;
    async function refresh() {
      try {
        const value = await call<PhoneRemoteStatus>('phoneStatus');
        if (mounted) setStatus(value);
      } catch (error) { if (mounted) setError((error as Error).message); }
    }
    void refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [busy]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  const visible = invitation && status?.inviteExpiresAt === invitation.expiresAt;
  const approvalRequests = status?.approvalRequests ?? [];
  return <section className="settings-stack phone-remote-settings" aria-label={t('Phone clicker')} data-setting="phone-clicker" tabIndex={-1}>
    <div className="setting-record">
      <div>
        <strong>{t('Phone clicker')}</strong>
        <p className="muted">{t('Scan a pairing code with your phone’s camera while connected to the same network.')} {t('Approve the phone here after scanning.')}</p>
      </div>
      <div className="button-line">
        {status?.enabled
          ? <IconButton label={t('Create pairing QR code')} disabled={busy} onClick={() => void run(async () => {
            const next = await call<PhoneRemoteInvitation>('phoneInvite', { scheduleAccess, slideAccess, timerAccess, guestAccess });
            setInvitation(next);
            setScheduleAccess(false);
            setSlideAccess(true);
            setTimerAccess(false);
            setGuestAccess(false);
            setStatus(await call<PhoneRemoteStatus>('phoneStatus'));
          })}><QrCode size={22} /></IconButton>
          : status?.configured && <IconButton label={t('Start local connection')} disabled={busy} onClick={() => void run(async () => {
            setStatus(await call<PhoneRemoteStatus>('startPhoneNetwork'));
          })}><Play size={20} /></IconButton>}
        <IconButton label={t('Network settings')} onClick={openNetworkSettings}><SettingsIcon size={22} /></IconButton>
      </div>
    </div>
    {status && !status.enabled && <p className="muted">{t(status.configured
      ? 'Start the saved network connection to pair a phone.'
      : 'Set up network access with a certificate your phone trusts to pair a clicker.')}</p>}
    {status?.enabled && <div>
      {status.requiresProfile && <label className="check"><input type="checkbox" checked={guestAccess} disabled={busy}
        onChange={event => setGuestAccess(event.target.checked)} />{t('Pair without a Stați account')}</label>}
      <label className="check"><input type="checkbox" checked={slideAccess} disabled={busy}
        onChange={event => setSlideAccess(event.target.checked)} />{t('Allow the next device to change slides')}</label>
      <label className="check"><input type="checkbox" checked={timerAccess} disabled={busy}
        onChange={event => setTimerAccess(event.target.checked)} />{t('Allow the next device to set the stage timer')}</label>
      <label className="check"><input type="checkbox" checked={scheduleAccess} disabled={busy}
        onChange={event => setScheduleAccess(event.target.checked)} />{t('Allow the next phone to add songs to the active schedule')}</label>
      <div className="setting-record">
        <span role="status">{status.paired === 0 ? t('No phones connected') :
          status.paired === 1 ? t('1 phone connected') : status.paired + ' ' + t('phones connected')}</span>
        {(status.paired > 0 || approvalRequests.length > 0 || status.inviteExpiresAt !== null) &&
          <IconButton label={t('Disconnect phones and cancel pairing')} disabled={busy} onClick={() => void run(async () => {
            setStatus(await call<PhoneRemoteStatus>('phoneDisconnect'));
            setInvitation(undefined);
          })}><Square size={19} /></IconButton>}
      </div>
      <div className="phone-approval-queue" aria-live="polite">
        {approvalRequests.map(request => <div className="setting-record phone-approval" key={request.id} role="group" aria-label={t('Pending phone approval')}>
          <div>
            <strong>{request.label || t('Phone waiting for approval')}</strong>
            {request.scheduleAccess && <p>{t('This phone can add songs to the active schedule.')}</p>}
            <p className="muted">
              {t('Requested at')}{' '}
              {new Date(request.requestedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
            </p>
          </div>
          <div className="button-line phone-approval-actions">
            <IconButton label={t('Approve phone')} disabled={busy} onClick={() => void run(async () => {
              setStatus(await call<PhoneRemoteStatus>('phoneApprove', request.id));
            })}><Check size={24} /></IconButton>
            <IconButton label={t('Decline phone')} className="danger" disabled={busy} onClick={() => void run(async () => {
              setStatus(await call<PhoneRemoteStatus>('phoneDecline', request.id));
            })}><X size={23} /></IconButton>
          </div>
        </div>)}
      </div>
    </div>}
    {visible && <div className="phone-qr">
      <img src={invitation.qr} alt={t('Phone pairing QR code')} width={220} height={220} />
      <div className="button-line">
        <p className="muted">{new URL(invitation.url).searchParams.has('stati') ? t('Scan this code in the Stați app while signed in.') + ' ' : ''}
          {t('One use. Expires at')} {new Date(invitation.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>
        <IconButton label={t('Copy pairing link')} disabled={busy} onClick={() => void run(async () => {
          await call('copy', invitation.url);
          setNotice(t('Pairing link copied.'));
        })}><ClipboardCopy size={19} /></IconButton>
      </div>
    </div>}
    {error && <p role="alert" className="form-error">{t(error)}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
