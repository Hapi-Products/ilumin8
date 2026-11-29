import { useEffect, useState } from 'react';
import { useText } from './locale';
import { call, type Item } from './types';

type SongResult = { id: string; title: string; slug: string; author: string };

export function OnlineSongResults({ query, open }: { query: string; open: (item: Item) => void }) {
  const t = useText();
  const [matches, setMatches] = useState<{ query: string; items?: SongResult[]; failed?: boolean }>();
  const [opening, setOpening] = useState('');
  const [problem, setProblem] = useState('');
  const search = query.trim().slice(0, 200);
  useEffect(() => {
    if (search.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      void call<SongResult[]>('searchResurseSongs', search)
        .then(items => { if (active) setMatches({ query: search, items }); })
        .catch(() => { if (active) setMatches({ query: search, failed: true }); });
    }, 450);
    return () => { active = false; clearTimeout(timer); };
  }, [search]);

  async function choose(result: SongResult) {
    setProblem('');
    setOpening(result.id);
    try { open(await call<Item>('getResurseSong', result)); }
    catch { setProblem(t('Could not open this song. Try again or choose another result.')); }
    finally { setOpening(''); }
  }
  const current = matches?.query === search ? matches : undefined;
  if (!current || !current.failed && !current.items?.length) return null;
  return <section className="online-song-results" aria-label={t('Resurse Creștine results')}>
    <h3>Resurse Creștine</h3>
    {current.failed && <p className="muted" role="status">{t('Could not search Resurse Creștine. Check your connection and try again.')}</p>}
    {current.items?.map(result => <button type="button" className="row-main" key={result.id} disabled={Boolean(opening)} onClick={() => void choose(result)}>
      <span className="row-copy"><strong dir="auto">{result.title}</strong>{result.author && <span dir="auto">{result.author}</span>}</span>
    </button>)}
    {problem && <p className="form-error" role="alert">{problem}</p>}
  </section>;
}
