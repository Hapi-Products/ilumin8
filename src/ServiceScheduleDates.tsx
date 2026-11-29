import { useEffect, useState } from 'react';
import { useText } from './locale';
import { SettingsAction } from './SettingsAction';
import { call, type Schedule, type Settings } from './types';

function localDateInput(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ServiceScheduleDates({ profileId, settings, busy, patch }: {
  profileId: string; settings: Settings; busy: boolean;
  patch: (value: Partial<Settings>) => Promise<void>;
}) {
  const t = useText();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => void call<Schedule[]>('schedules', profileId)
      .then(values => { if (active) setSchedules(values); })
      .catch(problem => { if (active) setError(problem.message); });
    load();
    const stop = window.ilumin8?.on(event => { if (event.type === 'schedules') load(); });
    return () => { active = false; stop?.(); };
  }, [profileId]);
  const schedule = schedules.find(value => value.id === selected) ?? schedules.find(value => value.id === settings.scheduleId) ?? schedules[0];
  const original = localDateInput(schedule?.startsAt);
  const start = draft ?? original;
  const disabled = busy || saving;
  async function save(value?: string) {
    if (!schedule || disabled) return;
    setError('');
    setSaving(true);
    try {
      const updated = await call<Schedule>('setScheduleStart', { id: schedule.id, startsAt: value ? new Date(value).toISOString() : null });
      setSchedules(values => values.map(entry => entry.id === updated.id ? updated : entry));
      setDraft(undefined);
    } catch (failure) { setError((failure as Error).message); }
    finally { setSaving(false); }
  }
  return <div className="preferences-group" data-setting="schedule-date" tabIndex={-1}>
    {schedule && <>
      <label className="field">{t('Schedule')}
        <select value={schedule.id} disabled={disabled} onChange={event => { setSelected(event.target.value); setDraft(undefined); }}>
          {schedules.map(value => <option value={value.id} key={value.id}>{value.name}</option>)}
        </select>
      </label>
      <div className="setting-record">
        <label className="field grow">{t('Service date and time')}
          <input type="datetime-local" value={start} disabled={disabled} onChange={event => setDraft(event.target.value)} />
        </label>
        <div className="button-line">
          {start !== original && <SettingsAction name="Check" label={t('Save service date')} className="primary" disabled={disabled} onClick={() => void save(start)} />}
          {original && <SettingsAction name="X" label={t('Clear service date')} disabled={disabled} onClick={() => void save()} />}
        </div>
      </div>
    </>}
    <label className="field">{t('Schedule date format')}
      <select value={settings.scheduleDateFormat} disabled={disabled} onChange={event => {
        const value = event.target.value as Settings['scheduleDateFormat'];
        void patch({ scheduleDateFormat: value }).catch(problem => setError(problem.message));
      }}>
        <option value="compact">{t('Compact')}</option>
        <option value="long">{t('Full date')}</option>
        <option value="numeric">{t('Numeric date')}</option>
      </select>
    </label>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
