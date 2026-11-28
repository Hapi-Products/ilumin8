import { useEffect, useRef, useState } from 'react';
import { IconButton } from './components';
import { Image, PenLine, Play, Plus, Trash2 } from './icons';
import { useText } from './locale';
import { mediaUrl, type Item } from './types';
import './media-library.css';

type Props = {
  items: Item[];
  selected: string;
  busy: boolean;
  loading?: boolean;
  onSelect: (item: Item) => void;
  onAdd: (item: Item) => void;
  onEdit: (item: Item) => void;
  onRemove: (item: Item) => void;
};

function VideoThumbnail({ url }: { url: string }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '48px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <span ref={frame} className="media-thumbnail-video">
    {visible && <video src={url} preload="metadata" muted playsInline aria-hidden="true"
      onLoadedMetadata={event => {
        const video = event.currentTarget;
        video.currentTime = Number.isFinite(video.duration) ? Math.min(.15, video.duration / 2) : .15;
      }} />}
    <span className="media-thumbnail-play"><Play size={13} /></span>
  </span>;
}

export function MediaGrid({ items, selected, busy, loading, onSelect, onAdd, onEdit, onRemove }: Props) {
  const t = useText();
  if (!items.length) return <div className="empty-line">{t(loading ? 'Searching…' : 'No matching items.')}</div>;

  return <ul className="media-library-grid" aria-label={t('Media')}>
    {items.map(item => {
      const slide = item.slides.find(value => value.mediaId || value.backgroundId);
      const id = slide?.mediaId ?? slide?.backgroundId;
      const type = slide?.mediaId ? slide.mediaType : slide?.backgroundType;
      const active = selected === item.id;
      return <li className="media-library-tile" key={item.id}>
        <button className="media-library-select" type="button" title={item.title} aria-pressed={active}
          onClick={() => onSelect(item)}>
          <span className="media-library-thumbnail">
            {id && type === 'video' ? <VideoThumbnail url={mediaUrl(id)} />
              : id ? <img className="media-library-photo" src={mediaUrl(id)} alt="" loading="lazy" draggable={false} />
              : <span className="media-library-placeholder"><Image size={20} /></span>}
          </span>
          <span className="media-library-title" dir="auto">{item.title}</span>
        </button>
        <div className="media-library-actions">
          <IconButton label={t('Edit item') + ' · ' + item.title} onClick={() => onEdit(item)}><PenLine size={14} /></IconButton>
          <IconButton label={t('Add to schedule') + ' · ' + item.title} disabled={busy} onClick={() => onAdd(item)}><Plus size={16} /></IconButton>
          <IconButton label={t('Delete from library') + ' · ' + item.title} onClick={() => onRemove(item)}><Trash2 size={14} /></IconButton>
        </div>
      </li>;
    })}
  </ul>;
}
