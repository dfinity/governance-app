import type { NeuronInfo } from '@icp-sdk/canisters/nns';
import { nonNullish } from '@dfinity/utils';
import { useRouter } from '@tanstack/react-router';
import { AlertTriangle, Info } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AccountSelect } from '@features/accounts/components/AccountSelect';
import { useAccountSelection } from '@features/accounts/hooks/useAccountSelection';
import {
  type Account,
  AccountType,
  getAccountSigner,
  isAccountReady,
} from '@features/accounts/types';
import { DeviceAnswerHint } from '@features/ledger/components/DeviceAnswerHint';

import { Alert, AlertDescription } from '@components/Alert';
import { AmountInput } from '@components/AmountInput';
import { Button } from '@components/button';
import { Label } from '@components/Label';
import { Spinner } from '@components/Spinner';
import { E8Sn, ICP_TRANSACTION_FEE } from '@constants/extra';
import { useGovernanceEconomics, useNnsGovernance } from '@hooks/governance';
import { useIcpLedger, useIcpLedgerAccountBalance } from '@hooks/icpLedger';
import { useIcpPrice } from '@hooks/tickers';
import { isDeviceActionCancelled } from '@hooks/useDeviceAction';
import { useInternetIdentity } from '@hooks/useInternetIdentity';
import { bigIntDiv, bigIntMul } from '@utils/bigInt';
import { mapCanisterError } from '@utils/errors';
import { getNeuronStakeAfterFeesE8s } from '@utils/neuron';
import { errorNotification, successNotification } from '@utils/notification';
import { roundToE8sPrecision } from '@utils/numbers';

import { useClaimPendingDeviceStakes } from '../../hooks/useClaimPendingDeviceStakes';
import { topUpKey, useIncreaseStake } from '../../hooks/useIncreaseStake';
import { readPendingDeviceTopUp } from '../../utils/pendingDeviceTopUp';

type Props = {
  neuron: NeuronInfo;
  onSuccess: () => void;
  onProcessingChange: (isProcessing: boolean) => void;
};

