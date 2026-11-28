import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from './icons';
import { useText } from './locale';
import { call } from './types';

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className={'icon-button ' + className} title={label} aria-label={label} {...props}>{children}</button>;
}
export function Dialog({ title, close, children, className = '' }: { title: string; close: () => void; children: ReactNode; className?: string }) {
  const t = useText();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className={'dialog ' + className} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <header className="dialog-header"><h2>{title}</h2><IconButton label={t('Close')} onClick={close}><X size={19} /></IconButton></header>
    {children}
  </dialog>;
}

export function LanguageField({ value, change, label }: { value: string; change: (value: string) => void; label?: string }) {
  const t = useText();
  const options = useId();
  return <><label className="field language-field">{label ?? t('Language')}
    <input value={value} onChange={event => change(event.target.value)} list={options} placeholder="en, ro, es…" maxLength={25} required />
  </label>
  <datalist id={options}><option value="en">English</option><option value="ro">Română</option><option value="es">Español</option><option value="fr">Français</option><option value="de">Deutsch</option></datalist></>;
}

export const themes = ['Dusk', 'Meadow', 'Paper', 'Midnight'] as const;
const builtInFonts = ['System', 'Serif', 'Monospace'];
const commonFonts = ['Arial', 'Georgia', 'Verdana', 'Trebuchet MS', 'Segoe UI', 'Helvetica Neue'];
let fontsRequest: Promise<string[]> | undefined;

export function FontField({ value, change, inherit = false, label }: {
  value: string; change: (value: string) => void; inherit?: boolean; label?: string;
}) {
  const t = useText();
  const [installed, setInstalled] = useState<string[]>(commonFonts);
  useEffect(() => {
    let mounted = true;
    fontsRequest ??= call<string[]>('systemFonts').catch(() => commonFonts);
    void fontsRequest.then(fonts => { if (mounted && fonts.length) setInstalled(fonts); });
    return () => { mounted = false; };
  }, []);
  const fonts = [...new Set([...builtInFonts, ...installed, ...(value ? [value] : [])])];
  return <label className="field font-field">{label ?? t('Font')}
    <select value={value || (inherit ? '' : 'System')} onChange={event => change(event.target.value)}>
      {inherit && <option value="">{t('Use profile')}</option>}
      {fonts.map(font => <option key={font} value={font}>{builtInFonts.includes(font) ? t(font) : font}</option>)}
    </select>
  </label>;
}
