import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react';
import { IconButton } from './components';
import { BookOpen, Plus, Search, X } from './icons';
import { scriptureBookName, scriptureSlide } from './bible-layout';
import { formatScriptureReference, scriptureBook, scriptureReference, type ScriptureReference, type ScriptureVerseReference } from './bible-reference';
import { useText } from './locale';
import { call, newId, type Item, type Profile, type ScripturePicker, type Translation, type Verse } from './types';
import './scripture-library.css';

function passageVerses(verses: Verse[], reference?: ScriptureReference | null) {
  if (reference?.endVerse === undefined) return verses;
  const { verse, endVerse } = reference;
  if (!verses.some(row => row.verse === verse) || !verses.some(row => row.verse === endVerse)) return [];
  return verses.filter(row => row.verse >= verse && row.verse <= endVerse);
}

function chapterItem(verses: Verse[], primary: Translation, secondary: Translation | undefined, missing: string, reference?: ScriptureReference | null): Item | null {
  if (!verses.length) return null;
  const first = verses[0];
  const title = formatScriptureReference(reference?.endVerse !== undefined ? reference : { book: first.book, chapter: first.chapter },
    scriptureBookName(first.bookName, secondary ? first.secondaryBookName : undefined));
  const id = ['scripture', primary.id, secondary?.id ?? '-', first.book, first.chapter].join(':');
  return {
    id, title, kind: 'scripture', language: primary.language, author: primary.title, tags: '', order: [],
    slides: verses.map(verse => ({ id: id + ':' + verse.verse, ...scriptureSlide(verse, primary, secondary, missing) }))
  };
}

type Props = {
  translations: Translation[];
  profile: Profile;
  picker: ScripturePicker;
  input: RefObject<HTMLInputElement | null>;
  recent: ScriptureVerseReference[];
  onRecent: (reference: ScriptureVerseReference) => void;
  onBrowse: (item: Item | null, index: number, explicit: boolean) => void;
  onTake: (item: Item, index: number) => void;
  onSchedule: (item: Item) => void;
  scheduleBusy: boolean;
  error: (message: string) => void;
};

