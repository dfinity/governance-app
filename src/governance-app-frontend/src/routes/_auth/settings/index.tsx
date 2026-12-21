import { isNullish, nonNullish } from '@dfinity/utils';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { AddressBookCard } from '@features/addressBook/components/AddressBookCard';
import { NotificationsSection } from '@features/notifications/components/NotificationsSection';
import { ReportsSettingsRow } from '@features/reports/components/ReportsSettingsRow';
import { AccountIdCard } from '@features/userAccount/components/AccountIdCard';
import { AdvancedFeaturesCard } from '@features/userAccount/components/AdvancedFeaturesCard';
import { CommandPaletteCard } from '@features/userAccount/components/CommandPaletteCard';
import { FiatCurrencyCard } from '@features/userAccount/components/FiatCurrencyCard';
import { ForecastPeriodCard } from '@features/userAccount/components/ForecastPeriodCard';
import { GovernanceAccessCard } from '@features/userAccount/components/GovernanceAccessCard';
import { HideBalancesCard } from '@features/userAccount/components/HideBalancesCard';
import { LedgerDevicesCard } from '@features/userAccount/components/LedgerDevicesCard';
import { ManageIICard } from '@features/userAccount/components/ManageIICard';
import { PrincipalCard } from '@features/userAccount/components/PrincipalCard';
import { ShortcutsCard } from '@features/userAccount/components/ShortcutsCard';
import { SystemContextCard } from '@features/userAccount/components/SystemContextCard';
import { ThemeCard } from '@features/userAccount/components/ThemeCard';

import { Button } from '@components/button';
import { Card } from '@components/Card';
import { PageHeader } from '@components/PageHeader';
import { SettingsSkeleton } from '@components/skeletons/SettingsSkeleton';
import { BUILD_DATE, GIT_COMMIT } from '@constants/extra';
import { FeatureFlag } from '@constants/featureFlags';
import { useAdvancedFeatures } from '@hooks/useAdvancedFeatures';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { useLogout } from '@hooks/useLogout';
import { useSessionTimeLeft } from '@hooks/useSessionTimeLeft';
import { getSessionTimeLeftForUi } from '@utils/date';
import { isFeatureFlagEnabled } from '@utils/featureFlags';
import { isWebHidSupported } from '@common/ledger/webhid';

import i18n from '@/i18n/config';

type SettingsSearchParams = {
  openAddressBook?: boolean;
  addLedgerDevice?: boolean;
};

const isTrue = (value: unknown) => (value === 'true' || value === true ? true : undefined);

export const Route = createFileRoute('/_auth/settings/')({
  validateSearch: (search: Record<string, unknown>): SettingsSearchParams => ({
    openAddressBook: isTrue(search.openAddressBook),
    addLedgerDevice: isTrue(search.addLedgerDevice),
  }),
  component: Settings,
  pendingComponent: SettingsSkeleton,
  head: () => {
    const title = i18n.t(($) => $.common.head.settings.title);

    return {
      meta: [{ title }],
    };
  },
  staticData: {
    title: 'common.settings',
  },
});

function Settings() {
  const { identity } = useInternetIdentity();
  const { t } = useTranslation();
  const timeLeft = useSessionTimeLeft();
  const navigate = useNavigate({ from: Route.fullPath });
  const { openAddressBook, addLedgerDevice } = Route.useSearch();
  const logout = useLogout('settings');
  const { features } = useAdvancedFeatures();
  const showLedgerDevices = features.ledgerDevice && isWebHidSupported();

  const handleAddressBookOpenChange = (open: boolean) => {
    navigate({ search: open ? { openAddressBook: true } : {}, replace: true });
  };

  const handleAddLedgerDeviceOpenChange = (open: boolean) => {
    navigate({ search: open ? { addLedgerDevice: true } : {}, replace: true });
  };

  if (isNullish(identity)) return null;

  return (
    <div className="flex min-h-full flex-col gap-12">
      <PageHeader
        title={t(($) => $.common.settings)}
        description={t(($) => $.userAccount.settingsDescription)}
      />

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.userAccount.identity)}</h2>
          <p className="text-sm text-muted-foreground">
            {t(($) => $.userAccount.identityDescription)}
          </p>
        </div>
        <Card className="overflow-hidden p-0">
          <div className="flex flex-col divide-y">
            <div className="px-6 py-5">
              <PrincipalCard />
            </div>
            <div className="px-6 py-5">
              <AccountIdCard />
            </div>
            <div className="px-6 py-5">
              <ManageIICard />
            </div>
            {showLedgerDevices && (
              <div className="px-6 py-5">
                <LedgerDevicesCard
                  isAddOpen={!!addLedgerDevice}
                  onAddOpenChange={handleAddLedgerDeviceOpenChange}
                />
              </div>
            )}
          </div>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.addressBook.title)}</h2>
        </div>
        <Card className="overflow-hidden p-0">
          <div className="px-6 py-5">
            <AddressBookCard
              isOpen={!!openAddressBook}
              onOpenChange={handleAddressBookOpenChange}
            />
          </div>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.reports.title)}</h2>
        </div>
        <Card className="overflow-hidden p-0">
          <div className="px-6 py-5">
            <ReportsSettingsRow />
          </div>
        </Card>
      </section>

      {isFeatureFlagEnabled(FeatureFlag.DepositNotifications) && <NotificationsSection />}

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.userAccount.advancedFeatures.title)}</h2>
        </div>
        <Card className="overflow-hidden p-0">
          <AdvancedFeaturesCard />
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.userAccount.governance.title)}</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card className="p-6">
            <GovernanceAccessCard />
          </Card>
          <Card className="p-6">
            <SystemContextCard />
          </Card>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.userAccount.appearance)}</h2>
        </div>
        <Card className="overflow-hidden p-0">
          <div className="flex flex-col divide-y">
            <div className="px-6 py-5">
              <ThemeCard />
            </div>
            <div className="px-6 py-5">
              <FiatCurrencyCard />
            </div>
            <div className="px-6 py-5">
              <HideBalancesCard />
            </div>
            <div className="px-6 py-5">
              <ForecastPeriodCard />
            </div>
            <div className="px-6 py-5">
              <ShortcutsCard />
            </div>
            <div className="px-6 py-5">
              <CommandPaletteCard />
            </div>
          </div>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <div className="space-y-2">
          <h2 className="text-2xl font-normal">{t(($) => $.userAccount.session.title)}</h2>
          {nonNullish(timeLeft) && (
            <p className="text-sm text-muted-foreground">
              {t(($) => $.userAccount.session.timeLeft, getSessionTimeLeftForUi(timeLeft))}
            </p>
          )}
        </div>
        <Button
          variant="outline-destructive"
          size="lg"
          onClick={logout}
          className="w-full self-start sm:w-auto"
          data-testid="logout-btn"
        >
          <LogOut className="mr-2 size-5" />
          {t(($) => $.common.logout)}
        </Button>
      </section>

      <a
        href="https://github.com/dfinity/governance-app/releases"
        target="_blank"
        rel="noopener noreferrer"
        className="mt-auto text-center text-xs text-muted-foreground hover:underline"
      >
        v{BUILD_DATE} ({GIT_COMMIT?.slice(0, 7)})
      </a>
    </div>
  );
}
