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

If `notification_origin` or `notification_sender` is not set, the library drops each new send, and the
notification is lost. If II refuses the sender or the frontend (`NotAuthorizedSender`,
`NotListedFrontend`), the library keeps the notifications in its outbox until the configuration is
correct. In both cases, `get_notification_metrics` reports the `misconfigured` reason.

## Consent in the web app

The web app hides this behind the `depositNotifications` feature flag, which is off.

Two states must be on before a user gets a notification: the consent in II, and the subscription in
this canister. II shares the consent with the NNS dapp, so the web app never revokes it. To turn the
notifications off, the app only unsubscribes the user.

- **Login:** the app asks for the consent in the same click as the sign-in, one time for each
  browser. The sign-in does not wait for the answer. After `granted`, the app subscribes the user.
- **Settings:** a switch asks for the consent, then subscribes. It shows on if the user is
  subscribed and II does not report a missing consent.

The app keeps these states in `localStorage`:

- `nns-notification-consent-asked`: the user answered the consent question, at login or in Settings.
  The consent is for the whole app, so this state is for all notification types.
- `nns-deposit-notifications-off`: the user turned the deposit notifications off. A new notification
  type gets its own key and its own switch.
- `nns-deposit-notifications-choice`: the ID of the last click on the switch. If the consent answer
  arrives after a newer click, also one in another tab, the app does not use it.

A login asks for the consent only if neither of the first two states is set. This is important,
because II answers `granted` with no screen if it already has the consent and can deliver to the
browser. A second question could thus turn on what the user turned off. The switch always asks, also
after "Not now".

- The states are for the browser, because the account is unknown before the sign-in. A second account
  in the same browser gets no question at login. It uses the switch.
- The states do not go to other browsers. If a user turns the notifications off in one browser, the
  first login in another browser asks for the consent. If II can already deliver there, for example
  because of another app, it answers `granted` with no screen, and the app subscribes the user
  again. To prevent this, the canister must keep the opt-out.
- The switch shows the state of the account, not of the device. In an app on the iOS Home Screen,
  the device gets no notification until the app registers it, which needs a service worker and a
  second tap. The app does not do this yet, so keep the flag off until it does.

## Local network

The local network version in [icp.yaml](/icp.yaml) (`v16.0.0-2026-09-25-03-28`) has II
`release-2026-09-18`, which cannot send notifications. Network launcher `v16.1.0-2026-12-11-03-25`
has II `release-2026-12-04` (backend), which can.

## Stable memory

See [stable_memory.rs](/src/governance-app-backend/src/stable_memory.rs). Memory 4 holds the
subscribers. Memory 5 is for the cursor of the ledger scan. Memories 10 to 14 belong to the
library.
