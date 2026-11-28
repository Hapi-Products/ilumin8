import type { Deck, Settings } from './types';

export function withDefaultBackground(deck: Deck, settings: Pick<Settings, 'backgroundId' | 'backgroundType'>): Deck {
  if (!settings.backgroundId) return deck;
  return {
    ...deck,
    slides: deck.slides.map(slide => slide.backgroundId !== undefined ? slide : {
      ...slide, backgroundId: settings.backgroundId, backgroundType: settings.backgroundType ?? 'image'
    })
  };
}
