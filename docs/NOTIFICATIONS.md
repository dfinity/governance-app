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
- On mainnet, the web app signs in with the derivation origin `https://nns.ic0.app`. II reads the
  senders from that origin, so the NNS dapp must serve `/.well-known/ii-notification-senders` with
  `{"senders":["mc7vh-sqaaa-aaaai-q33na-cai"]}`. It must also list `https://nns.icp.net` in its
  `/.well-known/ii-alternative-origins`.
- Locally, the frontend signs in as itself. So the local build (`testnet` feature) of this canister
  serves `/.well-known/ii-notification-senders`. The mainnet build does not serve it.

## Mainnet settings

The Orbit station is the controller on mainnet, so only an Orbit request can set the variables.
`scripts/release-prod` upgrades the wasm only. It does not change the settings.

The native settings of an Orbit external canister (`ConfigureExternalCanister` with
`NativeSettings`) have no `environment_variables` field. A request that calls `update_settings` of
the management canister (`aaaaa-aa`) is the possible path:

```candid
(record {
  canister_id = principal "mc7vh-sqaaa-aaaai-q33na-cai";
  settings = record {
    environment_variables = opt vec {
      record { name = "notification_sender"; value = "rdmx6-jaaaa-aaaaa-aaadq-cai" };
      record { name = "notification_origin"; value = "https://nns.icp.net" };
      record { name = "notification_derivation_origin"; value = "https://nns.ic0.app" };
    };
  };
})
```

Do this before the canister sends notifications. If `notification_origin` or `notification_sender`
is not set, the library drops each new send, and the notification is lost. If II refuses the
sender or the frontend (`NotAuthorizedSender`, `NotListedFrontend`), the library keeps the
notifications in its outbox until the configuration is correct. In both cases,
`get_notification_metrics` reports the `misconfigured` reason.

## Local network

The local network version in [icp.yaml](/icp.yaml) (`v16.0.0-2026-09-25-03-28`) has II
`release-2026-09-18`, which cannot send notifications. Network launcher `v16.1.0-2026-12-11-03-25`
has II `release-2026-12-04` (backend), which can.

## Stable memory

See [stable_memory.rs](/src/governance-app-backend/src/stable_memory.rs). Memory 4 holds the
subscribers. Memory 5 is for the cursor of the ledger scan. Memories 10 to 14 belong to the
library.
