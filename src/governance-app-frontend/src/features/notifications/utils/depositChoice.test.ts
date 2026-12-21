import { beforeEach, describe, expect, it, vi } from 'vitest';

import { startDepositChoice } from './depositChoice';

const { storage } = vi.hoisted(() => ({
  storage: {
    value: null as string | null,
    write: vi.fn<(value: string) => void>(),
  },
}));

vi.mock('@utils/storage', () => ({
  getStorageItem: () => storage.value,
  setStorageItem: (_: string, value: string) => storage.write(value),
}));

describe('startDepositChoice', () => {
  beforeEach(() => {
    storage.value = null;
    storage.write.mockImplementation((value) => {
      storage.value = value;
    });
  });

  it('ends an older click of this tab', () => {
    const isFirstLast = startDepositChoice();
    expect(isFirstLast()).toBe(true);

    const isSecondLast = startDepositChoice();
    expect(isFirstLast()).toBe(false);
    expect(isSecondLast()).toBe(true);
  });

  it('ends when another tab writes right after the write of this tab', () => {
    storage.write.mockImplementation(() => {
      storage.value = 'other-tab';
    });

    expect(startDepositChoice()()).toBe(false);
  });

  it('stays the last one when the browser refuses the write', () => {
    storage.value = 'older';
    storage.write.mockImplementation(() => undefined);

    const isLast = startDepositChoice();
    expect(isLast()).toBe(true);
    startDepositChoice();
    expect(isLast()).toBe(false);
  });
});
