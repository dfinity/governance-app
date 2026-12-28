import { nonNullish } from '@dfinity/utils';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAccounts } from '@features/accounts/hooks/useAccounts';
import { useMainAccountMetadata } from '@features/accounts/hooks/useMainAccountMetadata';
import { AccountType, getAccountSigner } from '@features/accounts/types';
import { AnalyticsEvent } from '@features/analytics/events';
import { getAmountRange, getErrorReason } from '@features/analytics/properties';
import { analytics } from '@features/analytics/service';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@components/AlertDialog';
import { buttonVariants } from '@components/button';
import { NavigationBlockerDialog } from '@components/NavigationBlockerDialog';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@components/ResponsiveDialog';
import { DIALOG_RESET_DELAY_MS } from '@constants/extra';
import { useStakingRewards } from '@hooks/useStakingRewards';
import { mapCanisterError } from '@utils/errors';
import { formatPercentage } from '@utils/numbers';
import { isStakingRewardDataReady } from '@utils/staking-rewards';

import { useClaimPendingDeviceStakes } from '../../hooks/useClaimPendingDeviceStakes';
import { useCreateNeuron } from '../../hooks/useCreateNeuron';
import { getDeviceApprovalSteps } from '../../utils/ledgerStake';
import { STAKING_WIZARD_DEFAULT_FORM_STATE } from './constants';
import { StakingWizardAnimatedApyBadge } from './StakingWizardAnimatedApyBadge';
import { StakingWizardStepAmount } from './StakingWizardStepAmount';
import { StakingWizardStepConfiguration } from './StakingWizardStepConfiguration';
import { StakingWizardStepConfirmation } from './StakingWizardStepConfirmation';
import { StakingWizardStepDissolveDelay } from './StakingWizardStepDissolveDelay';
import {
  StakingWizardDissolveDelayPreset,
  StakingWizardFormState,
  StakingWizardInitialState,
  StakingWizardMaturityMode,
  StakingWizardStep,
} from './types';

interface Props {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
}

