import type { Slide, Translation, Verse } from './types';

export function scriptureBookName(primary: string, secondary?: string) {
  return secondary && secondary !== primary ? primary + ' (' + secondary + ')' : primary;
}

function projectedCredit(copyright: string, translation?: Translation) {
  const notice = copyright.trim();
  const publicDomain = /^(?:(?:this (?:text|translation|bible) is (?:in )?(?:the )?)?public domain|domeniu public)[.!]?$/i;
  return notice && translation?.projectCopyright !== false && !publicDomain.test(notice) ? notice : undefined;
}

export function scriptureSlide(verse: Verse, primary: Translation, secondary: Translation | undefined, missing: string): Omit<Slide, 'id'> {
  const reference = ' ' + verse.chapter + ':' + verse.verse;
  const paired = secondary && verse.secondaryText != null ? secondary : undefined;
  return {
    label: verse.bookName + reference,
    heading: scriptureBookName(verse.bookName, secondary ? verse.secondaryBookName : undefined) + reference,
    text: verse.text,
    translationId: primary.id,
    textColor: primary.textColor,
    textFont: primary.font, textBold: primary.bold, textItalic: primary.italic,
    caption: projectedCredit(verse.copyright, primary),
    secondary: secondary ? (verse.secondaryText ?? missing) : undefined,
    secondaryTranslationId: paired?.id,
    secondaryTextColor: paired?.textColor,
    secondaryTextFont: paired?.font, secondaryTextBold: paired?.bold, secondaryTextItalic: paired?.italic,
    secondaryCaption: paired ? projectedCredit(verse.secondaryCopyright ?? paired.copyright, paired) : undefined
  };
}

function savedAppearance(caption: string | undefined, id: string | undefined, translations: Translation[]) {
  const translation = id ? translations.find(value => value.id === id)
    : caption && translations.find(value => Boolean(value.copyright.trim()) && caption === value.title + ' · ' + value.copyright) || undefined;
  return {
    textColor: translation?.textColor,
    font: translation?.font, bold: translation?.bold, italic: translation?.italic,
    caption: translation ? projectedCredit(translation.copyright, translation) : caption && projectedCredit(caption)
  };
}

export function layoutSavedScripture(slide: Slide, translations: Translation[]): Slide {
  let { heading, caption, secondaryCaption } = slide;
  const primary = !heading && /^(.*?) (\d+:\d+)$/.exec(slide.label);
  if (primary && caption?.startsWith(slide.label + ' · ')) {
    caption = caption.slice(slide.label.length + 3);
    const secondary = secondaryCaption?.split(' · ')[0];
    const secondaryBook = secondary?.endsWith(' ' + primary[2]) ? secondary.slice(0, -primary[2].length - 1) : undefined;
    heading = scriptureBookName(primary[1], secondaryBook) + ' ' + primary[2];
    if (secondaryBook && secondary) secondaryCaption = secondaryCaption?.slice(secondary.length + 3);
  }
  if (!heading) return slide;
  const top = savedAppearance(caption, slide.translationId, translations);
  const bottom = savedAppearance(secondaryCaption, slide.secondaryTranslationId, translations);
  return {
    ...slide, heading, caption: top.caption, secondaryCaption: bottom.caption,
    textColor: top.textColor ?? slide.textColor, secondaryTextColor: bottom.textColor ?? slide.secondaryTextColor,
    textFont: top.font ?? slide.textFont, secondaryTextFont: bottom.font ?? slide.secondaryTextFont,
    textBold: top.bold ?? slide.textBold, secondaryTextBold: bottom.bold ?? slide.secondaryTextBold,
    textItalic: top.italic ?? slide.textItalic, secondaryTextItalic: bottom.italic ?? slide.secondaryTextItalic
  };
}
