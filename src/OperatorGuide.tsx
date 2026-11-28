import { useState } from 'react';
import { Dialog } from './components';
import { useText } from './locale';
import type { SettingsPanel } from './Settings';
import './operator-guide.css';

const topics = [
  {
    title: 'Preview and Live',
    summary: 'Queue a song or media item in Preview, then click Go Live next to its title. For Scripture, type a chapter to browse it, or press Return on a full verse reference to show it.',
    detail: 'Clear removes the current presentation from Live. Black and Logo temporarily cover it. Click either one again to return to the live cue.'
  },
  {
    title: 'Displays',
    summary: 'Assign extended displays to Audience, Stream, or Stage. Choose a layout for each one. Stage can show a clock with seconds, the next cue, and a countdown.',
    detail: 'Use the live displays button in the toolbar to start output. Escape closes all output windows.',
    panel: 'displays'
  },
  {
    title: 'Keyboard and clicker',
    summary: 'Enable and customize shortcuts in Controls. By default Left and Right move full slides. Up and Down step through lyrics on lower-third outputs or move full slides. Bluetooth clickers using Page Up and Page Down can be enabled separately.',
    detail: 'Use a phone on the same network by scanning the pairing QR code in Controls.',
    panel: 'shortcuts'
  },
  {
    title: 'Backups',
    summary: 'Create a backup to save a copy of your songs, Bible translations, schedules, settings, and media. Store the backup somewhere you can reach from another computer.',
    detail: 'Restore opens the contents of a backup as your workspace and restarts Ilumin8.',
    panel: 'backup'
  },
  {
    title: 'Integrations and the API',
    summary: 'The API lets another app read Ilumin8 information or control playback. You choose which devices can connect and what each is allowed to do.',
    detail: 'Leave it off during normal use. For an integration, start access, create a pairing code, and choose its permissions.',
    panel: 'api'
  }
] as const satisfies readonly { title: string; summary: string; detail: string; panel?: SettingsPanel }[];

export function OperatorGuide({ close, openSettings }: { close: () => void; openSettings: (panel: SettingsPanel) => void }) {
  const t = useText();
  const [step, setStep] = useState(0);
  const topic = topics[step];
  return <Dialog title={t('Ilumin8 Help')} className="operator-guide" close={close}>
    <div className="guide-layout">
      <nav aria-label={t('Help topics')}>
        {topics.map((item, index) => <button type="button" key={item.title} aria-current={index === step ? 'page' : undefined} onClick={() => setStep(index)}>{t(item.title)}</button>)}
      </nav>
      <section className="guide-topic" aria-live="polite">
        <h3>{t(topic.title)}</h3>
        <p>{t(topic.summary)}</p>
        <p className="muted">{t(topic.detail)}</p>
        {'panel' in topic && <button type="button" className="button fit-width" onClick={() => openSettings(topic.panel)}>{t('Open settings')}</button>}
      </section>
    </div>
    <footer className="dialog-footer">
      <button type="button" className="button" disabled={step === 0} onClick={() => setStep(value => value - 1)}>{t('Previous')}</button>
      {step === topics.length - 1
        ? <button type="button" className="button primary" onClick={close}>{t('Done')}</button>
        : <button type="button" className="button primary" onClick={() => setStep(value => value + 1)}>{t('Next')}</button>}
    </footer>
  </Dialog>;
}
