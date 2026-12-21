import type { DepositNotificationsStatus } from '@declarations/governance-app-backend/backend.did';

import { errorMessage } from '@utils/error';
import { QUERY_KEYS } from '@utils/query';
import { getGovernanceAppActor } from '@common/canisters';

import type { CertifiedQuery } from './certified';

const getDepositNotificationsStatus = async (
  certified: boolean,
): Promise<DepositNotificationsStatus> => {
  const actor = await getGovernanceAppActor({ certified });
  const response = await actor.get_deposit_notifications_status();
  if ('Ok' in response) return response.Ok;

  throw errorMessage('depositNotificationsQuery', 'failed to get the notification status');
};

export const depositNotificationsQuery = (
  principal: string | undefined,
): CertifiedQuery<DepositNotificationsStatus> => ({
  queryKey: [QUERY_KEYS.GOVERNANCE_APP_BACKEND.DEPOSIT_NOTIFICATIONS, principal],
  queryFn: () => getDepositNotificationsStatus(false),
  updateFn: () => getDepositNotificationsStatus(true),
});
