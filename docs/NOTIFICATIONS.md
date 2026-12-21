# Deposit notifications

The backend canister can notify a user when ICP arrives in their account. Internet Identity (II)
delivers each notification to the devices of the user. The canister sends through the
[`identity-notifications`](https://crates.io/crates/identity-notifications) library.

## Configuration

The library reads canister environment variables. It has no init arguments.

| Variable                         | Local and e2e                                       | Mainnet                       |
| -------------------------------- | --------------------------------------------------- | ----------------------------- |
| `notification_sender`            | `rdmx6-jaaaa-aaaaa-aaadq-cai` (the local II)        | `rdmx6-jaaaa-aaaaa-aaadq-cai` |
| `notification_origin`            | `http://mc7vh-sqaaa-aaaai-q33na-cai.localhost:8080` | `https://nns.icp.net`         |
| `notification_derivation_origin` | not set                                             | `https://nns.ic0.app`         |

- [icp.yaml](/icp.yaml) sets the local and e2e values on `icp deploy`.
- II accepts notifications only from the canisters in `/.well-known/ii-notification-senders`. This
  canister serves that file in every build, and the file names only this canister.
- On mainnet, the web app signs in with the derivation origin `https://nns.ic0.app`. II reads each
  `<name>.ic0.app` origin as `<name>.icp.net`, so it gets the file from `https://nns.icp.net`, which
  is this canister. The NNS dapp does not need to serve the file.
- For the same reason, II sees `https://nns.icp.net` and `https://nns.ic0.app` as one application.
  The sends need no entry for `https://nns.icp.net` in `/.well-known/ii-alternative-origins`.

The last two points come from the II source
([`origin.rs`](https://github.com/dfinity/internet-identity/blob/release-2026-12-10/src/internet_identity/src/origin.rs)
and
[`alternative_origins.rs`](https://github.com/dfinity/internet-identity/blob/release-2026-12-10/src/internet_identity/src/alternative_origins.rs),
`release-2026-12-10`). They are not tested live.

## Mainnet settings

Set these variables before you enable sends on mainnet. `scripts/release-prod` upgrades the wasm only.
It does not change the settings.

Only a controller can set the variables. The controllers are the Orbit station and NNS root (see
[DEPLOY.md](/docs/DEPLOY.md#controllers)), and neither can set them directly:

- The native settings of an Orbit external canister have no `environment_variables` field.
- Orbit rejects the management canister as the target of an external call, so it cannot call
  `update_settings` there.
- The canister settings of an NNS proposal have no `environment_variables` field.

Orbit can change the controllers, so use a temporary controller:

1. Create an Orbit request that adds the principal of the operator as a controller. Another team
   member approves it.

   ```bash
   dfx-orbit request canister update-settings mc7vh-sqaaa-aaaai-q33na-cai --add-controller <PRINCIPAL>
   ```

2. Set the variables with the identity of the operator:

   ```bash
   icp canister settings update mc7vh-sqaaa-aaaai-q33na-cai --network ic --identity <IDENTITY> \
     --add-environment-variable notification_sender=rdmx6-jaaaa-aaaaa-aaadq-cai \
     --add-environment-variable notification_origin=https://nns.icp.net \
     --add-environment-variable notification_derivation_origin=https://nns.ic0.app
   ```

3. Create an Orbit request that removes the temporary controller, and get it approved:

   ```bash
   dfx-orbit request canister update-settings mc7vh-sqaaa-aaaai-q33na-cai --remove-controller <PRINCIPAL>
   ```

4. Check that only the two usual controllers are left.

The temporary controller has full control of the canister. Keep the time between steps 1 and 3 short.

If `notification_origin` or `notification_sender` is not set, the ledger scan stops (see
[Ledger scan](#ledger-scan)), and the library drops each new send. If II refuses the sender or the frontend (`NotAuthorizedSender`,
`NotListedFrontend`), the library keeps the notifications in its outbox until the configuration is
correct. In both cases, `get_notification_metrics` reports the `misconfigured` reason.

## Ledger scan

Each minute, the canister reads the new blocks of the ICP ledger
([scan.rs](/src/governance-app-backend/src/deposit_notifications/scan.rs)). It sends a notification
for a block if all these conditions are true:

- The block is a transfer, an ICRC-2 `transfer_from`, or a mint. The sender and the receiver are
  different accounts.
- The receiver is the main account of a subscriber. Other subaccounts do not count.
- The amount is 0.1 ICP or more.
- The block is not older than 24 hours, and not older than the subscription.
- The user got fewer than 5 notifications in the current one-hour window. The scan drops the rest.
  An upgrade of the canister starts new windows.

The cursor is the next block to read. These rules apply to it:

- The first scan sets the cursor to the end of the chain, so it sends nothing about old blocks.
- The cursor moves only past blocks that the scan processed. After a failed call to the ledger or to
  an archive, the next scan tries again from the same block.
- If there is no subscriber, or if `notification_origin` or `notification_sender` is not set, the scan
  makes no call and clears the cursor. When it can send again, it starts at the end of the chain. So
  the canister never sends a backlog, and a deposit before that first scan gives no notification.

One scan reads at most 2,000 blocks. The ledger gets about 12,000 blocks in a day (December 2026).

If a user unsubscribes, the scan sends nothing new. A notification that is already in the outbox of
the library can still arrive.

`get_deposit_notifications_counters` returns the cursor, the time of the last successful scan, and the
number of failed scans. If the canister can send and the last success is more than a few minutes old,
the scan has a problem.

## Local network

The local network version in [icp.yaml](/icp.yaml) (`v16.0.0-2026-09-25-03-28`) has II
`release-2026-09-18`, which cannot send notifications. Network launcher `v16.1.0-2026-12-11-03-25`
has II `release-2026-12-04` (backend), which can.

## Stable memory

See [stable_memory.rs](/src/governance-app-backend/src/stable_memory.rs). Memory 4 holds the
subscribers. Memory 5 holds the state of the ledger scan. Memories 10 to 14 belong to the
library.
