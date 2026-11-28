const sectionName = value => value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

export function songPresentationSlides(item) {
  if (item.order?.length) {
    const byId = new Map(item.slides.map(slide => [slide.id, slide]));
    return item.order.flatMap(id => {
      const slide = byId.get(id);
      return slide ? [slide] : [];
    });
  }
  if (item.kind !== 'song') return item.slides;
  const verse = slide => /^(?:verse|strofa)\s*\d*$/u.test(sectionName(slide.label));
  const choruses = item.slides.filter(slide => /^(?:chorus|refrain|refren)(?:\s+1)?$/u.test(sectionName(slide.label)));
  if (choruses.length !== 1 || item.slides.filter(verse).length < 2) return item.slides;
  const [chorus] = choruses;
  const ordered = item.slides.filter(slide => slide !== chorus).flatMap(slide => verse(slide) ? [slide, chorus] : [slide]);
  return ordered.length <= 250 ? ordered : item.slides;
}

function sameSongCue(first, next) {
  if (!first.text?.trim() || first.mediaId || next.mediaId) return false;
  const fields = new Set([...Object.keys(first), ...Object.keys(next)]);
  fields.delete('id');
  fields.delete('label');
  return [...fields].every(key => first[key] === next[key]);
}

export function cueRuns(deck) {
  const runs = [];
  if (!deck) return runs;
  for (const [index, slide] of deck.slides.entries()) {
    const previous = runs.at(-1);
    if (deck.kind === 'song' && previous && sameSongCue(deck.slides[previous.first], slide)) previous.last = index;
    else runs.push({ first: index, last: index });
  }
  return runs;
}

export function repeatPosition(run, index) {
  if (!run || run.first === run.last) return undefined;
  return { position: index - run.first + 1, count: run.last - run.first + 1 };
}

export function followCues(deck) {
  if (!deck) return {};
  const runs = cueRuns(deck);
  const index = runs.findIndex(run => deck.index <= run.last);
  const next = runs[index + 1];
  return {
    current: deck.slides[deck.index],
    currentRepeat: repeatPosition(runs[index], deck.index),
    next: next && deck.slides[next.first],
    nextRepeat: next && repeatPosition(next, next.first)
  };
}
