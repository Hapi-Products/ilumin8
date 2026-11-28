import canonicalBooks from '../app/bible-book-names.json' with { type: 'json' };

type Books = Readonly<Record<number, string>>;
type ChapterReference = { book: number; chapter: number };
export type ScriptureVerseReference = ChapterReference & { verse: number; endVerse?: number };
export type ScriptureReference = ScriptureVerseReference | (ChapterReference & { verse?: undefined; endVerse?: undefined });

export function formatScriptureReference(reference: ScriptureReference, bookName: string) {
  const chapter = bookName + ' ' + reference.chapter;
  if (reference.verse === undefined) return chapter;
  return chapter + ':' + reference.verse + (reference.endVerse === undefined ? '' : '-' + reference.endVerse);
}

function normalizeBookName(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[.'’]/g, '').replace(/-/g, ' ').replace(/^(\d+)(?=\p{L})/u, '$1 ').trim().replace(/\s+/g, ' ');
}

function uniqueBook(ids: number[]) {
  const first = ids[0];
  return ids.every(id => id === first) ? first : undefined;
}

export function scriptureBook(value: string, primary: Books, secondary: Books = {}): number | undefined {
  const name = normalizeBookName(value);
  if (!name) return undefined;
  const available = Object.keys(primary).map(Number);
  const namedBooks = available.map(id => ({
    id,
    primary: normalizeBookName(primary[id]),
    secondary: secondary[id] ? normalizeBookName(secondary[id]) : '',
    aliases: (canonicalBooks[id - 1] ?? []).map(normalizeBookName)
  }));
  const exact = namedBooks.find(candidate => candidate.primary === name)?.id
    ?? namedBooks.find(candidate => candidate.secondary === name)?.id
    ?? uniqueBook(namedBooks.filter(candidate => candidate.aliases.includes(name)).map(candidate => candidate.id));
  const shortName = /^(?:(?:\d+|i{1,3}) )?\p{L}{3,4}$/u.test(name);
  const prefix = exact === undefined && shortName ? uniqueBook(namedBooks.filter(candidate =>
    [candidate.primary, candidate.secondary, ...candidate.aliases].some(alias => alias.startsWith(name))
  ).map(candidate => candidate.id)) : undefined;
  return exact ?? prefix;
}

export function scriptureReference(value: string, primary: Books, secondary: Books = {}): ScriptureReference | null {
  const match = /^(.+?)\s+(\d+)(?:(?:\s*:\s*|\s+)(\d+)(?:\s*[-–]\s*(\d+))?)?$/.exec(value.trim());
  if (!match) return null;

  const chapter = Number(match[2]);
  const verse = match[3] === undefined ? undefined : Number(match[3]);
  const endVerse = match[4] === undefined ? undefined : Number(match[4]);
  if (!chapter || !Number.isSafeInteger(chapter) || (verse !== undefined && (!verse || !Number.isSafeInteger(verse)))) return null;
  if (endVerse !== undefined && (!Number.isSafeInteger(endVerse) || verse === undefined || endVerse < verse)) return null;
  const book = scriptureBook(match[1], primary, secondary);
  if (book === undefined) return null;
  if (verse === undefined) return { book, chapter };
  return endVerse === undefined || endVerse === verse ? { book, chapter, verse } : { book, chapter, verse, endVerse };
}
