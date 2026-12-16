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

/**
 * Checks for the error of a `claim_or_refresh` from a caller that is not the controller, when the
 * neuron account holds less than the minimum stake (1 ICP) above the stake. The SDK reports the
 * governance answer as `UnrecognizedTypeError` with the response JSON in the message.
 */
export const isRefreshBelowMinimumError = (error: unknown): boolean =>
  error instanceof UnrecognizedTypeError &&
  new RegExp(`"error_type":\\s*${PRECONDITION_FAILED_ERROR_TYPE}\\b`).test(error.message);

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
