//! The users who want a notification on their devices when ICP arrives in their account.
//!
//! Internet Identity delivers the notifications. The user gives consent there, in the frontend.
//! This store only records who asked this canister for deposit notifications. To unsubscribe
//! does not revoke the consent in Internet Identity.
//!
//! `scan` reads the ICP ledger and sends the notifications.

mod deposit;
mod ledger_client;
mod outbox;
mod rate_limit;
mod scan;

pub use scan::init_scan_timer;

use candid::{CandidType, Principal};
use ic_ledger_types::{AccountIdentifier, DEFAULT_SUBACCOUNT};
use ic_stable_structures::StableBTreeMap;
use serde::Deserialize;
use std::cell::RefCell;
use std::collections::BTreeMap;

use crate::stable_memory::{get_memory, Memory, DEPOSIT_NOTIFICATION_SUBSCRIBERS_MEMORY_ID};

/// The maximum number of subscribers. Each subscriber costs one entry in stable memory and
/// one entry in the account index on the heap.
pub const MAX_SUBSCRIBERS: u64 = 100_000;

#[derive(CandidType, Clone, Debug, Deserialize, Eq, PartialEq)]
pub struct DepositNotificationsStatus {
    /// When the caller subscribed, in Unix seconds. `None` if the caller is not subscribed.
    pub subscribed_at_seconds: Option<u64>,
}

#[derive(CandidType, Clone, Debug, Deserialize, Eq, PartialEq)]
pub enum SubscribeDepositNotificationsResponse {
    Ok(DepositNotificationsStatus),
    AnonymousNotAllowed,
    TooManySubscribers { limit: u64 },
}

#[derive(CandidType, Clone, Debug, Deserialize, Eq, PartialEq)]
pub enum UnsubscribeDepositNotificationsResponse {
    Ok,
    AnonymousNotAllowed,
}

#[derive(CandidType, Clone, Debug, Deserialize, Eq, PartialEq)]
pub enum GetDepositNotificationsStatusResponse {
    Ok(DepositNotificationsStatus),
    AnonymousNotAllowed,
}

/// Counters with no principals in them, so that anyone can check the health of the feature.
#[derive(CandidType, Clone, Debug, Deserialize, Eq, PartialEq)]
pub struct DepositNotificationsCounters {
    pub subscriber_count: u64,
    /// The next ledger block that the scan reads. `None` until the scan runs, and while nobody
    /// can get a notification.
    pub scan_cursor: Option<u64>,
    /// When the last scan succeeded, in Unix seconds. `None` until a scan succeeds.
    pub last_scan_success_seconds: Option<u64>,
    /// The number of scans that failed since the canister was installed.
    pub scan_failure_count: u64,
}

thread_local! {
    /// The subscribers, with the time they subscribed in Unix seconds.
    static SUBSCRIBERS: RefCell<StableBTreeMap<Principal, u64, Memory>> =
        RefCell::new(StableBTreeMap::init(get_memory(DEPOSIT_NOTIFICATION_SUBSCRIBERS_MEMORY_ID)));

    /// The main account of each subscriber. An account is a hash, so it does not give the
    /// principal. `None` until the first search after an install or an upgrade.
    static SUBSCRIBERS_BY_ACCOUNT: RefCell<Option<BTreeMap<AccountIdentifier, Principal>>> =
        const { RefCell::new(None) };
}

fn main_account(principal: &Principal) -> AccountIdentifier {
    AccountIdentifier::new(principal, &DEFAULT_SUBACCOUNT)
}

/// Subscribes `caller`. A second call keeps the first subscribe time.
pub fn subscribe(caller: Principal, now_seconds: u64) -> SubscribeDepositNotificationsResponse {
    subscribe_with_limit(caller, now_seconds, MAX_SUBSCRIBERS)
}

