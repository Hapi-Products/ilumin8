import type { Deck, Item, RepeatPosition, Slide } from '../shared/contracts';

export function songPresentationSlides(item: Item): Slide[];
type CueRun = { first: number; last: number };
export function cueRuns(deck?: Pick<Deck, 'kind' | 'slides'> | null): CueRun[];
export function repeatPosition(run: CueRun | undefined, index: number): RepeatPosition | undefined;
