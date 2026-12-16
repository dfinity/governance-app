import {
  CouldNotClaimNeuronError,
  GovernanceError,
  InsufficientAmountError,
  UnrecognizedTypeError,
  UnsupportedValueError,
} from '@icp-sdk/canisters/nns';
import { t } from 'i18next';

// `ErrorType::NeuronAlreadyVoted` in the NNS Governance canister.
const NEURON_ALREADY_VOTED_ERROR_TYPE = 19;

/**
 * Checks for the error of a vote from a neuron with a ballot already cast on the proposal.
 */
export const isNeuronAlreadyVotedError = (error: unknown): boolean =>
  error instanceof GovernanceError && error.detail.error_type === NEURON_ALREADY_VOTED_ERROR_TYPE;

// `ErrorType::PreconditionFailed` in the NNS Governance canister.
const PRECONDITION_FAILED_ERROR_TYPE = 11;

// The governance message of a refused refresh names the minimum stake of the network.
const REFRESH_BELOW_MINIMUM_MESSAGE =
  /Only the controller can refresh neuron (\d+) unless[^"]*?minimum stake \((\d+) e8s\)/;

const refusedRefreshMatch = (error: unknown): RegExpExecArray | undefined => {
  if (!(error instanceof UnrecognizedTypeError)) return undefined;
  if (!new RegExp(`"error_type":\\s*${PRECONDITION_FAILED_ERROR_TYPE}\\b`).test(error.message)) {
    return undefined;
  }
  return REFRESH_BELOW_MINIMUM_MESSAGE.exec(error.message) ?? undefined;
};

/**
 * Returns the id of the neuron from the error of a refused refresh. A claim by memo that governance
 * refuses this way names a neuron that already exists.
 */
export const refusedRefreshNeuronId = (error: unknown): bigint | undefined => {
  const match = refusedRefreshMatch(error);
  return match ? BigInt(match[1]) : undefined;
};

/**
 * Returns the minimum stake in e8s from the error of a `claim_or_refresh` by a caller that is not
 * the controller, when the neuron account holds less than that minimum above the stake. The SDK
 * reports the governance answer as `UnrecognizedTypeError` with the response JSON in the message.
 */
const refusedRefreshMinimumE8s = (error: unknown): bigint | undefined => {
  const match = refusedRefreshMatch(error);
  return match ? BigInt(match[2]) : undefined;
};

/**
 * Checks for a refresh that governance refused because the caller is not the controller and the
 * neuron account holds less than the minimum stake above the stake.
 */
export const isRefreshBelowMinimumError = (error: unknown): boolean =>
  refusedRefreshMinimumE8s(error) !== undefined;

/**
 * Checks if a refused refresh shows that a landed top-up of `amountE8s` is already in the stake.
 * The account holds less than the minimum stake above the stake, so a transfer of at least that
 * minimum cannot be outside it.
 */
export const isTopUpInStakeError = (error: unknown, amountE8s: bigint): boolean => {
  const minimumE8s = refusedRefreshMinimumE8s(error);
  return minimumE8s !== undefined && amountE8s >= minimumE8s;
};

/**
 * Maps NNS Governance canister errors to user-friendly i18n messages.
 */
export const mapGovernanceCanisterError = (error: Error): string | undefined => {
  if (error instanceof CouldNotClaimNeuronError) {
    return t(($) => $.errors.nnsGovernanceErrors.CouldNotClaimNeuronError);
  }

  if (error instanceof InsufficientAmountError) {
    return t(($) => $.errors.nnsGovernanceErrors.InsufficientAmountError);
  }

  if (error instanceof UnrecognizedTypeError) {
    return t(($) => $.errors.nnsGovernanceErrors.UnrecognizedTypeError);
  }

  if (error instanceof GovernanceError) {
    return t(($) => $.errors.nnsGovernanceErrors.GovernanceError);
  }

  if (error instanceof UnsupportedValueError) {
    return t(($) => $.errors.nnsGovernanceErrors.UnsupportedValueError);
  }

  return undefined;
};
