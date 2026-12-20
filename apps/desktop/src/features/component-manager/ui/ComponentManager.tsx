import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { Icon } from '@/shared/ui/icon';
import { Notice } from '@/shared/ui/notice';
import { groups, needsAttention } from '../model/catalog';
import { useComponentInventory } from '../model/useComponentInventory';
import { ComponentRow } from './ComponentRow';
import { PackageActions } from './PackageActions';

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

export function ComponentManager({ open, onOpenChange }: Props) {
  const { snapshot, checking, checkError, action, actionError, refresh, runAction } =
    useComponentInventory(open);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const components = snapshot?.components ?? [];
  const issues = components.filter(needsAttention);
  const visible = issuesOnly ? issues : components;
  const ready = components.filter(({ status }) => status === 'ready').length;
  const installed = components.filter(({ status }) => status === 'installed').length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="wide">
      <DialogTitle className="pr-8">Компоненты Auralis</DialogTitle>
      <DialogClose aria-label="Закрыть компоненты" />
      <DialogDescription className="mt-2 pr-6">
        Локальные модели, голоса и инструменты. Проверка файлов проходит без запуска моделей.
      </DialogDescription>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-y border-border py-2.5">
        <div role="group" aria-label="Фильтр компонентов" className="flex flex-wrap gap-1">
          <Button
            variant={issuesOnly ? 'ghost' : 'secondary'}
            size="sm"
            aria-pressed={!issuesOnly}
            onClick={() => setIssuesOnly(false)}
          >
            Все{snapshot && ` · ${components.length}`}
          </Button>
          <Button
            variant={issuesOnly ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={issuesOnly}
            onClick={() => setIssuesOnly(true)}
          >
            Требуют внимания{snapshot && ` · ${issues.length}`}
          </Button>
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={!!action}
          loading={checking}
          leftIcon={<Icon name="RefreshCw" size={14} />}
          onClick={() => void refresh()}
        >
          {checking ? 'Проверяем…' : 'Обновить'}
        </Button>
      </div>

      <div
        className="max-h-[min(65dvh,600px)] space-y-4 overflow-y-auto pt-4 pr-1"
        aria-busy={checking}
      >
        {checkError && (
          <Notice
            tone="danger"
            icon="CircleAlert"
            title="Не удалось обновить состояние"
            role="alert"
          >
            {checkError}
            {snapshot && ' Показаны результаты предыдущей проверки.'}
          </Notice>
        )}
        {checking && !snapshot && (
          <p role="status" className="text-sm text-muted">
            Проверяем настройки и локальные файлы…
          </p>
        )}
        {snapshot && (
          <div
            className="flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-xs text-muted"
            role="status"
          >
            <span className="inline-flex items-center gap-1.5">
              <Icon name="CircleCheck" className="text-success" size={14} /> Готово · {ready}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="Download" className="text-primary" size={14} /> Установлено · {installed}
            </span>
          </div>
        )}
        {snapshot && issuesOnly && issues.length === 0 && (
          <Notice icon="CircleCheck" title="Нет компонентов, требующих внимания">
            Полный список доступен по кнопке «Все».
          </Notice>
        )}
        {groups.map((group) => {
          const rows = group.ids.flatMap((id) => {
            const row = visible.find((item) => item.id === id);
            return row ? [row] : [];
          });
          if (!rows.length) return null;
          return (
            <section
              key={group.name}
              aria-label={group.name}
              className="overflow-hidden rounded-md border border-border bg-surface"
            >
              <h3 className="flex items-center gap-2 border-b border-border bg-surface-raised px-4 py-2.5 text-xs font-semibold text-text">
                <Icon name={group.icon} size={15} className="text-primary" /> {group.name}
              </h3>
              <ul className="divide-y divide-border">
                {rows.map((component) => (
                  <ComponentRow key={component.id} component={component}>
                    {component.id === 'translationPackage' && (
                      <PackageActions
                        pack={snapshot?.translationPackage ?? null}
                        status={component.status}
                        disabled={checking || !!checkError}
                        action={action}
                        error={actionError}
                        onAction={runAction}
                      />
                    )}
                  </ComponentRow>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
