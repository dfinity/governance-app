import { DEPOSIT_NOTIFICATIONS_CHOICE_KEY } from '@constants/extra';
import { getStorageItem, setStorageItem } from '@utils/storage';

// The storage shares the last choice with the other tabs. The variable covers this tab when the
// browser refuses the write.
let lastChoice: string | undefined;

/**
 * Records a click on the deposits switch. The returned function tells whether that click is still
 * the last one in this browser, because a consent request can end long after it.
 */
export const startDepositChoice = (): (() => boolean) => {
  const choice = crypto.randomUUID();
  // Still there when the browser refuses the write.
  const previous = getStorageItem(DEPOSIT_NOTIFICATIONS_CHOICE_KEY);
  lastChoice = choice;
  setStorageItem(DEPOSIT_NOTIFICATIONS_CHOICE_KEY, choice);

  return () => {
    const stored = getStorageItem(DEPOSIT_NOTIFICATIONS_CHOICE_KEY);
    return lastChoice === choice && (stored === choice || stored === previous);
  };
};
