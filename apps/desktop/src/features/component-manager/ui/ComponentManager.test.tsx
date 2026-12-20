import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentSnapshot } from '@/shared/api/contracts/components';
import { ComponentManager } from './ComponentManager';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/shared/api/tauri', () => ({ invoke }));

const pack = {
  schemaVersion: 1 as const,
  releaseId: 'fixture',
  backend: 'cpu',
  supported: true,
  installed: false,
  selected: false,
};
const initial: ComponentSnapshot = {
  translationPackage: pack,
  components: [
    { id: 'translationPackage', status: 'missing', detail: 'Пакет модели отсутствует.' },
    { id: 'tts', status: 'broken', detail: 'Отсутствуют зависимости Python.' },
    { id: 'voxcpm2', status: 'installed', detail: 'Файлы модели найдены.' },
    { id: 'marker', status: 'ready', detail: 'Файлы проверены.' },
  ],
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  invoke.mockReset();
});
afterEach(cleanup);

it('filters attention states and retains the last status after failed refresh', async () => {
  invoke.mockResolvedValueOnce(initial).mockRejectedValueOnce(new Error('IPC недоступен'));
  render(<ComponentManager open onOpenChange={() => {}} />);
  expect(await screen.findByText('Файлы модели найдены.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Требуют внимания/ }));
  expect(screen.queryByText('Файлы модели найдены.')).toBeNull();
  expect(screen.getByText('Отсутствуют зависимости Python.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  expect((await screen.findByRole('alert')).textContent).toContain('IPC недоступен');
  expect(screen.getByText('Отсутствуют зависимости Python.')).toBeTruthy();
  expect(
    (screen.getByRole('button', { name: 'Скачать и установить' }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it('keeps an installation in progress after closing and can select the installed package', async () => {
  const installed = { ...pack, installed: true };
  let snapshot = initial;
  let finishDownload!: () => void;
  const download = new Promise<void>((resolve) => {
    finishDownload = resolve;
  });
  invoke.mockImplementation(async (command: string) => {
    switch (command) {
      case 'get_component_inventory_cmd':
        return snapshot;
      case 'install_translation_package_cmd': {
        await download;
        snapshot = {
          translationPackage: installed,
          components: [
            { id: 'translationPackage', status: 'installed', detail: 'Выберите модель.' },
          ],
        };
        return installed;
      }
      case 'select_translation_package_cmd': {
        const selected = { ...installed, selected: true };
        snapshot = {
          translationPackage: selected,
          components: [{ id: 'translationPackage', status: 'ready', detail: 'Модель выбрана.' }],
        };
        return selected;
      }
      default:
        throw new Error(command);
    }
  });
  const onOpenChange = vi.fn();
  const view = render(<ComponentManager open onOpenChange={onOpenChange} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Скачать и установить' }));
  expect(await screen.findByText(/Загрузка и проверка файлов/)).toBeTruthy();
  view.rerender(<ComponentManager open={false} onOpenChange={onOpenChange} />);
  view.rerender(<ComponentManager open onOpenChange={onOpenChange} />);
  expect(screen.getByText(/Загрузка и проверка файлов/)).toBeTruthy();
  finishDownload();
  const select = (await screen.findByRole('button', {
    name: 'Выбрать модель',
  })) as HTMLButtonElement;
  await waitFor(() => expect(select.disabled).toBe(false));
  fireEvent.click(select);
  expect(await screen.findByText('Модель выбрана.')).toBeTruthy();
  expect(invoke).toHaveBeenCalledWith('select_translation_package_cmd', {
    releaseId: 'fixture',
    backend: 'cpu',
  });
});
