import type { ComponentStatus } from '@/shared/api/contracts/components';
import type { TranslationPackageStatus } from '@/shared/api/contracts/translation';
import { Button } from '@/shared/ui/button';
import { Icon } from '@/shared/ui/icon';
import type { PackageAction } from '../model/useComponentInventory';

type Props = {
  pack: TranslationPackageStatus | null;
  status: ComponentStatus;
  disabled: boolean;
  action: PackageAction | null;
  error: string;
  onAction: (action: PackageAction) => Promise<void>;
};

export function PackageActions({ pack, status, disabled, action, error, onAction }: Props) {
  const canSelect = pack?.installed && !pack.selected;
  const repairing = status === 'broken' || pack?.installed;
  return (
    <>
      {pack?.supported && (
        <div className="mt-3 flex flex-wrap gap-2">
          {canSelect && (
            <Button
              size="sm"
              disabled={disabled || !!action}
              loading={action === 'select'}
              onClick={() => void onAction('select')}
            >
              Выбрать модель
            </Button>
          )}
          <Button
            size="sm"
            variant={pack.installed ? 'secondary' : 'primary'}
            leftIcon={<Icon name={repairing ? 'RefreshCw' : 'Download'} size={14} />}
            disabled={disabled || !!action}
            loading={action === 'install'}
            onClick={() => void onAction('install')}
          >
            {repairing ? 'Проверить и восстановить' : 'Скачать и установить'}
          </Button>
        </div>
      )}
      {action && (
        <p role="status" className="mt-2 text-xs text-muted">
          {action === 'install'
            ? 'Загрузка и проверка файлов… Прерванную загрузку можно продолжить.'
            : 'Проверка файлов и выбор модели…'}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 break-words text-xs text-danger">
          {error}
        </p>
      )}
    </>
  );
}
