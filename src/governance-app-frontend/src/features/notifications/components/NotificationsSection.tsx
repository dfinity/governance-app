import { useTranslation } from 'react-i18next';

import { Card } from '@components/Card';

import { useNotificationConsent } from '../hooks/useNotificationConsent';
import { DepositNotificationsRow } from './DepositNotificationsRow';

/** One row for each type of notification. The consent in Internet Identity covers all of them. */
export const NotificationsSection = () => {
  const { t } = useTranslation();
  const consent = useNotificationConsent();

  if (consent.data === 'unsupported') return null;

  return (
    <section className="flex flex-col gap-4">
      <div className="space-y-2">
        <h2 className="text-2xl font-normal">{t(($) => $.notifications.title)}</h2>
      </div>
      <Card className="overflow-hidden p-0">
        <div className="flex flex-col divide-y">
          <div className="px-6 py-5">
            <DepositNotificationsRow />
          </div>
        </div>
      </Card>
    </section>
  );
};
