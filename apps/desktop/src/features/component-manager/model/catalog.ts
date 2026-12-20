import type {
  ComponentId,
  ComponentReport,
  ComponentStatus,
} from '@/shared/api/contracts/components';
import type { IconName } from '@/shared/ui/icon';

type Item = { name: string; setup?: string; command?: string };

export const catalog: Record<ComponentId, Item> = {
  translationPackage: { name: 'Модель перевода и llama.cpp' },
  translationManual: {
    name: 'Пользовательская модель перевода',
    setup: 'Проверьте translation-runtime.json.',
  },
  tts: { name: 'PUZA TTS', command: 'task setup:tts:local' },
  voxcpm2: { name: 'VoxCPM2', setup: 'Проверьте кэш модели и профиль VoxCPM2.' },
  espeech: { name: 'ESpeech', setup: 'Проверьте кэш модели и профиль ESpeech.' },
  ttsVoices: { name: 'Голосовые пакеты', command: 'task setup:tts:local' },
  caster: {
    name: 'CASTER',
    setup: 'Проверьте установку локальной среды и файл caster-runtime.json.',
  },
  marker: { name: 'Normalizer', command: 'task setup:marker:local' },
  mediaContract: { name: 'Медиаконтракт CONTRACT', command: 'task setup:project:local' },
  ffmpeg: { name: 'FFmpeg', command: 'task setup:media-tools' },
  ffprobe: { name: 'FFprobe', command: 'task setup:media-tools' },
  ytDlp: { name: 'yt-dlp', command: 'task setup:media-tools' },
};

export const groups: { name: string; icon: IconName; ids: ComponentId[] }[] = [
  { name: 'Перевод', icon: 'Subtitles', ids: ['translationPackage', 'translationManual'] },
  {
    name: 'Озвучка и подготовка текста',
    icon: 'Speech',
    ids: ['tts', 'voxcpm2', 'espeech', 'ttsVoices', 'marker', 'caster'],
  },
  { name: 'Медиа и импорт', icon: 'Film', ids: ['mediaContract', 'ffmpeg', 'ffprobe', 'ytDlp'] },
];

export const statusDisplay = {
  ready: { label: 'Готово', tone: 'success', icon: 'Check' },
  installed: { label: 'Установлено', tone: 'primary', icon: 'Download' },
  missing: { label: 'Отсутствует', tone: 'warning', icon: 'CircleAlert' },
  broken: { label: 'Повреждено', tone: 'danger', icon: 'CircleAlert' },
  blocked: { label: 'Ожидает настройки', tone: 'warning', icon: 'Lock' },
  restartRequired: { label: 'Нужен перезапуск', tone: 'warning', icon: 'RefreshCw' },
  unsupported: { label: 'Недоступно на этой ОС', tone: 'muted', icon: 'Info' },
  installing: { label: 'Установка', tone: 'accent', icon: 'LoaderCircle' },
} as const satisfies Record<ComponentStatus, { label: string; tone: string; icon: IconName }>;

export function needsAttention({ id, status }: ComponentReport): boolean {
  return (
    ['missing', 'broken', 'restartRequired', 'blocked'].includes(status) ||
    (id === 'translationPackage' && status === 'installed')
  );
}
