import { useEffect, useState } from 'react';
import { call, mediaUrl, type Media, type Settings } from './types';
import { useText } from './locale';
import { SettingsAction } from './SettingsAction';
import { Stage } from './Stage';
import './wallpaper-gallery.css';

type ImportResult = {
  assets: Media[];
  imported: number;
  problems: { name: string; message: string }[];
};

export function WallpaperGallery({ selected, select, inherit = false, folderTools = false }: {
  selected?: string | null;
  select: (value?: Media | null) => void | Promise<void>;
  inherit?: boolean;
  folderTools?: boolean;
}) {
  const t = useText();
  const [assets, setAssets] = useState<Media[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    let current = true;
    void call<Media[]>('wallpapers').then(value => { if (current) setAssets(value); })
      .catch(problem => { if (current) setError(problem.message); });
    return () => { current = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    setPending(true);
    setError('');
    setMessage('');
    try { await action(); }
    catch (problem) { setError((problem as Error).message); }
    finally { setPending(false); }
  }
  async function add(method: 'pickWallpapers' | 'scanWallpaperFolder') {
    const result = await call<ImportResult | null>(method);
    if (!result) return;
    setAssets(result.assets);
    if (result.problems.length) setError(result.problems.map(problem => problem.name + ' · ' + problem.message).join('\n'));
    if (result.imported) setMessage(t('Wallpapers added'));
    else if (!result.problems.length) setMessage(t('No new wallpapers'));
  }
  const choose = (value?: Media | null) => void run(async () => { await select(value); });
  return <div className="settings-stack wallpaper-gallery">
    <div className="wallpaper-grid" aria-label={t('Available backgrounds')} role="group">
      {inherit && <button className="wallpaper-tile" type="button" aria-pressed={selected === undefined} disabled={pending} onClick={() => choose()}>
        <span className="wallpaper-swatch wallpaper-inherited" aria-hidden="true" /><span>{t('Use default background')}</span>
      </button>}
      <button className="wallpaper-tile" type="button" aria-pressed={selected === null} disabled={pending} onClick={() => choose(null)}>
        <span className="wallpaper-swatch" aria-hidden="true" /><span>{t('Black background')}</span>
      </button>
      {assets.map(asset => <button className="wallpaper-tile" type="button" key={asset.id} aria-pressed={selected === asset.id} disabled={pending}
        title={asset.name} onClick={() => choose(asset)}>
        {asset.type === 'video' ? <video className="wallpaper-swatch" src={mediaUrl(asset.id)} preload="metadata" aria-hidden="true" muted playsInline />
          : <img className="wallpaper-swatch" alt="" src={mediaUrl(asset.id)} loading="lazy" />}
        <span>{asset.name.replace(/\.[^.]+$/, '')}</span>
      </button>)}
    </div>
    <div className="button-line">
      {folderTools ? <>
        <SettingsAction name="ImagePlus" label={t('Import wallpapers…')} disabled={pending} onClick={() => void run(() => add('pickWallpapers'))} />
        <SettingsAction name="FolderOpen" label={t('Open Wallpapers folder')} disabled={pending} onClick={() => void run(() => call('openWallpaperFolder'))} />
        <SettingsAction name="ArrowDown" symbol="tray.and.arrow.down" label={t('Import from folder')} disabled={pending} onClick={() => void run(() => add('scanWallpaperFolder'))} />
      </> : <button type="button" className="button" disabled={pending} onClick={() => void run(() => add('pickWallpapers'))}>{t('Import wallpapers…')}</button>}
    </div>
    {error && <p role="alert" className="form-error wallpaper-error">{error}</p>}
    {message && <p role="status" className="muted">{message}</p>}
  </div>;
}

export function WallpaperSettings({ selected, backgroundType, patch }: {
  selected: string | null; backgroundType: Settings['backgroundType']; patch: (value: Partial<Settings>) => Promise<void>;
}) {
  const t = useText();
  const label = t('Slide preview');
  return <div className="settings-stack">
    <p className="muted">{t('Choose a background for Preview and Live. Background videos loop silently.')}</p>
    <figure className="settings-slide-preview" aria-label={label}>
      <figcaption>{label}</figcaption>
      <div className="settings-slide-canvas"><Stage slide={{
        id: 'background-preview', label, text: t('Sample slide text'),
        backgroundId: selected, backgroundType: backgroundType ?? undefined
      }} /></div>
    </figure>
    <WallpaperGallery selected={selected} select={asset => patch({ backgroundId: asset?.id ?? null })} folderTools />
  </div>;
}
