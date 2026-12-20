import type { ReactNode } from 'react';
import type { ComponentReport } from '@/shared/api/contracts/components';
import { Badge } from '@/shared/ui/badge';
import { Icon } from '@/shared/ui/icon';
import { catalog, statusDisplay } from '../model/catalog';

export function ComponentRow({
  component,
  children,
}: {
  component: ComponentReport;
  children?: ReactNode;
}) {
  const item = catalog[component.id];
  const status = statusDisplay[component.status];
  const showSetup = component.status === 'broken' || component.status === 'missing';
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
        <h4 className="text-sm font-medium text-text">{item.name}</h4>
        <Badge
          variant={status.tone}
          size="sm"
          icon={
            <Icon
              name={status.icon}
              size={12}
              className={component.status === 'installing' ? 'animate-spin' : ''}
            />
          }
        >
          {status.label}
        </Badge>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">{component.detail}</p>
      {showSetup && item.setup && <p className="mt-1 text-xs text-muted">{item.setup}</p>}
      {showSetup && item.command && (
        <p className="mt-2 text-xs text-muted">
          Для локальной сборки{' '}
          <code className="select-all rounded border border-border bg-surface-raised px-1.5 py-0.5 text-text">
            {item.command}
          </code>
        </p>
      )}
      {children}
    </li>
  );
}
