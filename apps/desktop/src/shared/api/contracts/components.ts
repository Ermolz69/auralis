import type { TranslationPackageStatus } from './translation';
import { validateTranslationPackageStatus } from './translationValidation';
import { isArrayOf, isEnumValue, isNullable, isRecord, isString } from './validationPrimitives';

const componentIds = [
  'translationPackage',
  'translationManual',
  'tts',
  'voxcpm2',
  'espeech',
  'ttsVoices',
  'marker',
  'caster',
  'mediaContract',
  'ffmpeg',
  'ffprobe',
  'ytDlp',
] as const;
const componentStatuses = [
  'ready',
  'installed',
  'missing',
  'broken',
  'blocked',
  'restartRequired',
  'unsupported',
  'installing',
] as const;

export type ComponentId = (typeof componentIds)[number];
export type ComponentStatus = (typeof componentStatuses)[number];
export interface ComponentReport {
  id: ComponentId;
  status: ComponentStatus;
  detail: string;
}
export interface ComponentSnapshot {
  components: ComponentReport[];
  translationPackage: TranslationPackageStatus | null;
}

const ids = new Set(componentIds);
const statuses = new Set(componentStatuses);

export function validateComponentSnapshot(value: unknown): value is ComponentSnapshot {
  return (
    isRecord(value) &&
    isArrayOf(
      value.components,
      (entry) =>
        isRecord(entry) &&
        isEnumValue(entry.id, ids) &&
        isEnumValue(entry.status, statuses) &&
        isString(entry.detail),
    ) &&
    isNullable(value.translationPackage, validateTranslationPackageStatus)
  );
}
