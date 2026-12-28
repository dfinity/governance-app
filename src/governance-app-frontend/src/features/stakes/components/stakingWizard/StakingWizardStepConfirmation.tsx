import { AlertTriangle } from 'lucide-react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';

import { DeviceAnswerHint } from '@features/ledger/components/DeviceAnswerHint';

import { Alert, AlertDescription } from '@components/Alert';
import { AnimatedCheckmark } from '@components/AnimatedCheckmark';
import { Button } from '@components/button';
import { ProcessingSpinner } from '@components/ProcessingSpinner';
import type { Signer } from '@common/ledger/signer';

import { STAKING_WIZARD_DISSOLVE_DELAY_OPTIONS } from './constants';
import { StakingWizardCreateNeuronStep, StakingWizardFormState } from './types';

interface Props {
  formState: StakingWizardFormState;
  isProcessing: boolean;
  currentStep: StakingWizardCreateNeuronStep;
  error: string | null;
  /** The device transfer went through and the claim failed. The retry claims, no second transfer. */
  isTransferDone?: boolean;
  /** The transfer may have gone through. `error` tells the user, and the retry does not pay twice. */
  isTransferUnconfirmed?: boolean;
  /** The browser could not save the attempt, so no ICP was sent. `error` tells the user what to do. */
  isStakeNotSaved?: boolean;
  expectedApy: string;
  /** Who signs the steps. For a Ledger device signer, the processing screen shows the device hint. */
  signer?: Signer;
  onDone: () => void;
  onRetry: () => void;
}

export function StakingWizardStepConfirmation({
  formState,
  isProcessing,
  currentStep,
  error,
  isTransferDone = false,
  isTransferUnconfirmed = false,
  isStakeNotSaved = false,
  expectedApy,
  signer,
  onDone,
  onRetry,
}: Props) {
  const { t } = useTranslation();

  const getStepLabel = (step: StakingWizardCreateNeuronStep): string => {
    switch (step) {
      case StakingWizardCreateNeuronStep.CreateNeuron:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.createNeuron);
      case StakingWizardCreateNeuronStep.AddHotkey:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.addHotkey);
      case StakingWizardCreateNeuronStep.SetDissolveDelay:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.setDissolveDelay);
      case StakingWizardCreateNeuronStep.SetAutoStakeMaturity:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.setAutoStake);
      case StakingWizardCreateNeuronStep.StartDissolving:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.startDissolving);
      case StakingWizardCreateNeuronStep.SetFollowing:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.setFollowing);
      case StakingWizardCreateNeuronStep.Done:
        return t(($) => $.stakeWizardModal.steps.confirmation.processing.steps.refreshingData);
      default:
        return '';
    }
  };

  if (isProcessing) {
    return (
      <div
        className="flex flex-col items-center gap-6 text-center"
        data-testid="staking-wizard-processing"
      >
        <ProcessingSpinner />
        <div>
          <p className="mb-3 text-lg font-semibold">
            {t(($) => $.stakeWizardModal.steps.confirmation.processing.title)}
          </p>
          <span className="rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground">
            {getStepLabel(currentStep)}
          </span>
          <DeviceAnswerHint signer={signer} className="mt-3" />
        </div>
        <p className="text-sm text-muted-foreground">
          {t(($) => $.stakeWizardModal.steps.confirmation.processing.warning)}
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="flex flex-col items-center gap-6 text-center"
        data-testid="staking-wizard-error"
      >
        <div className="flex size-20 items-center justify-center rounded-full bg-destructive/10">
          <AnimatedErrorIcon />
        </div>
        <div>
          <h3 className="mb-3 text-2xl font-normal">
            {t(($) => $.stakeWizardModal.steps.confirmation.error.title)}
          </h3>
          <span className="rounded-md bg-orange-100/50 px-3 py-1.5 text-sm text-orange-600 dark:bg-orange-900/30 dark:text-orange-400">
            {t(($) => $.stakeWizardModal.steps.confirmation.error.failedAt, {
              step: getStepLabel(currentStep),
            })}
          </span>
        </div>
        {isTransferDone && (
          <Alert variant="warning" className="text-left" data-testid="staking-wizard-transfer-done">
            <AlertTriangle />
            <AlertDescription>
              {t(($) => $.stakeWizardModal.steps.confirmation.error.transferDone)}
            </AlertDescription>
            <AlertDescription className="font-mono text-[11px] wrap-anywhere opacity-85">
              {error}
            </AlertDescription>
          </Alert>
        )}
        {isTransferUnconfirmed && (
          <Alert
            variant="warning"
            className="text-left"
            data-testid="staking-wizard-transfer-unconfirmed"
          >
            <AlertTriangle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {isStakeNotSaved && (
          <Alert variant="warning" className="text-left" data-testid="staking-wizard-not-saved">
            <AlertTriangle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button
          onClick={onRetry}
          size="xl"
          className="w-full uppercase"
          data-testid="staking-wizard-retry-btn"
        >
          {t(($) => $.stakeWizardModal.steps.confirmation.error.retry)}
        </Button>
      </div>
    );
  }

  // Success state
  const dissolveDelayOption = STAKING_WIZARD_DISSOLVE_DELAY_OPTIONS.find(
    (opt) => opt.value === formState.dissolveDelaySeconds,
  );
  const dissolveDelayLabel = dissolveDelayOption
    ? t(($) => $.stakeWizardModal.steps.dissolveDelay.presets[dissolveDelayOption.labelKey])
    : '';

  return (
    <div
      className="flex flex-col items-center gap-6 text-center"
      data-testid="staking-wizard-success"
    >
      <motion.div
        className="flex size-20 items-center justify-center rounded-full bg-green-600/10"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.3 }}
      >
        <AnimatedCheckmark />
      </motion.div>
      <h3 className="text-2xl font-normal">
        {t(($) => $.stakeWizardModal.steps.confirmation.success.title)}
      </h3>

      <div className="w-full space-y-3 rounded-lg bg-muted p-4">
        <div className="flex justify-between border-b border-border/90 pb-2 dark:border-gray-200/10">
          <span className="text-muted-foreground">
            {t(($) => $.stakeWizardModal.steps.confirmation.success.amountStaked)}
          </span>
          <span className="font-semibold">
            {formState.amount} {t(($) => $.common.icp)}
          </span>
        </div>
        <div className="flex justify-between border-b border-border/90 pb-2 dark:border-gray-200/10">
          <span className="text-muted-foreground">
            {t(($) => $.stakeWizardModal.steps.confirmation.success.dissolveDelay)}
          </span>
          <span className="font-semibold">{dissolveDelayLabel}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">
            {t(($) => $.stakeWizardModal.steps.confirmation.success.expectedApy)}
          </span>
          <span className="font-semibold text-green-600 dark:text-green-400">{expectedApy}</span>
        </div>
      </div>

      <Button
        onClick={onDone}
        size="xl"
        className="w-full uppercase"
        data-testid="staking-wizard-done-btn"
      >
        {t(($) => $.stakeWizardModal.steps.confirmation.success.done)}
      </Button>
    </div>
  );
}

function AnimatedErrorIcon() {
  return (
    <motion.div
      initial={{ scale: 0.8, rotate: 0 }}
      animate={{ scale: 1, rotate: [0, -5, 5, -5, 5, 0] }}
      transition={{ duration: 0.5, ease: 'easeOut' }}
    >
      <AlertTriangle className="size-12 text-destructive" />
    </motion.div>
  );
}
