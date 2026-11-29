// IBRA STUDIO — line icons (Lucide, ISC licence), drawn as inline SVG.
import {
  Play, Pause, SkipBack, SkipForward, Scissors, Undo2, Redo2, Trash2, Copy, Snowflake, Diamond, Magnet, ZoomIn, ZoomOut, Maximize,
  Camera, Film, Music, Type, Sticker, Sparkles, ArrowLeftRight, Captions, Blend, SlidersHorizontal, Upload, Download, Lock, LockOpen,
  Eye, EyeOff, Volume2, VolumeX, Mic, Plus, House, Info, Sun, Moon, SunMoon, ChevronDown, ChevronRight, ChevronLeft, MousePointer2,
  Image, Wrench, Wand2, Square, Circle, Heart, Star, RotateCcw, FlipHorizontal2, FlipVertical2, Crop, Settings, Folder, Search, X,
  Ellipsis, Menu, Link, Bookmark, RectangleHorizontal, Gauge, Palette, Layers, Clapperboard, Video, AudioLines, FileText,
  ArrowRightToLine, ArrowLeftToLine, Minus, Check, Pencil, MonitorPlay, Smartphone, FolderOpen, Grid2x2, AudioWaveform, Shapes,
  Shrink, FileVideo, MessageSquareText, ImagePlus, Gem, Languages,
} from 'lucide';

const SET = {
  play: Play, pause: Pause, back: SkipBack, fwd: SkipForward, split: Scissors, undo: Undo2, redo: Redo2, trash: Trash2, copy: Copy,
  freeze: Snowflake, kf: Diamond, magnet: Magnet, zin: ZoomIn, zout: ZoomOut, full: Maximize, camera: Camera, film: Film, music: Music,
  text: Type, sticker: Sticker, fx: Sparkles, tr: ArrowLeftRight, captions: Captions, filter: Blend, adjust: SlidersHorizontal,
  upload: Upload, download: Download, lock: Lock, unlock: LockOpen, eye: Eye, eyeoff: EyeOff, vol: Volume2, mute: VolumeX, mic: Mic,
  plus: Plus, home: House, info: Info, sun: Sun, moon: Moon, system: SunMoon, down: ChevronDown, right: ChevronRight, left: ChevronLeft,
  pointer: MousePointer2, image: Image, tools: Wrench, wand: Wand2, square: Square, circle: Circle, heart: Heart, star: Star,
  reset: RotateCcw, fliph: FlipHorizontal2, flipv: FlipVertical2, crop: Crop, settings: Settings, folder: Folder, search: Search, x: X,
  more: Ellipsis, menu: Menu, link: Link, marker: Bookmark, ratio: RectangleHorizontal, speed: Gauge, palette: Palette, layers: Layers,
  clap: Clapperboard, video: Video, audio: AudioLines, file: FileText, trimR: ArrowRightToLine, trimL: ArrowLeftToLine, minus: Minus,
  check: Check, pencil: Pencil, monitor: MonitorPlay, phone: Smartphone, open: FolderOpen, grid: Grid2x2, wave: AudioWaveform,
  shapes: Shapes, shrink: Shrink, filevideo: FileVideo, sub: MessageSquareText, imageplus: ImagePlus, pro: Gem, lang: Languages,
};

const NS = 'http://www.w3.org/2000/svg';
function build([tag, attrs, kids]) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  for (const k of kids || []) n.append(build(k));
  return n;
}
/** An icon element; size in px, stroke width 1.75 like CapCut's thin icons. */
export function ic(name, size = 18, stroke = 1.75) {
  const node = SET[name];
  if (!node) return document.createTextNode('');
  const s = build(node);
  s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('stroke-width', stroke); s.setAttribute('class', 'ic');
  s.setAttribute('aria-hidden', 'true');
  return s;
}
