import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog } from './components';
import { useText } from './locale';
import { call, type Item } from './types';

type SongResult = { id: string; title: string; slug: string; author: string };

export function ResurseSearch({ initialQuery, open, close }: {
  initialQuery: string; open: (item: Item) => void; close: () => void;
}) {
  const [query, setQuery] = useState(initialQuery.slice(0, 200));
  const [results, setResults] = useState<SongResult[]>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const t = useText();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function search(event: FormEvent) {
    event.preventDefault();
    if (busy || query.trim().length < 2) return;
    setProblem('');
    setBusy(true);
    setResults(undefined);
    try { setResults(await call<SongResult[]>('searchResurseSongs', query)); }
    catch { setProblem(t('Could not search Resurse Creștine. Check your connection and try again.')); }
    finally { setBusy(false); }
  }

  async function choose(result: SongResult) {
    if (busy) return;
    setProblem('');
    setBusy(true);
    try {
      const song = await call<Item>('getResurseSong', result);
      if (mounted.current) open(song);
    }
    catch { setProblem(t('Could not open this song. Try again or choose another result.')); }
    finally { setBusy(false); }
  }

  return <Dialog title={t('Search Resurse Creștine')} close={close}>
    <div className="dialog-body resurse-body">
      <form className="fields-row" onSubmit={search}>
        <label className="field grow">{t('Song title')}<input autoFocus type="search" maxLength={200}
          value={query} disabled={busy} onChange={event => { setQuery(event.target.value); setResults(undefined); setProblem(''); }} /></label>
        <button className="button primary" type="submit" disabled={busy || query.trim().length < 2}>{t('Search')}</button>
      </form>
      {busy && <p className="muted" role="status">{t('Loading from Resurse Creștine…')}</p>}
      {problem && <p className="form-error" role="alert">{problem}</p>}
      {results?.length === 0 && <p className="muted" role="status">{t('No matching items.')}</p>}
      {Boolean(results?.length) && <ul className="resurse-results" aria-label={t('Song results')}>
        {results?.map(result => <li key={result.id}><button className="button" type="button" disabled={busy} onClick={() => void choose(result)}>
          <strong dir="auto">{result.title}</strong>
          {result.author && <span className="muted" dir="auto">{result.author}</span>}
        </button></li>)}
      </ul>}
    </div>
    <footer className="dialog-footer"><button className="button" type="button" onClick={close}>{t('Close')}</button></footer>
  </Dialog>;
}