export function NeuronDetailIncreaseStakeView({ neuron, onSuccess, onProcessingChange }: Props) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const { selectedAccountId, setSelectedAccountId, resolvedAccountId, accountPickerEnabled } =
    useAccountSelection();
  const [selectedAccount, setSelectedAccount] = useState<Account | undefined>();
  const [validationError, setValidationError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  // False after the view unmounts, for example when the user leaves during the balance check.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { icpPrice, formatFiat } = useIcpPrice();

  // Default balance from main account ledger (used when the account picker is off)
  const { data: balanceValue } = useIcpLedgerAccountBalance();
  const defaultBalance = nonNullish(balanceValue?.response)
    ? bigIntDiv(balanceValue.response, E8Sn)
    : 0;

  const accountBalance =
    nonNullish(selectedAccount) && isAccountReady(selectedAccount)
      ? bigIntDiv(selectedAccount.balanceE8s, E8Sn)
      : null;

  const balance =
    accountPickerEnabled && nonNullish(accountBalance) ? accountBalance : defaultBalance;
  const availableBalance = Math.max(0, roundToE8sPrecision(balance - ICP_TRANSACTION_FEE));
  const currentStake = bigIntDiv(getNeuronStakeAfterFeesE8s(neuron), E8Sn);

  const accountIdentifier = neuron.fullNeuron?.accountIdentifier;
  const { identity } = useInternetIdentity();
  // Governance adds less than the minimum stake only on a refresh by the controller.
  const sessionIsController =
    nonNullish(identity) && neuron.fullNeuron?.controller === identity.getPrincipal().toText();
  const minimumStakeE8s = useGovernanceEconomics().data?.response?.neuronMinimumStake;
  const { canister: ledgerCanister } = useIcpLedger();
  const { canister: governanceCanister } = useNnsGovernance();
  const [isChecking, setIsChecking] = useState(false);

  // The refresh of another caller works only when the neuron account holds at least the minimum
  // stake above the stake, so ICP that an earlier top-up left there counts too. Reads the balance
  // before the stake, as governance does, so a refresh between the reads can only raise the
  // result. `undefined` when either read fails.
  const readRequiredTopUpE8s = async (): Promise<bigint | undefined> => {
    if (minimumStakeE8s === undefined || !ledgerCanister || !governanceCanister) return undefined;
    if (!accountIdentifier) return undefined;
    try {
      const balanceE8s = await ledgerCanister.accountBalance({
        accountIdentifier,
        certified: true,
      });
      const freshNeuron = await governanceCanister.getNeuron({
        neuronId: neuron.neuronId,
        certified: true,
      });
      const stakeE8s = freshNeuron?.fullNeuron?.cachedNeuronStake;
      if (stakeE8s === undefined) return undefined;
      return stakeE8s + minimumStakeE8s - balanceE8s;
    } catch {
      return undefined;
    }
  };

  const { mutateAsync, isPending, variables } = useIncreaseStake();
  // A top-up whose refresh failed in an earlier view: refresh it now, no balance needed.
  useClaimPendingDeviceStakes();

  const handleAccountChange = (accountId: string) => {
    setSelectedAccountId(accountId);
    setAmount('');
    setValidationError(null);
  };

  const handleAmountChange = (value: string) => {
    setAmount(value);
    setValidationError(null);
  };

  const handleMaxSelect = (value: string) => {
    setAmount(value);
    inputRef?.current?.focus();
    setValidationError(null);
  };

  const handleConfirm = async () => {
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setValidationError(t(($) => $.neuronDetailModal.increaseStake.errors.amountTooLow));
      return;
    }

    if (!accountIdentifier) {
      setValidationError(t(($) => $.neuronDetailModal.increaseStake.errors.failed));
      return;
    }

    const signer = getAccountSigner(selectedAccount);
    const fromSubAccount =
      selectedAccount?.type === AccountType.Subaccount && nonNullish(selectedAccount.subAccount)
        ? Array.from(selectedAccount.subAccount)
        : undefined;
    const sender = signer.kind === 'ledger' ? signer.principal : identity?.getPrincipal().toText();
    // Read before the checks: a recovery pass can clear the record during the minimum check.
    // A larger amount has no exact e8s value, and no attempt can exist for it.
    const canHaveAttempt = numericAmount <= Number.MAX_SAFE_INTEGER;
    const pendingTopUp =
      sender && canHaveAttempt
        ? readPendingDeviceTopUp(
            topUpKey({ sender, fromSubAccount, accountIdentifier, amount: numericAmount }),
          )
        : undefined;

    // The earlier attempt can already have taken the ICP. If not, the ledger checks the balance.
    if (!pendingTopUp && numericAmount > availableBalance) {
      setValidationError(t(($) => $.neuronDetailModal.increaseStake.errors.insufficientBalance));
      return;
    }

    // A retry of a landed transfer sends no new ICP, so it needs no minimum check.
    if (!sessionIsController && !pendingTopUp?.transferred) {
      // Locks the form and the view while the reads run.
      const startHref = router.state.location.href;
      setIsChecking(true);
      onProcessingChange(true);
      let requiredE8s: bigint | undefined;
      try {
        requiredE8s = await readRequiredTopUpE8s();
      } finally {
        setIsChecking(false);
        onProcessingChange(false);
      }
      // The user chose Leave: the form can still be mounted for the exit animation.
      if (!mountedRef.current || router.state.location.href !== startHref) return;
      if (requiredE8s === undefined) {
        setValidationError(t(($) => $.neuronDetailModal.increaseStake.errors.failed));
        return;
      }
      if (bigIntMul(E8Sn, numericAmount) < requiredE8s) {
        setValidationError(
          t(($) => $.neuronDetailModal.increaseStake.errors.amountBelowMinimum, {
            min: bigIntDiv(requiredE8s, E8Sn),
          }),
        );
        return;
      }
    }

    onProcessingChange(true);

    try {
      const { alreadySent } = await mutateAsync({
        neuronId: neuron.neuronId,
        accountIdentifier,
        amount: numericAmount,
        fromSubAccount,
        selectedAccountId: resolvedAccountId,
        signer,
        sessionIsController,
        pendingTopUp,
      });

      successNotification({
        description: alreadySent
          ? t(($) => $.neuronDetailModal.increaseStake.alreadySent, { amount })
          : t(($) => $.neuronDetailModal.increaseStake.success, { amount }),
      });

      // The parent defers the actual navigation until the blocker has been released.
      onSuccess();
    } catch (err) {
      // A cancel of the device approval dialog is the user's choice, not an error.
      if (isDeviceActionCancelled(err)) return;
      errorNotification({
        description: mapCanisterError(err as Error),
      });
    } finally {
      onProcessingChange(false);
    }
  };

  const numericAmount = Number(amount);
  const approxFiat =
    nonNullish(icpPrice) && numericAmount > 0
      ? t(($) => $.account.approxFiat, { value: formatFiat(numericAmount * icpPrice) })
      : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPending && !isChecking) {
      handleConfirm();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {accountPickerEnabled && (
        <div className="space-y-1">
          <Label htmlFor="increase-stake-from-account">
            {t(($) => $.neuronDetailModal.increaseStake.fromAccount)}
          </Label>
          <AccountSelect
            id="increase-stake-from-account"
            value={selectedAccountId}
            onChange={handleAccountChange}
            onAccountChange={setSelectedAccount}
            disabled={isPending || isChecking}
            data-testid="increase-stake-account-select"
          />
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor="increase-amount">
          {t(($) => $.neuronDetailModal.increaseStake.amountLabel)}
        </Label>
        <AmountInput
          id="increase-amount"
          ref={inputRef}
          value={amount}
          onChange={handleAmountChange}
          maxAmount={availableBalance}
          onMaxSelect={handleMaxSelect}
          disabled={isPending || isChecking}
          error={!!validationError}
          approxFiatLabel={approxFiat}
          availableLabel={t(($) => $.neuronDetailModal.increaseStake.currentAndAvailable, {
            current: currentStake.toString(),
            available: availableBalance.toString(),
          })}
          availableLabelTestId="increase-stake-current-stake"
          data-testid="increase-stake-amount-input"
        />
      </div>

      {validationError && (
        <Alert variant="warning" data-testid="increase-stake-error">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{validationError}</AlertDescription>
        </Alert>
      )}

      <Alert className="border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/50 dark:bg-blue-900/20 dark:text-blue-200 [&>svg]:text-blue-600 dark:[&>svg]:text-blue-400">
        <Info className="h-4 w-4" />
        <AlertDescription className="text-blue-700 dark:text-blue-300">
          {t(($) => $.neuronDetailModal.increaseStake.info)}
        </AlertDescription>
      </Alert>

      <Button
        type="submit"
        size="xl"
        className="w-full"
        disabled={isPending || isChecking}
        data-testid="increase-stake-confirm-btn"
      >
        {isPending ? (
          <>
            <Spinner className="mr-2" />
            {t(($) => $.neuronDetailModal.increaseStake.confirming)}
          </>
        ) : (
          t(($) => $.neuronDetailModal.increaseStake.confirm)
        )}
      </Button>
      {/* The signer of the submitted top-up: the picker can change while the device still asks. */}
      <DeviceAnswerHint
        signer={isPending ? variables?.signer : undefined}
        className="mt-3 text-center"
      />
    </form>
  );
}