export function StakingWizardModal({ isOpen, setIsOpen }: Props) {
  const { t } = useTranslation();

  const [showCloseConfirmation, setShowCloseConfirmation] = useState(false);
  const [isCloseConfirmed, setIsCloseConfirmed] = useState(false);
  const [step, setStep] = useState<StakingWizardStep>(StakingWizardStep.Amount);
  const [formState, setFormState] = useState<StakingWizardFormState>(
    STAKING_WIZARD_DEFAULT_FORM_STATE,
  );

  const { data: accountsState } = useAccounts();
  const mainAccountMetadata = useMainAccountMetadata();
  const selectedAccount = accountsState?.accounts.find(
    (a) => a.accountId === formState.selectedAccountId,
  );
  const fromSubAccount =
    selectedAccount?.type === AccountType.Subaccount && nonNullish(selectedAccount.subAccount)
      ? Array.from(selectedAccount.subAccount)
      : undefined;

  // Falls back to main account id, derived synchronously from the identity.
  const selectedAccountId = formState.selectedAccountId ?? mainAccountMetadata.data!.accountId;

  const signer = getAccountSigner(selectedAccount);
  const autoStakeMaturity = formState.maturityMode === StakingWizardMaturityMode.Auto;
  const startDissolving = formState.initialState === StakingWizardInitialState.Dissolving;
  const deviceApprovalSteps =
    signer.kind === 'ledger' ? getDeviceApprovalSteps({ autoStakeMaturity, startDissolving }) : [];

  const createNeuron = useCreateNeuron({
    amount: formState.amount,
    dissolveDelaySeconds: formState.dissolveDelaySeconds,
    autoStakeMaturity,
    startDissolving,
    fromSubAccount,
    selectedAccountId,
    signer,
  });

  // An unclaimed stake from a closed wizard: claim it on open, before a new stake.
  useClaimPendingDeviceStakes(isOpen);

  const contentRef = useRef<HTMLDivElement>(null);

  // Reset scroll position when step changes
  useEffect(() => {
    contentRef.current?.scrollTo(0, 0);
  }, [step]);

  // When user confirms close, close the modal (after state update)
  useEffect(() => {
    if (isCloseConfirmed) {
      setIsOpen(false);
    }
  }, [isCloseConfirmed, setIsOpen]);

  const resetWizardState = useEffectEvent(() => {
    setStep(StakingWizardStep.Amount);
    setFormState(STAKING_WIZARD_DEFAULT_FORM_STATE);
    createNeuron.reset();
    setShowCloseConfirmation(false);
    setIsCloseConfirmed(false);
  });

  // Reset form state around the modal's closed state. The delayed reset on close keeps the
  // close animation from visibly snapping back to step 1, but that timer is cleared if the
  // modal reopens first — so reset on open too, otherwise reopening within
  // DIALOG_RESET_DELAY_MS leaves the wizard stuck on the previous success screen.
  useEffect(() => {
    if (isOpen) {
      resetWizardState();
      return;
    }
    const timer = setTimeout(resetWizardState, DIALOG_RESET_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isOpen]);

  // Check if user has unsaved data (step 2 or 3, not processing)
  const hasUnsavedData =
    step !== StakingWizardStep.Amount &&
    step !== StakingWizardStep.Confirmation &&
    !createNeuron.isPending;

  const handleOpenChange = (toOpen: boolean) => {
    // Block close during processing
    if (createNeuron.isPending && !toOpen) return;

    // If user already confirmed close, just close (skip confirmation logic)
    if (!toOpen && isCloseConfirmed) {
      setIsOpen(false);
      return;
    }

    // If closing and has unsaved data, show confirmation dialog instead
    if (!toOpen && hasUnsavedData && !showCloseConfirmation) {
      setShowCloseConfirmation(true);
      return;
    }

    // If confirmation is showing, block additional close attempts from Drawer
    if (!toOpen && showCloseConfirmation) return;

    setIsOpen(toOpen);
  };

  const handleConfirmClose = () => {
    setShowCloseConfirmation(false);
    setIsCloseConfirmed(true); // This triggers the useEffect to close
  };

  const handleCancelClose = () => {
    setShowCloseConfirmation(false);
  };

  const goBack = () => {
    switch (step) {
      case StakingWizardStep.DissolveDelay:
        setStep(StakingWizardStep.Amount);
        break;
      case StakingWizardStep.Configuration:
        setStep(StakingWizardStep.DissolveDelay);
        break;
    }
  };

  const goNext = () => {
    switch (step) {
      case StakingWizardStep.Amount:
        analytics.event(AnalyticsEvent.StakingSetStakeAmount);
        setStep(StakingWizardStep.DissolveDelay);
        break;
      case StakingWizardStep.DissolveDelay:
        analytics.event(AnalyticsEvent.StakingSetDissolveDelay);
        setStep(StakingWizardStep.Configuration);
        break;
      case StakingWizardStep.Configuration:
        analytics.event(AnalyticsEvent.StakingSetConfiguration);
        setStep(StakingWizardStep.Confirmation);

        createNeuron
          .mutateAsync()
          .then(() => {
            analytics.event(AnalyticsEvent.StakingConfirmation, {
              amount_range: getAmountRange(Number(formState.amount)),
              dissolveDelaySeconds: formState.dissolveDelaySeconds.toString(),
              maturityMode:
                formState.maturityMode === StakingWizardMaturityMode.Auto ? 'auto' : 'liquid',
              initialState:
                formState.initialState === StakingWizardInitialState.Locked
                  ? 'locked'
                  : 'dissolving',
            });
          })
          .catch((error) => {
            analytics.event(AnalyticsEvent.StakingConfirmationError, {
              reason: getErrorReason(error),
            });
          });
        break;
    }
  };

  const updateAmount = (amount: string) => {
    setFormState((prev) => ({ ...prev, amount }));
  };

  const updateDissolveDelay = (dissolveDelaySeconds: StakingWizardDissolveDelayPreset) => {
    setFormState((prev) => ({ ...prev, dissolveDelaySeconds }));
  };

  const updateMaturityMode = (maturityMode: StakingWizardMaturityMode) => {
    setFormState((prev) => ({ ...prev, maturityMode }));
  };

  const updateInitialState = (initialState: StakingWizardInitialState) => {
    setFormState((prev) => ({ ...prev, initialState }));
  };

  const updateSelectedAccountId = (selectedAccountId: string) => {
    setFormState((prev) => ({ ...prev, selectedAccountId }));
  };

  const getStepTitle = (): string => {
    switch (step) {
      case StakingWizardStep.Amount:
        return t(($) => $.stakeWizardModal.steps.amount.title);
      case StakingWizardStep.DissolveDelay:
        return t(($) => $.stakeWizardModal.steps.dissolveDelay.title);
      case StakingWizardStep.Configuration:
        return t(($) => $.stakeWizardModal.steps.configuration.title);
      case StakingWizardStep.Confirmation:
        if (!createNeuron.isPending && !createNeuron.error) {
          return t(($) => $.stakeWizardModal.steps.confirmation.successTitle);
        }
        return t(($) => $.stakeWizardModal.steps.confirmation.title);
    }
  };

  const showBackButton =
    step === StakingWizardStep.DissolveDelay || step === StakingWizardStep.Configuration;
  const showApyPreview =
    step === StakingWizardStep.DissolveDelay || step === StakingWizardStep.Configuration;

  const stakingRewards = useStakingRewards();

  const getCurrentApyValue = (): number => {
    if (!isStakingRewardDataReady(stakingRewards)) {
      return 0;
    }
    const preview = stakingRewards.stakingFlowApyPreview[formState.dissolveDelaySeconds];
    const maturityKey =
      formState.maturityMode === StakingWizardMaturityMode.Auto ? 'autoStake' : 'nonAutoStake';
    const stateKey =
      formState.initialState === StakingWizardInitialState.Locked ? 'locked' : 'dissolving';
    return preview[maturityKey][stateKey];
  };

  const getCurrentApyFormatted = (): string => {
    if (!isStakingRewardDataReady(stakingRewards)) {
      return '~...%';
    }
    return `~${formatPercentage(getCurrentApyValue())}`;
  };

  return (
    <>
      {/* Block navigation during processing */}
      <NavigationBlockerDialog
        isBlocked={createNeuron.isPending}
        description={t(($) => $.stakeWizardModal.confirmNavigation)}
      />
      {/* Block navigation when user has unsaved data (but not if they confirmed close) */}
      <NavigationBlockerDialog
        isBlocked={isOpen && hasUnsavedData && !isCloseConfirmed}
        description={t(($) => $.stakeWizardModal.confirmNavigationUnsaved)}
      />
      {/* Confirmation dialog when closing modal with unsaved data */}
      <AlertDialog open={showCloseConfirmation} onOpenChange={handleCancelClose}>
        <AlertDialogContent data-testid="staking-wizard-close-confirmation">
          <AlertDialogHeader>
            <AlertDialogTitle>{t(($) => $.common.warning)}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(($) => $.stakeWizardModal.confirmNavigationUnsaved)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t(($) => $.common.cancel)}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmClose}
              className={buttonVariants({ variant: 'destructive' })}
              data-testid="staking-wizard-close-confirmation-leave"
            >
              {t(($) => $.common.leave)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ResponsiveDialog
        open={isOpen}
        onOpenChange={handleOpenChange}
        dismissible={!createNeuron.isPending}
      >
        <ResponsiveDialogContent
          className="flex max-h-[90vh] flex-col focus:outline-none"
          showCloseButton={!createNeuron.isPending}
          data-testid="staking-wizard-dialog"
        >
          <ResponsiveDialogHeader className="shrink-0">
            <div className="relative flex items-center justify-center">
              {showBackButton && (
                <button
                  onClick={goBack}
                  className="absolute left-0 rounded-md p-1 hover:bg-muted"
                  aria-label={t(($) => $.common.back)}
                  data-testid="staking-wizard-back-btn"
                >
                  <ArrowLeft className="size-5" />
                </button>
              )}
              <ResponsiveDialogTitle>{getStepTitle()}</ResponsiveDialogTitle>
            </div>
            {showApyPreview && (
              <div className="mt-0 flex justify-center">
                <StakingWizardAnimatedApyBadge value={getCurrentApyValue() * 100} />
              </div>
            )}
          </ResponsiveDialogHeader>

          <div ref={contentRef} className="mt-4 flex-1 overflow-y-auto px-4 pb-4 md:px-0 md:pb-0">
            {step === StakingWizardStep.Amount && (
              <StakingWizardStepAmount
                amount={formState.amount}
                onAmountChange={updateAmount}
                selectedAccountId={formState.selectedAccountId}
                onSelectedAccountIdChange={updateSelectedAccountId}
                onNext={goNext}
              />
            )}

            {step === StakingWizardStep.DissolveDelay && (
              <StakingWizardStepDissolveDelay
                dissolveDelaySeconds={formState.dissolveDelaySeconds}
                onDissolveDelayChange={updateDissolveDelay}
                onNext={goNext}
              />
            )}

            {step === StakingWizardStep.Configuration && (
              <StakingWizardStepConfiguration
                maturityMode={formState.maturityMode}
                initialState={formState.initialState}
                onMaturityModeChange={updateMaturityMode}
                onInitialStateChange={updateInitialState}
                onConfirm={goNext}
                deviceApprovalSteps={deviceApprovalSteps}
              />
            )}

            {step === StakingWizardStep.Confirmation && (
              <StakingWizardStepConfirmation
                formState={{ ...formState, amount: createNeuron.stakedAmount }}
                isProcessing={createNeuron.isPending}
                currentStep={createNeuron.currentStep}
                error={createNeuron.error ? mapCanisterError(createNeuron.error) : null}
                isTransferDone={createNeuron.isTransferDone}
                isTransferUnconfirmed={createNeuron.isTransferUnconfirmed}
                isStakeNotSaved={createNeuron.isStakeNotSaved}
                expectedApy={getCurrentApyFormatted()}
                signer={signer}
                onDone={() => handleOpenChange(false)}
                onRetry={() => createNeuron.mutateAsync()}
              />
            )}
          </div>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
