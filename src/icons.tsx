import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowDown as LucideArrowDown,
  ArrowRight as LucideArrowRight,
  ArrowUp as LucideArrowUp,
  BookOpen as LucideBookOpen,
  Braces as LucideBraces,
  Check as LucideCheck,
  ChevronDown as LucideChevronDown,
  ChevronLeft as LucideChevronLeft,
  ChevronRight as LucideChevronRight,
  CircleHelp as LucideCircleHelp,
  ClipboardCopy as LucideClipboardCopy,
  Eclipse as LucideEclipse,
  Ellipsis as LucideEllipsis,
  Eye as LucideEye,
  FileDown as LucideFileDown,
  FileText as LucideFileText,
  FolderOpen as LucideFolderOpen,
  HardDrive as LucideHardDrive,
  Image as LucideImage,
  ImagePlus as LucideImagePlus,
  Keyboard as LucideKeyboard,
  Layers as LucideLayers,
  ListMusic as LucideListMusic,
  Megaphone as LucideMegaphone,
  Monitor as LucideMonitor,
  Music2 as LucideMusic2,
  Palette as LucidePalette,
  Pause as LucidePause,
  PenLine as LucidePenLine,
  Play as LucidePlay,
  Plus as LucidePlus,
  QrCode as LucideQrCode,
  Search as LucideSearch,
  Settings as LucideSettings,
  Square as LucideSquare,
  Trash2 as LucideTrash2,
  Undo2 as LucideUndo2,
  Video as LucideVideo,
  X as LucideX,
  type LucideIcon, type LucideProps
} from 'lucide-react';
import symbols from '../app/sf-symbols.json';
import { onMac, onWindows } from './platform';

const supportsNativeSymbols = onMac && Boolean(window.ilumin8);
// These code points are shared by Segoe Fluent Icons and Segoe MDL2 Assets.
const windowsSymbols: Record<keyof typeof symbols, number> = {
  ArrowDown: 0xe74b,
  ArrowRight: 0xe72a,
  ArrowUp: 0xe74a,
  BookOpen: 0xe736,
  Braces: 0xe943,
  Check: 0xe8fb,
  ChevronDown: 0xe70d,
  ChevronLeft: 0xe76b,
  ChevronRight: 0xe76c,
  CircleHelp: 0xe897,
  ClipboardCopy: 0xe8c8,
  Eclipse: 0xe708,
  Ellipsis: 0xe712,
  Eye: 0xe890,
  FileDown: 0xe896,
  FileText: 0xe8a5,
  FolderOpen: 0xe838,
  HardDrive: 0xeda2,
  Image: 0xe8b9,
  ImagePlus: 0xe7c5,
  Keyboard: 0xe765,
  Layers: 0xe8a9,
  ListMusic: 0xe8d6,
  Megaphone: 0xe789,
  Monitor: 0xe7f4,
  Music2: 0xec4f,
  Palette: 0xe790,
  Pause: 0xe769,
  PenLine: 0xe70f,
  Play: 0xe768,
  Plus: 0xe710,
  QrCode: 0xed14,
  Search: 0xe721,
  Settings: 0xe713,
  Square: 0xe71a,
  Trash2: 0xe74d,
  Undo2: 0xe7a7,
  Video: 0xe714,
  X: 0xe8bb
};
const requests = new Map<string, Promise<boolean>>();

function loadSymbol(url: string) {
  const cached = requests.get(url);
  if (cached) return cached;
  const request = new Promise<boolean>(resolve => {
    const image = new window.Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });
  requests.set(url, request);
  return request;
}

type Props = Pick<LucideProps, 'size' | 'className' | 'aria-hidden'>;
function icon(name: keyof typeof symbols, Fallback: LucideIcon) {
  if (onWindows) {
    const glyph = String.fromCodePoint(windowsSymbols[name]);
    return function WindowsIcon({ size = 24, className }: Props) {
      const dimensions = typeof size === 'number' ? size + 'px' : size;
      return <span className={className} aria-hidden="true" data-windows-symbol={glyph}
        style={{ '--windows-symbol-size': dimensions } as CSSProperties} />;
    };
  }
  if (!supportsNativeSymbols) return Fallback;
  const symbol = symbols[name];
  const url = 'ilumin8-symbol://native/' + symbol;
  return function NativeIcon({ size = 24, className }: Props) {
    const [available, setAvailable] = useState(false);
    useEffect(() => {
      let active = true;
      void loadSymbol(url).then(value => { if (active) setAvailable(value); });
      return () => { active = false; };
    }, []);
    if (!available) return <Fallback size={size} className={className} aria-hidden="true" />;
    return <svg width={size} height={size} className={className} aria-hidden="true" data-native-symbol={symbol}
      style={{ maskImage: 'url(' + url + ')', maskMode: 'alpha', maskSize: 'contain', maskRepeat: 'no-repeat', maskPosition: 'center' }}>
      <rect width="100%" height="100%" fill="currentColor" />
    </svg>;
  };
}

export const ArrowDown = icon('ArrowDown', LucideArrowDown);
export const ArrowRight = icon('ArrowRight', LucideArrowRight);
export const ArrowUp = icon('ArrowUp', LucideArrowUp);
export const BookOpen = icon('BookOpen', LucideBookOpen);
export const Braces = icon('Braces', LucideBraces);
export const Check = icon('Check', LucideCheck);
export const ChevronDown = icon('ChevronDown', LucideChevronDown);
export const ChevronLeft = icon('ChevronLeft', LucideChevronLeft);
export const ChevronRight = icon('ChevronRight', LucideChevronRight);
export const CircleHelp = icon('CircleHelp', LucideCircleHelp);
export const ClipboardCopy = icon('ClipboardCopy', LucideClipboardCopy);
export const Eclipse = icon('Eclipse', LucideEclipse);
export const Ellipsis = icon('Ellipsis', LucideEllipsis);
export const Eye = icon('Eye', LucideEye);
export const FileDown = icon('FileDown', LucideFileDown);
export const FileText = icon('FileText', LucideFileText);
export const FolderOpen = icon('FolderOpen', LucideFolderOpen);
export const HardDrive = icon('HardDrive', LucideHardDrive);
export const Image = icon('Image', LucideImage);
export const ImagePlus = icon('ImagePlus', LucideImagePlus);
export const Keyboard = icon('Keyboard', LucideKeyboard);
export const Layers = icon('Layers', LucideLayers);
export const ListMusic = icon('ListMusic', LucideListMusic);
export const Megaphone = icon('Megaphone', LucideMegaphone);
export const Monitor = icon('Monitor', LucideMonitor);
export const Music2 = icon('Music2', LucideMusic2);
export const Palette = icon('Palette', LucidePalette);
export const Pause = icon('Pause', LucidePause);
export const PenLine = icon('PenLine', LucidePenLine);
export const Play = icon('Play', LucidePlay);
export const Plus = icon('Plus', LucidePlus);
export const QrCode = icon('QrCode', LucideQrCode);
export const Search = icon('Search', LucideSearch);
export const Settings = icon('Settings', LucideSettings);
export const Square = icon('Square', LucideSquare);
export const Trash2 = icon('Trash2', LucideTrash2);
export const Undo2 = icon('Undo2', LucideUndo2);
export const Video = icon('Video', LucideVideo);
export const X = icon('X', LucideX);
