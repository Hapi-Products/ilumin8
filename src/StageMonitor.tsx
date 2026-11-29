import { useEffect, useState } from 'react';
import { FittedText } from './Stage';
import { useText } from './locale';
import type { Audience, Slide, TextEffects, LyricRange, RepeatPosition } from './types';
import './stage-monitor.css';

function countdownText(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
}

function Cue({ label, slide, empty, textEffects, lyricRange, repeat, current, t }: { label: string; slide?: Slide; empty: string; textEffects?: TextEffects; lyricRange?: LyricRange; repeat?: RepeatPosition; current?: boolean; t: (text: string) => string }) {
  return <section className="stage-monitor-cue">
    <header><h2>{label}</h2>{slide?.text && <p dir="auto">{slide.label}</p>}</header>
    <div className="stage-monitor-words">
      {slide?.text ? <FittedText slide={slide} textEffects={textEffects} lyricRange={lyricRange} /> : <p>{slide?.label ?? empty}</p>}
    </div>
    {repeat && <p className="stage-monitor-repeat" aria-label={(current ? t('Repeat {position} of {count}').replace('{position}', String(repeat.position)) : t('Repeat {count} times')).replace('{count}', String(repeat.count))}>
      ×{repeat.count}{current && ` · ${repeat.position}/${repeat.count}`}
    </p>}
  </section>;
}

export function StageMonitor() {
  const [state, setState] = useState<Audience | null>(null);
  const [now, setNow] = useState(Date.now);
  const language = state?.stage?.uiLanguage ?? 'en';
  const t = useText(language);
  useEffect(() => {
    const api = window.audience;
    if (!api) return;
    let mounted = true;
    const unsubscribe = api.on(setState);
    void api.snapshot().then(value => {
      if (mounted) setState(current => current ?? value);
    });
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') api.close(); };
    window.addEventListener('keydown', close);
    return () => { mounted = false; unsubscribe(); window.clearInterval(timer); window.removeEventListener('keydown', close); };
  }, []);
  const endAt = state?.stage?.timerEndAt;
  const seconds = endAt == null ? null : Math.max(0, Math.ceil((endAt - now) / 1000));
  const clock = new Date(now).toLocaleTimeString(language === 'ro' ? 'ro-RO' : undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const announcement = state?.mode === 'black' ? t('Audience screen is black') : state?.mode === 'logo' ? t('Audience logo') : state?.mode === 'payment' ? t('Payment slide') : null;
  return <main className={'stage-monitor ' + (state?.stage?.nextCue === false ? ' stage-monitor-single' : '') + ' stage-monitor-' + (state?.layout ?? 'full')}>
    <header className="stage-monitor-header">
      <div><p>{t('Stage display')}</p><h1 dir="auto">{state?.stage?.title ?? t('Nothing is live')}</h1>
        {announcement && <p>{announcement}</p>}
      </div>
      <dl className="stage-monitor-time">
        {state?.stage?.clock !== false && <div><dt>{t('Local time')}</dt><dd><time dateTime={new Date(now).toISOString()}>{clock}</time></dd></div>}
        {seconds !== null && <div className={seconds === 0 ? 'stage-monitor-ended' : ''}><dt>{t('Countdown')}</dt><dd>{countdownText(seconds)}</dd></div>}
      </dl>
    </header>
    <Cue t={t} current textEffects={state?.textEffects} lyricRange={state?.lyricRange} repeat={state?.stage?.currentRepeat} label={t('Current')} slide={state?.slide} empty={t('Waiting for a live cue')} />
    {state?.stage?.nextCue !== false && <Cue t={t} textEffects={state?.textEffects} repeat={state?.stage?.nextRepeat} label={t('Up next')} slide={state?.stage?.next} empty={t('No upcoming cue')} />}
  </main>;
}
