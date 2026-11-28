import type { ButtonHTMLAttributes } from 'react';
import { IconButton } from './components';
import { ArrowDown, Check, ClipboardCopy, Ellipsis, FileDown, FolderOpen, ImagePlus, Keyboard, PenLine, Play, Plus, QrCode, Square, Trash2, X } from './icons';
import symbols from '../app/sf-symbols.json';

const actions = { ArrowDown, Check, ClipboardCopy, Ellipsis, FileDown, FolderOpen, ImagePlus, Keyboard, PenLine, Play, Plus, QrCode, Square, Trash2, X };
export function SettingsAction({ name, label, symbol, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  name: keyof typeof actions;
  label: string;
  symbol?: string;
}) {
  const Icon = actions[name];
  return <IconButton label={label} className={'settings-action ' + className} data-settings-symbol={symbol ?? symbols[name]} {...props}>
    <Icon size={15} />
  </IconButton>;
}