export function BibleLibrary({ translations, profile, picker, input, recent, onRecent, onBrowse, onTake, onSchedule, scheduleBusy, error }: Props) {
  const t = useText();
  const [navigator, setNavigator] = useState({ book: 0, chapter: 0 });
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [chapters, setChapters] = useState<{ key: string; numbers: number[] }>({ key: '', numbers: [] });
  const [chapterResult, setChapterResult] = useState<{ key: string; verses: Verse[] }>({ key: '', verses: [] });
  const pending = useRef(0);
  const chapterRequests = useRef(new Map<string, Promise<Verse[]>>());
  const primary = translations.find(value => value.id === profile.translation) ?? translations[0];
  const secondary = translations.find(value => value.id === profile.secondary && value.id !== primary?.id);
  const primaryId = primary?.id;
  const secondaryId = secondary?.id;
  const books = useMemo(() => Object.entries(primary?.books ?? {}), [primary]);
  const textQuery = query.trim();
  const parsed = useMemo(
    () => primary && scriptureReference(textQuery, primary.books, secondary?.books),
    [textQuery, primary, secondary]
  );
  const bookMatch = useMemo(
    () => primary && !parsed ? scriptureBook(textQuery, primary.books, secondary?.books) : undefined,
    [textQuery, parsed, primary, secondary]
  );
  const currentBook = parsed?.book ?? bookMatch ?? (books.some(([id]) => Number(id) === navigator.book) ? navigator.book : Number(books[0]?.[0] ?? 0));
  const bookKey = primaryId + ':' + currentBook;
  const chapterChoices = chapters.key === bookKey ? chapters.numbers : [];
  const currentChapter = parsed?.chapter ?? ((navigator.book === currentBook && navigator.chapter) || chapterChoices[0]);
  const referenceKey = currentChapter ? [primaryId, secondaryId, currentBook, currentChapter].join(':') : '';
  const loaded = referenceKey !== '' && chapterResult.key === referenceKey;
  const invalidReference = Boolean(textQuery && !parsed && bookMatch === undefined);
  const results = useMemo(() => loaded ? passageVerses(chapterResult.verses, parsed) : [], [loaded, chapterResult, parsed]);
  const suggestedIndex = parsed?.verse === undefined ? -1 : results.findIndex(verse => verse.verse === parsed.verse);
  const size = picker === 'columns' ? 6 : undefined;
  const missing = t('Verse missing in this translation.');
  const currentItem = useMemo(
    () => primary ? chapterItem(results, primary, secondary, missing, parsed) : null,
    [primary, secondary, results, missing, parsed]
  );
  const explicit = Boolean(navigator.book || textQuery);
  const publishChapter = useEffectEvent(() => onBrowse(currentItem, suggestedIndex, explicit));
  const record = useEffectEvent((reference: ScriptureVerseReference) => onRecent(reference));

  function cancelPending() {
    pending.current++;
  }

  const readChapter = useCallback((book: number, chapter: number) => {
    if (!primaryId) return Promise.resolve([]);
    const key = [primaryId, secondaryId, book, chapter].join(':');
    const inFlight = chapterRequests.current.get(key);
    if (inFlight) return inFlight;
    const request = call<Verse[]>('verses', { translation: primaryId, secondary: secondaryId, book, chapter })
      .then(verses => verses.filter(verse => verse.text.trim()))
      .finally(() => chapterRequests.current.delete(key));
    chapterRequests.current.set(key, request);
    return request;
  }, [primaryId, secondaryId]);

  useEffect(() => () => { pending.current++; }, [primaryId, secondaryId]);
  useEffect(() => {
    if (!primaryId || !currentBook) return;
    let fresh = true;
    void call<number[]>('chapters', { translation: primaryId, book: currentBook })
      .then(numbers => { if (fresh) setChapters({ key: bookKey, numbers }); })
      .catch(cause => { if (fresh) error(cause.message); });
    return () => { fresh = false; };
  }, [primaryId, currentBook, bookKey, error]);

  useEffect(() => {
    if (!currentChapter || !referenceKey) return;
    let fresh = true;
    void readChapter(currentBook, currentChapter)
      .then(verses => { if (fresh) setChapterResult({ key: referenceKey, verses }); })
      .catch(cause => { if (fresh) error(cause.message); });
    return () => { fresh = false; };
  }, [currentBook, currentChapter, referenceKey, readChapter, error]);

  useEffect(() => {
    if (!invalidReference) publishChapter();
  }, [invalidReference, currentItem, suggestedIndex, explicit]);

  useEffect(() => {
    if (parsed?.verse === undefined || suggestedIndex < 0) return;
    const timer = setTimeout(() => record(parsed), 500);
    return () => clearTimeout(timer);
  }, [parsed, suggestedIndex]);

  function browse(book: number, chapter: number) {
    cancelPending();
    setNotice('');
    setQuery('');
    setNavigator({ book, chapter });
  }

  async function take(reference: ScriptureVerseReference) {
    if (!primary) return;
    const version = ++pending.current;
    setNotice('');
    try {
      const key = [primary.id, secondaryId, reference.book, reference.chapter].join(':');
      const verses = chapterResult.key === key ? chapterResult.verses : await readChapter(reference.book, reference.chapter);
      if (pending.current !== version) return;
      const selected = passageVerses(verses, reference);
      const index = selected.findIndex(verse => verse.verse === reference.verse);
      const item = chapterItem(selected, primary, secondary, missing, reference);
      if (index < 0 || !item) { setNotice(t('Verse not found in this chapter.')); return; }
      setNavigator({ book: reference.book, chapter: reference.chapter });
      if (reference.endVerse === undefined) setQuery('');
      setChapterResult({ key, verses });
      onRecent(reference);
      onTake(item, index);
    } catch (cause) {
      if (pending.current === version) error((cause as Error).message);
    }
  }

  if (!primary) return <div className="library-empty">
    <BookOpen size={26} /><strong>{t('No Bible translations yet.')}</strong>
    <p className="scripture-help">{t('Add a Bible translation in Settings.')}</p>
  </div>;

  return <div className="bible-library">
    <form onSubmit={event => {
      event.preventDefault();
      if (!parsed) {
        if (bookMatch !== undefined) browse(bookMatch, currentChapter ?? 0);
        return;
      }
      if (parsed.verse === undefined) {
        if (loaded && !chapterResult.verses.length) { setNotice(t('No matching verses.')); return; }
        browse(parsed.book, parsed.chapter);
      } else void take(parsed);
    }}>
      <label className="search-box"><Search size={16} /><input ref={input} aria-label={t('Search Bible references')}
        placeholder={t('Genesis 1:1')} value={query} maxLength={300}
        onKeyDown={event => { if (event.key === 'Escape') cancelPending(); }}
        onChange={event => { cancelPending(); setNotice(''); setQuery(event.target.value); }} />
        {query && <IconButton label={t('Clear search')} onClick={() => { cancelPending(); setNotice(''); setQuery(''); input.current?.focus(); }}><X size={14} /></IconButton>}
      </label>
    </form>
    <div className={'bible-fields' + (size ? ' scripture-columns' : '')}>
      <label><span>{t('Book')}</span>
        <select size={size} value={currentBook} onChange={event => browse(Number(event.target.value), 0)}>
          {books.map(([id, name]) => <option key={id} value={id}>{scriptureBookName(name, secondary?.books[Number(id)])}</option>)}
        </select>
      </label>
      <label><span>{t('Chapter')}</span>
        <select size={size} value={chapterChoices.includes(currentChapter) ? currentChapter : ''} disabled={!chapterChoices.length}
          onChange={event => browse(currentBook, Number(event.target.value))}>
          <option value="" disabled hidden={Boolean(size)}>—</option>
          {chapterChoices.map(number => <option key={number} value={number}>{number}</option>)}
        </select>
      </label>
      <label><span>{t('Verse #')}</span>
        <select aria-label={t('Verse number')} size={size} value={results[suggestedIndex]?.verse ?? ''} disabled={!loaded || !chapterResult.verses.length}
          onChange={event => {
            cancelPending();
            setNotice('');
            setQuery(formatScriptureReference({ book: currentBook, chapter: currentChapter, verse: Number(event.target.value) }, primary.books[currentBook]));
          }}>
          <option value="" disabled hidden={Boolean(size)}>—</option>
          {loaded && chapterResult.verses.map(row => <option key={row.verse} value={row.verse}>{row.verse}</option>)}
        </select>
      </label>
    </div>
    {parsed?.endVerse !== undefined && currentItem && <button type="button" className="button scripture-add-passage" disabled={scheduleBusy}
      onClick={() => onSchedule({ ...currentItem, id: newId() })}><Plus size={16} />{t('Add passage to schedule')}</button>}
    {recent.some(reference => primary.books[reference.book]) && <div className="scripture-recent" role="group" aria-label={t('Recent Bible references')}>
      {recent.map(reference => {
        const bookName = primary.books[reference.book];
        if (!bookName) return null;
        const label = formatScriptureReference(reference, bookName);
        return <button type="button" className="button" key={label} onClick={() => {
          cancelPending();
          setNotice('');
          setQuery(label);
          if (textQuery === label) onBrowse(currentItem, suggestedIndex, true);
        }}>{label}</button>;
      })}
    </div>}
    {(notice || invalidReference) && <p className="scripture-help" role="status">
      {notice || t('Enter a Bible reference, such as Genesis 1:1.')}
    </p>}
    {!notice && !invalidReference && !results.length && <p className="scripture-help" role="status">{t(loaded ? 'No matching verses.' : 'Searching…')}</p>}
  </div>;
}
