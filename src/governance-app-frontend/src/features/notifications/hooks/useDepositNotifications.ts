import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { useQueryThenUpdateCall } from '@hooks/useQueryThenUpdateCall';
import { depositNotificationsQuery } from '@common/queries/notifications';

/** Whether the backend sends the deposit notifications of the signed-in user. */
export const useDepositNotifications = () => {
  const { identity } = useInternetIdentity();

  return useQueryThenUpdateCall({
    ...depositNotificationsQuery(identity?.getPrincipal().toText()),
    options: { enabled: !!identity },
  });
};
