import { useEffect, useState } from 'react';
import { scriptureSlide } from './bible-layout';
import { FontField } from './components';
import { useText } from './locale';
import { onMac } from './platform';
import { SettingsAction } from './SettingsAction';
import { Stage } from './Stage';
import { call, type Profile, type Settings, type Translation, type Verse } from './types';

type SlideAppearance = Pick<Settings, 'backgroundId' | 'backgroundType' | 'scriptureTextEffects' | 'scriptureChurchName'>;
type BiblePair = Pick<Profile, 'translation' | 'secondary'>;
export type BibleStyle = Pick<Translation, 'font' | 'textColor' | 'bold' | 'italic'>;

function BibleSlidePreview({ primary, secondary, background }: {
  primary: Translation; secondary?: Translation; background: SlideAppearance;
}) {
  const t = useText();
  const key = primary.id + ':' + (secondary?.id ?? '');
  const [sample, setSample] = useState<{ key: string; verse: Verse | null }>();
  const primaryId = primary.id;
  const secondaryId = secondary?.id;
  useEffect(() => {
    let active = true;
    void call<Verse | null>('bibleSample', { translation: primaryId, secondary: secondaryId })
      .then(verse => { if (active) setSample({ key, verse }); })
      .catch(() => { if (active) setSample({ key, verse: null }); });
    return () => { active = false; };
  }, [key, primaryId, secondaryId]);
  if (sample?.key !== key) return null;
  if (!sample.verse) return <p className="muted" role="status">{t('A slide preview is unavailable.')}</p>;
  const slide = {
    id: key, ...scriptureSlide(sample.verse, primary, secondary, t('Verse missing in this translation.')),
    backgroundId: background.backgroundId, backgroundType: background.backgroundType ?? undefined
  };
  return <figure className="settings-slide-preview" aria-label={t('Slide preview')}>
    <figcaption>{t('Slide preview')}</figcaption>
    <div className="settings-slide-canvas"><Stage slide={slide} textEffects={background.scriptureTextEffects} scriptureChurchName={background.scriptureChurchName} /></div>
  </figure>;
}

export function BibleSelection({ profile, translations, background, showPreview, busy, save }: {
  profile: Profile; translations: Translation[]; background: SlideAppearance; showPreview: boolean; busy: boolean;
  save: (value: BiblePair) => Promise<boolean>;
}) {
  const t = useText();
  const [draft, setDraft] = useState<BiblePair | null>(null);
  const savedPrimary = translations.find(bible => bible.id === profile.translation) ?? translations[0];
  const primary = translations.find(bible => bible.id === draft?.translation) ?? savedPrimary;
  const savedSecondary = translations.find(bible => bible.id === profile.secondary && bible.id !== savedPrimary.id);
  const secondary = translations.find(bible => bible.id === (draft ? draft.secondary : profile.secondary) && bible.id !== primary.id);
  const changed = primary.id !== savedPrimary.id || secondary?.id !== savedSecondary?.id;
  return <div className="preferences-group">
    <label className="field" data-setting="primary-bible" tabIndex={-1}>{t('Primary Bible')}<select value={primary.id} disabled={busy} onChange={event => {
      const translation = event.target.value;
      setDraft({ translation, secondary: translation === secondary?.id ? undefined : secondary?.id });
    }}>
      {translations.map(bible => <option key={bible.id} value={bible.id}>{bible.title}</option>)}
    </select></label>
    <label className="field" data-setting="secondary-bible" tabIndex={-1}>{t('Second translation')}<select value={secondary?.id ?? ''} disabled={busy} onChange={event => {
      setDraft({ translation: primary.id, secondary: event.target.value || undefined });
    }}>
      <option value="">{t('None')}</option>
      {translations.filter(bible => bible.id !== primary.id).map(bible => <option key={bible.id} value={bible.id}>{bible.title}</option>)}
    </select></label>
    {changed && <div className="setting-record settings-save-bibles">
      <SettingsAction name="Check" label={t('Save Bible selection')} className="button primary" disabled={busy} onClick={async () => {
        if (await save({ translation: primary.id, secondary: secondary?.id })) setDraft(null);
      }} />
    </div>}
    {showPreview && <BibleSlidePreview primary={primary} secondary={secondary} background={background} />}
  </div>;
}

export function BibleTranslationStyle({ bible, background, busy, save }: {
  bible: Translation; background: SlideAppearance; busy: boolean; save: (value: BibleStyle) => Promise<boolean>;
}) {
  const t = useText();
  const [draft, setDraft] = useState<BibleStyle>({});
  const [pickerError, setPickerError] = useState('');
  const saved = { font: bible.font ?? 'System', textColor: bible.textColor ?? '#ffffff',
    bold: bible.bold ?? true, italic: bible.italic ?? false };
  const value = { ...saved, ...draft };
  const changed = (Object.keys(draft) as (keyof BibleStyle)[]).some(key => value[key] !== saved[key]);
  const change = (patch: BibleStyle) => setDraft(previous => ({ ...previous, ...patch }));
  return <div className="translation-details">
    <fieldset className="translation-style" data-setting="bible-style" tabIndex={-1} disabled={busy}>
      <FontField label={t('Scripture font')} value={value.font} change={font => change({ font })} />
      <div className="bible-style-controls">
        {onMac ? <div className="bible-verse-color">
          <span>{t('Slide text color')}</span>
          <button className="bible-color-button" type="button" aria-label={bible.title + ' · ' + t('Slide text color')}
            onClick={async () => {
              setPickerError('');
              try {
                const textColor = await call<string | null>('pickBibleColor', {
                  color: value.textColor, title: t('Slide text color'), confirm: t('Choose color'), cancel: t('Cancel')
                });
                if (textColor) change({ textColor });
              } catch (error) { setPickerError((error as Error).message); }
            }}><span style={{ backgroundColor: value.textColor }} /></button>
        </div> : <label className="bible-verse-color">{t('Slide text color')}
          <input type="color" aria-label={bible.title + ' · ' + t('Slide text color')} value={value.textColor}
            onChange={event => change({ textColor: event.target.value })} />
        </label>}
        <label className="check"><input type="checkbox" checked={value.bold}
          onChange={event => change({ bold: event.target.checked })} />{t('Bold')}</label>
        <label className="check"><input type="checkbox" checked={value.italic}
          onChange={event => change({ italic: event.target.checked })} />{t('Italic')}</label>
      </div>
    </fieldset>
    {pickerError && <p className="form-error" role="alert">{pickerError}</p>}
    {changed && <div className="settings-save-bibles">
      <SettingsAction name="Check" label={t('Save translation appearance')} className="button primary" disabled={busy} onClick={async () => {
        if (await save(draft)) setDraft({});
      }} />
    </div>}
    <BibleSlidePreview primary={{ ...bible, ...draft }} background={background} />
  </div>;
}