fn subscribe_with_limit(
    caller: Principal,
    now_seconds: u64,
    limit: u64,
) -> SubscribeDepositNotificationsResponse {
    if caller == Principal::anonymous() {
        return SubscribeDepositNotificationsResponse::AnonymousNotAllowed;
    }
    SUBSCRIBERS.with_borrow_mut(|subscribers| {
        if let Some(subscribed_at_seconds) = subscribers.get(&caller) {
            return SubscribeDepositNotificationsResponse::Ok(DepositNotificationsStatus {
                subscribed_at_seconds: Some(subscribed_at_seconds),
            });
        }
        if subscribers.len() >= limit {
            return SubscribeDepositNotificationsResponse::TooManySubscribers { limit };
        }
        subscribers.insert(caller, now_seconds);
        update_account_index(|index| {
            index.insert(main_account(&caller), caller);
        });
        SubscribeDepositNotificationsResponse::Ok(DepositNotificationsStatus {
            subscribed_at_seconds: Some(now_seconds),
        })
    })
}

/// Unsubscribes `caller`. It is not an error if `caller` is not subscribed.
pub fn unsubscribe(caller: Principal) -> UnsubscribeDepositNotificationsResponse {
    if caller == Principal::anonymous() {
        return UnsubscribeDepositNotificationsResponse::AnonymousNotAllowed;
    }
    SUBSCRIBERS.with_borrow_mut(|subscribers| subscribers.remove(&caller));
    update_account_index(|index| {
        index.remove(&main_account(&caller));
    });
    UnsubscribeDepositNotificationsResponse::Ok
}

pub fn status(caller: Principal) -> GetDepositNotificationsStatusResponse {
    if caller == Principal::anonymous() {
        return GetDepositNotificationsStatusResponse::AnonymousNotAllowed;
    }
    GetDepositNotificationsStatusResponse::Ok(DepositNotificationsStatus {
        subscribed_at_seconds: SUBSCRIBERS.with_borrow(|subscribers| subscribers.get(&caller)),
    })
}

struct Subscriber {
    principal: Principal,
    subscribed_at_seconds: u64,
}

fn has_subscribers() -> bool {
    SUBSCRIBERS.with_borrow(|subscribers| !subscribers.is_empty())
}

/// Returns the subscriber with the main account `account`.
fn find_subscriber(account: &AccountIdentifier) -> Option<Subscriber> {
    let principal = SUBSCRIBERS_BY_ACCOUNT.with_borrow_mut(|index| {
        index
            .get_or_insert_with(build_account_index)
            .get(account)
            .copied()
    })?;
    SUBSCRIBERS
        .with_borrow(|subscribers| subscribers.get(&principal))
        .map(|subscribed_at_seconds| Subscriber {
            principal,
            subscribed_at_seconds,
        })
}

fn build_account_index() -> BTreeMap<AccountIdentifier, Principal> {
    SUBSCRIBERS.with_borrow(|subscribers| {
        subscribers
            .keys()
            .map(|principal| (main_account(&principal), principal))
            .collect()
    })
}

/// Changes the account index, if it exists.
fn update_account_index(update: impl FnOnce(&mut BTreeMap<AccountIdentifier, Principal>)) {
    SUBSCRIBERS_BY_ACCOUNT.with_borrow_mut(|index| index.as_mut().map(update));
}

pub fn counters() -> DepositNotificationsCounters {
    let scan = scan::state();
    DepositNotificationsCounters {
        subscriber_count: SUBSCRIBERS.with_borrow(|subscribers| subscribers.len()),
        scan_cursor: scan.cursor,
        last_scan_success_seconds: scan.last_success_seconds,
        scan_failure_count: scan.failure_count,
    }
}

/// Rejects a caller that is not a controller of this canister. The controller-only methods hold
/// user principals and user data.
pub fn require_controller(
    caller: Principal,
    is_controller: impl FnOnce(&Principal) -> bool,
) -> Result<(), String> {
    if is_controller(&caller) {
        Ok(())
    } else {
        Err("Only a controller of this canister can call this method.".to_string())
    }
}

