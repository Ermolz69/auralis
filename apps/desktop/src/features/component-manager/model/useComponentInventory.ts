import { useCallback, useEffect, useRef, useState } from 'react';
import { installTranslationPackage, selectTranslationPackage } from '@/entities/translation';
import type { ComponentSnapshot } from '@/shared/api/contracts/components';
import { describeCommandError } from '@/shared/api/contracts/error';
import { invoke } from '@/shared/api/tauri';

export type PackageAction = 'install' | 'select';

export function useComponentInventory(open: boolean) {
  const [snapshot, setSnapshot] = useState<ComponentSnapshot | null>(null);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState('');
  const [action, setAction] = useState<PackageAction | null>(null);
  const [actionError, setActionError] = useState('');
  const checkId = useRef(0);
  const actionInProgress = useRef(false);

  const refresh = useCallback(async () => {
    const id = ++checkId.current;
    setChecking(true);
    setCheckError('');
    try {
      const next = await invoke('get_component_inventory_cmd');
      if (checkId.current === id) setSnapshot(next);
    } catch (reason) {
      if (checkId.current === id) {
        setCheckError(describeCommandError(reason, 'Не удалось проверить компоненты.'));
      }
    } finally {
      if (checkId.current === id) setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (open && !actionInProgress.current) void refresh();
  }, [open, refresh]);

  const installing = snapshot?.components.some((component) => component.status === 'installing');
  useEffect(() => {
    if (!open || !installing || action || checking || checkError) return;
    const timer = window.setTimeout(() => void refresh(), 2500);
    return () => window.clearTimeout(timer);
  }, [open, installing, action, checking, checkError, refresh]);

  async function runAction(next: PackageAction) {
    const pack = snapshot?.translationPackage;
    if (!pack?.supported || checking || checkError || actionInProgress.current) return;
    actionInProgress.current = true;
    setAction(next);
    setActionError('');
    try {
      if (next === 'install') await installTranslationPackage();
      else await selectTranslationPackage(pack.releaseId, pack.backend);
    } catch (reason) {
      setActionError(describeCommandError(reason));
    } finally {
      await refresh();
      actionInProgress.current = false;
      setAction(null);
    }
  }

  return { snapshot, checking, checkError, action, actionError, refresh, runAction };
}
