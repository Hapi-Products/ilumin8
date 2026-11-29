import { useLayoutEffect, useRef, useState, useEffect } from 'react';
import { LyricLines } from './LyricLines';
import { brandIcon, mediaUrl, type Audience, type Mode, type OutputLayout, type PresentationBranding, type Slide, type TextEffects, type LyricRange } from './types';

function fontFamily(font?: string) {
  if (!font || font.toLowerCase() === 'system') return undefined;
  if (['serif', 'monospace'].includes(font.toLowerCase())) return font.toLowerCase();
  return JSON.stringify(font) + ', system-ui, sans-serif';
}

export function FittedText({ slide, textEffects, lyricRange, songLines }: { slide: Slide; textEffects?: TextEffects; lyricRange?: LyricRange; songLines?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!box.current || !layout.current) return;
    const parent = box.current;
    const content = layout.current;
    function fit() {
      let low = 2;
      let high = Math.max(low, Math.min(parent.clientWidth * .057, parent.clientHeight * .26));
      for (let step = 0; step < 10; step++) {
        const mid = (low + high) / 2;
        content.style.fontSize = mid + 'px';
        if (content.scrollHeight <= parent.clientHeight && content.scrollWidth <= parent.clientWidth) low = mid;
        else high = mid;
      }
      content.style.fontSize = low + 'px';
    }
    fit();
    let active = true;
    void document.fonts.ready.then(() => { if (active) fit(); });
    const observer = new ResizeObserver(fit);
    observer.observe(parent);
    return () => { active = false; observer.disconnect(); };
  }, [slide]);
  return <div className={'stage-text-fit' + (textEffects?.shadow ? ' text-shadow' : '') + (textEffects?.outline ? ' text-outline' : '') + (songLines ? ' two-lyric-lines' : '')} ref={box}>
    <div ref={layout} className={'stage-text' + (slide.secondary ? ' bilingual' : '')}>
      {slide.heading && <div className="slide-heading" dir="auto">{slide.heading}</div>}
      <div><div className="slide-words" dir="auto" style={{ color: slide.textColor, fontFamily: fontFamily(slide.textFont), fontWeight: slide.textBold === undefined ? undefined : slide.textBold ? 700 : 400, fontStyle: slide.textItalic ? 'italic' : undefined }}><LyricLines text={slide.text} range={lyricRange} /></div>{slide.caption && <div className="slide-caption" dir="auto">{slide.caption}</div>}</div>
      {slide.secondary && <div><div className="slide-words" dir="auto" style={{ color: slide.secondaryTextColor, fontFamily: fontFamily(slide.secondaryTextFont), fontWeight: slide.secondaryTextBold === undefined ? undefined : slide.secondaryTextBold ? 700 : 400, fontStyle: slide.secondaryTextItalic ? 'italic' : undefined }}>{slide.secondary}</div>{slide.secondaryCaption && <div className="slide-caption" dir="auto">{slide.secondaryCaption}</div>}</div>}
    </div>
  </div>;
}
function StageVideo({ id, startedAt, audible, playing }: { id: string; startedAt?: number | null; audible: boolean; playing: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const positioned = useRef(false);
  const [failed, setFailed] = useState(false);
  function sync() {
    const node = ref.current;
    if (!node || !playing) return;
    if (!positioned.current && Number.isFinite(node.duration)) {
      const position = startedAt ? (Date.now() - startedAt) / 1000 : 0;
      node.currentTime = Math.min(position, node.duration);
      positioned.current = true;
    }
    void node.play().catch(() => {});
  }
  useEffect(() => {
    if (playing) sync();
    else ref.current?.pause();
  }, [playing]);
  return <>
    <video ref={ref} src={mediaUrl(id)} preload="metadata" muted={!audible} playsInline onLoadedMetadata={sync} onError={() => setFailed(true)} />
    {failed && !audible && <span className="media-error">Video could not play</span>}
  </>;
}
export function Stage({ slide, mode = 'slide', logoId, branding, startedAt, audience = false, playing = false, layout = 'full', textEffects, songLines, scriptureChurchName, placeholder }: {
  slide?: Slide; mode?: Mode; logoId?: string | null; branding?: PresentationBranding; startedAt?: number | null; audience?: boolean; playing?: boolean; layout?: OutputLayout; textEffects?: TextEffects; songLines?: boolean; scriptureChurchName?: string; placeholder?: React.ReactNode;
}) {
  const customFont = fontFamily(slide?.font);
  const visibility = mode === 'slide' && slide;
  return <div className={'stage font-system output-' + layout + (audience ? ' audience-stage' : '')} style={{ fontFamily: customFont }}>
    {slide?.backgroundId && (mode === 'slide' || mode === 'clear') && (slide.backgroundType === 'video'
      ? <video key={slide.backgroundId} className="slide-background" src={mediaUrl(slide.backgroundId)} autoPlay loop muted playsInline aria-hidden="true"
          onLoadedMetadata={event => {
            const video = event.currentTarget;
            if (startedAt && video.duration > 0 && Number.isFinite(video.duration)) {
              video.currentTime = Math.max(0, (Date.now() - startedAt) / 1000) % video.duration;
            }
          }} />
      : <img className="slide-background" src={mediaUrl(slide.backgroundId)} alt="" />)}
    {visibility && <div key={slide.id + '-' + (startedAt ?? '')} className={'stage-layer' + (playing && slide.transition === 'fade' ? ' stage-fade' : '')}>
      {slide.mediaId && (slide.mediaType === 'video'
        ? <StageVideo id={slide.mediaId} startedAt={startedAt} audible={audience} playing={playing} />
        : <img className="slide-media" src={mediaUrl(slide.mediaId)} alt="" />)}
      {slide.text && <FittedText slide={slide} textEffects={textEffects} songLines={songLines} />}
    </div>}
    {mode === 'logo' && <>
      {branding?.logoBackgroundId && <img className="slide-background" src={mediaUrl(branding.logoBackgroundId)} alt="" />}
      {branding?.logoStyle !== 'background' && <img className={'stage-logo' + (branding?.logoShadow ? ' stage-logo-shadow' : '')}
        src={branding?.logoStyle !== 'app' && logoId ? mediaUrl(logoId) : brandIcon} alt="Logo" />}
    </>}
    {mode === 'payment' && branding?.paymentImageId && <img className="slide-media" src={mediaUrl(branding.paymentImageId)} alt="Payment" />}
    {visibility && scriptureChurchName && <p className="stage-church-name" dir="auto">{scriptureChurchName}</p>}
    {!slide && (mode === 'clear' || mode === 'slide') && placeholder}
  </div>;
}
export function AudienceWindow() {
  const [state, setState] = useState<Audience | null>(null);
  useEffect(() => {
    const api = window.audience;
    if (!api) return;
    const unsubscribe = api.on(value => setState(value));
    void api.snapshot().then(value => setState(current => current && current.revision >= (value?.revision ?? -1) ? current : value));
    function close(event: KeyboardEvent) { if (event.key === 'Escape') api?.close(); }
    window.addEventListener('keydown', close);
    return () => { unsubscribe(); window.removeEventListener('keydown', close); };
  }, []);
  return <Stage audience playing slide={state?.slide} mode={state?.mode ?? 'clear'} logoId={state?.logoId} branding={state?.branding} startedAt={state?.startedAt} layout={state?.layout} textEffects={state?.textEffects} songLines={state?.songLines} scriptureChurchName={state?.scriptureChurchName} />;
}
