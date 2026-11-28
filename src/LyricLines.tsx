import { Fragment } from 'react';
import type { LyricRange } from './types';

export function LyricLines({ text, range }: { text: string; range?: LyricRange }) {
  if (!range) return text;
  let line = 0;
  return text.split(/\r?\n/).map((value, index) => {
    const active = value.trim() && line >= range.start && line < range.start + range.count;
    if (value.trim()) line++;
    return <Fragment key={index}>{index ? '\n' : ''}{active ? <mark className="active-lyric">{value}</mark> : value}</Fragment>;
  });
}
