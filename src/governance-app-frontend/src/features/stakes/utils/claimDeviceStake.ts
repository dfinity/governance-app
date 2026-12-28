import { type NnsGovernanceCanister, UnrecognizedTypeError } from '@icp-sdk/canisters/nns';
import type { Principal } from '@icp-sdk/core/principal';

import { refusedRefreshNeuronId } from '@utils/errors/governance';
import { getAnonymousNnsGovernanceCanister } from '@common/canisters';

// `GovernanceError.error_type` of an empty stake sub-account: `ErrorType::InsufficientFunds`
// in the governance proto (`rs/nns/governance/proto/ic_nns_governance/pb/v1/governance.proto`).
const INSUFFICIENT_FUNDS_ERROR_TYPE = 14;

// The SDK reports a governance error answer as `UnrecognizedTypeError` with the response
// JSON in the message.
const isInsufficientFunds = (error: unknown): boolean =>
  error instanceof UnrecognizedTypeError &&
  new RegExp(`"error_type":\\s*${INSUFFICIENT_FUNDS_ERROR_TYPE}\\b`).test(error.message);

/**
 * Claims the neuron of a stake sub-account, with the anonymous governance canister by default. A
 * Ledger device cannot sign `claim_or_refresh`, and the claim needs no signer.
 *
 * Returns `undefined` when the sub-account holds no stake. A claim of a neuron that already exists
 * is a refresh, which governance refuses for an anonymous caller when no new minimum stake landed;
 * the refusal names the neuron, so the claim returns its id. Every other failure throws, a
 * governance error included: the sub-account may still hold the ICP.
 */
export const claimDeviceStake = async ({
  controller,
  memo,
  canister,
}: {
  controller: Principal;
  memo: bigint;
  canister?: NnsGovernanceCanister;
}): Promise<bigint | undefined> => {
  const governance = canister ?? (await getAnonymousNnsGovernanceCanister());

  try {
    return await governance.claimOrRefreshNeuronFromAccount({ controller, memo });
  } catch (error: unknown) {
    if (isInsufficientFunds(error)) return undefined;
    const neuronId = refusedRefreshNeuronId(error);
    if (neuronId !== undefined) return neuronId;
    throw error;
  }
};