#[cfg(test)]
fn clear() {
    SUBSCRIBERS.with_borrow_mut(|subscribers| subscribers.clear_new());
    SUBSCRIBERS_BY_ACCOUNT.set(None);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(n: u64) -> Principal {
        let mut bytes = n.to_be_bytes().to_vec();
        bytes.push(0x01);
        Principal::from_slice(&bytes)
    }

    fn subscribed_at(caller: Principal) -> Option<u64> {
        match status(caller) {
            GetDepositNotificationsStatusResponse::Ok(status) => status.subscribed_at_seconds,
            other => panic!("unexpected status: {other:?}"),
        }
    }

    #[test]
    fn anonymous_is_rejected() {
        clear();
        let anonymous = Principal::anonymous();

        assert_eq!(
            subscribe(anonymous, 1),
            SubscribeDepositNotificationsResponse::AnonymousNotAllowed
        );
        assert_eq!(
            unsubscribe(anonymous),
            UnsubscribeDepositNotificationsResponse::AnonymousNotAllowed
        );
        assert_eq!(
            status(anonymous),
            GetDepositNotificationsStatusResponse::AnonymousNotAllowed
        );
        assert_eq!(counters().subscriber_count, 0);
    }

    #[test]
    fn status_follows_subscribe_and_unsubscribe() {
        clear();
        let alice = user(1);

        assert_eq!(subscribed_at(alice), None);
        subscribe(alice, 100);
        assert_eq!(subscribed_at(alice), Some(100));
        unsubscribe(alice);
        assert_eq!(subscribed_at(alice), None);
    }

    #[test]
    fn subscribe_twice_keeps_the_first_time() {
        clear();
        let alice = user(1);

        subscribe(alice, 100);
        let response = subscribe(alice, 200);

        assert_eq!(
            response,
            SubscribeDepositNotificationsResponse::Ok(DepositNotificationsStatus {
                subscribed_at_seconds: Some(100)
            })
        );
        assert_eq!(counters().subscriber_count, 1);
    }

    #[test]
    fn unsubscribe_twice_is_ok() {
        clear();
        let alice = user(1);
        subscribe(alice, 100);

        assert_eq!(
            unsubscribe(alice),
            UnsubscribeDepositNotificationsResponse::Ok
        );
        assert_eq!(
            unsubscribe(alice),
            UnsubscribeDepositNotificationsResponse::Ok
        );
        assert_eq!(counters().subscriber_count, 0);
    }

    #[test]
    fn subscribers_are_capped() {
        clear();
        let limit = 3;
        for n in 0..limit {
            subscribe_with_limit(user(n), 1, limit);
        }
        let newcomer = user(limit);

        assert_eq!(
            subscribe_with_limit(newcomer, 2, limit),
            SubscribeDepositNotificationsResponse::TooManySubscribers { limit }
        );
        assert_eq!(subscribed_at(newcomer), None);
        // At the cap, a subscriber can still subscribe again.
        assert!(matches!(
            subscribe_with_limit(user(0), 2, limit),
            SubscribeDepositNotificationsResponse::Ok(_)
        ));
        // A free place lets the newcomer in.
        unsubscribe(user(0));
        assert!(matches!(
            subscribe_with_limit(newcomer, 2, limit),
            SubscribeDepositNotificationsResponse::Ok(_)
        ));
        assert_eq!(counters().subscriber_count, limit);
    }

    #[test]
    fn counters_have_no_scan_data_before_the_first_scan() {
        clear();
        subscribe(user(1), 100);
        subscribe(user(2), 100);

        assert_eq!(
            counters(),
            DepositNotificationsCounters {
                subscriber_count: 2,
                scan_cursor: None,
                last_scan_success_seconds: None,
                scan_failure_count: 0,
            }
        );
    }

    #[test]
    fn only_a_controller_passes_the_controller_check() {
        let controller = user(1);
        let is_controller = |principal: &Principal| *principal == controller;

        assert_eq!(require_controller(controller, is_controller), Ok(()));
        assert!(require_controller(user(2), is_controller).is_err());
        assert!(require_controller(Principal::anonymous(), is_controller).is_err());
    }
}
