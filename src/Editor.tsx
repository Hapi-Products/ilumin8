import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from './icons';
import { Dialog, FontField, IconButton, LanguageField } from './components';
import { kindLabel, useText } from './locale';
import { call, newId, type Item, type Media, type Slide } from './types';
import { WallpaperGallery } from './WallpaperGallery';
import { Stage } from './Stage';
import { applySongText, formatSongText } from './song-text';

export function newItem(kind: Item['kind'], language: string): Item {
  return { id: newId(), title: '', author: '', tags: '', kind, language, order: [],
    slides: [{ id: newId(), label: kind === 'song' ? 'Verse 1' : 'Slide 1', text: '' }] };
}

function shift<T>(values: T[], index: number, direction: number) {
  const next = values.slice();
  [next[index], next[index + direction]] = [next[index + direction], next[index]];
  return next;
}

export function ItemEditor({ initial, close, save, canDelete, remove, inSchedule, startWholeSong = false, importedDraft = false, canAddToSchedule = false, quickSong = false }: {
  initial: Item; close: () => void; save: (item: Item, copyToLibrary: boolean, addToSchedule: boolean) => Promise<void>; canDelete: boolean;
  remove: (id: string) => Promise<void>; inSchedule: boolean; startWholeSong?: boolean; importedDraft?: boolean; canAddToSchedule?: boolean; quickSong?: boolean;
}) {
  const [item, setItem] = useState(initial);
  const [songText, setSongText] = useState<string | null>(() => quickSong ? '' : startWholeSong ? formatSongText(initial.slides) : null);
  const [key, setKey] = useState(initial.slides[0].id);
  const [copyToLibrary, setCopyToLibrary] = useState(false);
  const [addToSchedule, setAddToSchedule] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [orderSection, setOrderSection] = useState(initial.slides[0].id);
  const t = useText();
  const reviewSlides = useMemo(() => importedDraft ? songText === null ? item.slides : applySongText(item, songText).slides : [],
    [item, songText, importedDraft]);
  const reviewSlide = reviewSlides[Math.min(previewIndex, reviewSlides.length - 1)];
  const current = item.slides.find(slide => slide.id === key) ?? item.slides[0];
  const simple = quickSong && songText !== null;
  const set = (patch: Partial<Item>) => setItem(value => ({ ...value, ...patch }));
  function update(patch: Partial<Slide>) { setItem(value => ({ ...value, slides: value.slides.map(slide => slide.id === current.id ? { ...slide, ...patch } : slide) })); }
  function add(label: string) {
    if (item.slides.length >= 150) return;
    const id = newId();
    const count = item.slides.filter(slide => slide.label.startsWith(label)).length;
    set({ slides: [...item.slides, { id, label: label + ' ' + (count + 1), text: '' }] });
    setKey(id);
  }
  function removeSection() {
    if (item.slides.length < 2) return;
    const slides = item.slides.filter(slide => slide.id !== current.id);
    set({ slides, order: item.order.filter(id => id !== current.id) });
    setKey(slides[0].id);
  }
  async function pickMedia() {
    setProblem('');
    try {
      const media = await call<Media | null>('pickMedia');
      if (media) update({ mediaId: media.id, mediaType: media.type });
    } catch (error) { setProblem((error as Error).message); }
  }
  function editedSong() {
    if (songText === null) return item;
    const draft = { ...item, ...applySongText(item, songText) };
    if (!draft.slides.length || draft.slides.length > 150 || draft.order.length > 250 ||
        draft.slides.some(slide => slide.label.length > 200 || slide.text.length > 18000)) {
      setProblem(t('Use 1–150 sections, with short labels and up to 18,000 characters per section.'));
      return null;
    }
    return draft;
  }
  function toggleSongText() {
    setProblem('');
    if (songText === null) { setSongText(formatSongText(item.slides)); return; }
    if (quickSong && !songText.trim()) { setSongText(null); return; }
    const draft = editedSong();
    if (draft) { setItem(draft); setSongText(null); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setProblem('');
    const draft = editedSong();
    if (!draft) return;
    const blank = draft.slides.find(slide => !slide.text.trim() && !slide.mediaId && !slide.backgroundId);
    if (blank) { setKey(blank.id); setProblem(t('Add text or media to each section.')); return; }
    setBusy(true);
    try { await save(draft, copyToLibrary, importedDraft && canAddToSchedule && addToSchedule); }
    catch (error) { setProblem((error as Error).message); }
    finally { setBusy(false); }
  }
  return <Dialog title={t(initial.title ? 'Edit item' : initial.kind === 'song' ? 'New song' : 'New item')} close={close} className="editor-dialog">
    <form className="dialog-form" onSubmit={submit}>
      <div className="dialog-body editor-body">
        <div className="fields-row editor-meta">
          <label className="field grow">{t('Title')}<input autoFocus value={item.title} onChange={event => set({ title: event.target.value })} required maxLength={200} /></label>
          {!simple && <><label className="field">{t('Type')}<select aria-label={t('Type')} value={item.kind} disabled={songText !== null || !!item.source} onChange={event => set({ kind: event.target.value as Item['kind'] })}>
            {Object.entries(kindLabel).map(([value, name]) => <option key={value} value={value}>{t(name)}</option>)}
          </select></label>
          <LanguageField value={item.language} change={language => set({ language })} /></>}
        </div>
        {!simple && <div className="fields-row">
          <label className="field grow">{t('Author')}<input value={item.author} onChange={event => set({ author: event.target.value })} maxLength={200} /></label>
          <label className="field grow">{t('Tags')}<input value={item.tags} onChange={event => set({ tags: event.target.value })} maxLength={350} placeholder={t('Hymn, Easter, Youth…')} /></label>
        </div>}
        {item.source && <div className="song-source">
          <strong>{t('Source') + ' · Resurse Creștine'}{item.source.author && ' · ' + item.source.author}</strong>
          <span className="muted">{item.source.url}</span>
          <span className="muted">CC BY-NC-SA 3.0{item.source.copyright && ' · ' + item.source.copyright}</span>
        </div>}
        {item.kind === 'song' && <div className="button-line">
          <button type="button" className="button" onClick={toggleSongText}>{t(songText === null ? 'Edit whole song' : 'Edit individual slides')}</button>
        </div>}
        {songText !== null ? <label className="field whole-song-field">
          {t('Whole song lyrics')}
          <textarea spellCheck={false} rows={12} value={songText}
            onChange={event => { setSongText(event.target.value); setProblem(''); }} />
          <small className="muted">{t(simple ? 'Leave a blank line between slides.' : 'Put section labels on their own line, such as [Verse 1], Chorus:, or Refren:.')}</small>
        </label> : <div className="editor-work">
          <div className="editor-sections">
            <h3>{t('Slides')}</h3>
            <div className="editor-section-list">
              {item.slides.map((slide, index) => <div key={slide.id} className={'editor-section' + (current.id === slide.id ? ' selected-row' : '')}>
                <button type="button" className="plain" onClick={() => setKey(slide.id)}>{slide.label}</button>
                {current.id === slide.id && <>
                  <IconButton label={t('Move up')} disabled={index === 0} onClick={() => set({ slides: shift(item.slides, index, -1) })}><ArrowUp size={14} /></IconButton>
                  <IconButton label={t('Move down')} disabled={index === item.slides.length - 1} onClick={() => set({ slides: shift(item.slides, index, 1) })}><ArrowDown size={14} /></IconButton>
                </>}
              </div>)}
            </div>
            <div className="editor-add">
              {(item.kind === 'song' ? ['Verse', 'Chorus', 'Bridge'] : ['Slide']).map(label => <button type="button" className="button" key={label} onClick={() => add(t(label))}><Plus size={14} />{t(label)}</button>)}
              <IconButton label={t('Remove section')} disabled={item.slides.length < 2} onClick={removeSection}><Trash2 size={15} /></IconButton>
            </div>
          </div>
          <div className="editor-content">
            <label className="field">{t('Section')}<input value={current.label} maxLength={200} required onChange={event => update({ label: event.target.value })} /></label>
            <label className="field">{t('Lyrics or slide text')}<textarea rows={5} value={current.text} maxLength={18000} onChange={event => update({ text: event.target.value })} /></label>
            <details onToggle={event => setShowAppearance(event.currentTarget.open)}>
              <summary>{t('Slide appearance')}</summary>
              <div className="fields-row">
                <FontField inherit value={current.font ?? ''} change={value => update({ font: value || undefined })} />
                <label className="field grow">{t('Transition')}<select aria-label={t('Transition')} value={current.transition ?? ''} onChange={event => update({ transition: (event.target.value || undefined) as Slide['transition'] })}>
                  <option value="">{t('Use profile')}</option><option value="cut">{t('Cut')}</option><option value="fade">{t('Fade')}</option>
                </select></label>
              </div>
              {showAppearance && <WallpaperGallery inherit selected={current.backgroundId}
                select={asset => update({ backgroundId: asset === null ? null : asset?.id, backgroundType: asset?.type })} />}
              <label className="field">{t('Caption')}<input value={current.caption ?? ''} onChange={event => update({ caption: event.target.value })} maxLength={1000} /></label>
            </details>
            <div className="button-line">
              <button type="button" className="button" onClick={() => void pickMedia()}><ImagePlus size={16} />{t(current.mediaId ? 'Replace media' : 'Attach media')}</button>
              {current.mediaId && <button type="button" className="button" onClick={() => update({ mediaId: undefined, mediaType: undefined })}>{t('Remove media')}</button>}
            </div>
          </div>
        </div>}
        {item.kind === 'song' && songText === null && <details>
          <summary>{t('Presentation order')}{item.order.length ? ' · ' + item.order.length : ''}</summary>
          <p className="muted">{t(item.kind === 'song' ? 'Ilumin8 repeats a single labelled chorus after each verse unless you set an order.' : 'Repeat sections in any order. With no custom order, slides follow the section list.')}</p>
          <ol className="order-list">
            {item.order.map((id, index) => <li key={index}>{item.slides.find(slide => slide.id === id)?.label}
              <IconButton label={t('Move up')} disabled={index === 0} onClick={() => set({ order: shift(item.order, index, -1) })}><ArrowUp size={14} /></IconButton>
              <IconButton label={t('Move down')} disabled={index === item.order.length - 1} onClick={() => set({ order: shift(item.order, index, 1) })}><ArrowDown size={14} /></IconButton>
              <IconButton label={t('Remove section')} onClick={() => set({ order: item.order.filter((_, at) => at !== index) })}><Trash2 size={14} /></IconButton>
            </li>)}
          </ol>
          <div className="button-line">
            <select aria-label={t('Section')} value={item.slides.some(slide => slide.id === orderSection) ? orderSection : current.id} onChange={event => setOrderSection(event.target.value)}>
              {item.slides.map(slide => <option key={slide.id} value={slide.id}>{slide.label}</option>)}
            </select>
            <button type="button" className="button" disabled={item.order.length >= 250} onClick={() => set({ order: [...item.order, item.slides.some(slide => slide.id === orderSection) ? orderSection : current.id] })}>{t('Add to order')}</button>
            {item.order.length > 0 && <button type="button" className="button" onClick={() => set({ order: [] })}>{t('Reset order')}</button>}
          </div>
        </details>}
        {reviewSlide && <figure className="settings-slide-preview" aria-label={t('Slide preview')}>
          <figcaption>{t('Slide preview')} · {reviewSlide.label}</figcaption>
          <div className="settings-slide-canvas"><Stage slide={reviewSlide} /></div>
          {reviewSlides.length > 1 && <label className="field">{t('Preview slide')}
            <select value={reviewSlide.id} onChange={event => setPreviewIndex(reviewSlides.findIndex(slide => slide.id === event.target.value))}>
              {reviewSlides.map((slide, index) => <option value={slide.id} key={slide.id}>{index + 1}. {slide.label}</option>)}
            </select>
          </label>}
        </figure>}
        {problem && <p className="form-error" role="alert">{problem}</p>}
      </div>
      <footer className="dialog-footer">
        {canDelete && <button type="button" className="button danger" disabled={busy} onClick={() => {
          if (!confirmDelete) { setConfirmDelete(true); return; }
          setBusy(true);
          void remove(item.id).catch(error => setProblem(error.message)).finally(() => setBusy(false));
        }}>{t(confirmDelete ? 'Confirm delete' : 'Delete from library')}</button>}
        <div className="spacer" />
        {importedDraft && canAddToSchedule && <label className="check"><input type="checkbox" checked={addToSchedule}
          onChange={event => setAddToSchedule(event.target.checked)} />{t('Also add to the current schedule')}</label>}
        {inSchedule && <label className="check"><input type="checkbox" checked={copyToLibrary} onChange={event => setCopyToLibrary(event.target.checked)} />{t('Also save a new library copy')}</label>}
        <button type="button" className="button" onClick={close}>{t('Cancel')}</button>
        <button className="button primary" type="submit" disabled={busy}>{t('Save')}</button>
      </footer>
    </form>
  </Dialog>;
}
