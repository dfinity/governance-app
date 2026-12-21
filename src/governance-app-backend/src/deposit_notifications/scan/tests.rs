use super::*;
use crate::deposit_notifications as subscribers;
use crate::deposit_notifications::deposit::tests::{block, transfer};
use crate::deposit_notifications::deposit::{MAX_DEPOSIT_AGE_SECONDS, MIN_DEPOSIT_E8S};
use crate::deposit_notifications::ledger_client::testing::{with_ledger, FakeLedger};
use crate::deposit_notifications::outbox::testing::{drain_sent, set_configured};
use crate::deposit_notifications::rate_limit::MAX_NOTIFICATIONS_PER_WINDOW;
use crate::exchange_rate::time::testing::set_time_seconds;
use candid::Principal;
use ic_ledger_types::{AccountIdentifier, ArchivedBlockRange, Subaccount, DEFAULT_SUBACCOUNT};
use std::future::Future;
use std::pin::pin;
use std::task::{Context, Waker};

const NOW: u64 = 1_800_000_000;
/// The number of blocks in the ledger before a test starts.
const OLD_BLOCKS: u64 = 10;

fn user(n: u8) -> Principal {
    Principal::from_slice(&[n])
}

fn account(principal: Principal) -> AccountIdentifier {
    AccountIdentifier::new(&principal, &DEFAULT_SUBACCOUNT)
}

fn deposit_to(principal: Principal) -> Block {
    let operation = transfer(account(user(99)), account(principal), MIN_DEPOSIT_E8S);
    block(Some(operation), NOW)
}

fn add_blocks(blocks: impl IntoIterator<Item = Block>) {
    with_ledger(|ledger| ledger.blocks.extend(blocks));
}

fn key(index: u64) -> String {
    format!("deposit-{index}")
}

/// Starts with one subscriber and with old deposits to this subscriber in the ledger.
fn set_up() -> Principal {
    subscribers::clear();
    rate_limit::clear();
    clear();
    drain_sent();
    set_configured(true);
    set_time_seconds(NOW);
    let alice = user(1);
    subscribers::subscribe(alice, NOW);
    with_ledger(|ledger| *ledger = FakeLedger::default());
    add_blocks((0..OLD_BLOCKS).map(|_| deposit_to(alice)));
    alice
}

/// As `set_up`, and the first scan is done.
async fn set_up_with_cursor() -> Principal {
    let alice = set_up();
    scan().await;
    assert_eq!(state().cursor, Some(OLD_BLOCKS));
    with_ledger(|ledger| ledger.ledger_calls.clear());
    alice
}

#[tokio::test]
async fn the_first_scan_starts_at_the_end_of_the_chain() {
    let alice = set_up();

    scan().await;

    assert_eq!(
        state(),
        ScanState {
            cursor: Some(OLD_BLOCKS),
            last_success_seconds: Some(NOW),
            failure_count: 0,
        }
    );
    assert_eq!(drain_sent(), vec![]);

    add_blocks([deposit_to(alice)]);
    scan().await;

    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS))]);
}

#[tokio::test]
async fn only_deposits_to_the_main_account_of_a_subscriber_send() {
    let alice = set_up_with_cursor().await;
    let bob = user(2);
    subscribers::subscribe(bob, NOW);
    let subaccount = AccountIdentifier::new(&alice, &Subaccount([1; 32]));
    add_blocks([
        deposit_to(user(3)),
        block(
            Some(transfer(account(bob), subaccount, MIN_DEPOSIT_E8S)),
            NOW,
        ),
        block(None, NOW),
        deposit_to(bob),
        deposit_to(alice),
    ]);

    scan().await;

    assert_eq!(
        drain_sent(),
        vec![(bob, key(OLD_BLOCKS + 3)), (alice, key(OLD_BLOCKS + 4))]
    );
    assert_eq!(state().cursor, Some(OLD_BLOCKS + 5));
}

#[tokio::test]
async fn a_scan_does_not_send_the_same_deposit_again() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice)]);

    scan().await;
    scan().await;

    assert_eq!(drain_sent().len(), 1);
}

#[tokio::test]
async fn deposits_from_before_the_subscription_do_not_send() {
    set_up_with_cursor().await;
    let bob = user(2);
    subscribers::subscribe(bob, NOW + 1);
    add_blocks([deposit_to(bob)]);

    scan().await;

    assert_eq!(drain_sent(), vec![]);
    assert_eq!(state().cursor, Some(OLD_BLOCKS + 1));
}

#[tokio::test]
async fn after_an_outage_old_deposits_do_not_send_but_the_cursor_moves() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice)]);
    set_time_seconds(NOW + MAX_DEPOSIT_AGE_SECONDS + 1);

    scan().await;

    assert_eq!(drain_sent(), vec![]);
    assert_eq!(state().cursor, Some(OLD_BLOCKS + 1));
}

#[tokio::test]
async fn a_flood_of_deposits_sends_up_to_the_limit() {
    let alice = set_up_with_cursor().await;
    let bob = user(2);
    subscribers::subscribe(bob, NOW);
    add_blocks((0..100).map(|_| deposit_to(alice)));
    // To subscribe again does not start a new limit.
    with_ledger(|ledger| {
        ledger.during_next_call = Some(Box::new(move || {
            subscribers::unsubscribe(alice);
            subscribers::subscribe(alice, NOW);
        }))
    });
    scan().await;
    add_blocks([deposit_to(alice), deposit_to(bob)]);
    scan().await;

    let sent = drain_sent();
    let to_alice = sent.iter().filter(|(user, _)| *user == alice).count();
    assert_eq!(to_alice, MAX_NOTIFICATIONS_PER_WINDOW as usize);
    assert_eq!(sent.last(), Some(&(bob, key(OLD_BLOCKS + 101))));
}

#[tokio::test]
async fn a_large_backlog_takes_several_scans_with_no_gap() {
    let alice = set_up_with_cursor().await;
    let limit = MAX_BLOCKS_PER_QUERY * u64::from(MAX_QUERIES_PER_SCAN);
    add_blocks((0..limit).map(|_| deposit_to(user(3))));
    add_blocks([deposit_to(alice)]);

    scan().await;

    assert_eq!(state().cursor, Some(OLD_BLOCKS + limit));
    assert_eq!(drain_sent(), vec![]);
    let calls = with_ledger(|ledger| ledger.ledger_calls.len());
    assert_eq!(calls, MAX_QUERIES_PER_SCAN as usize);

    scan().await;

    assert_eq!(state().cursor, Some(OLD_BLOCKS + limit + 1));
    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS + limit))]);
}

#[tokio::test]
async fn archived_blocks_come_before_the_blocks_in_the_ledger() {
    let alice = set_up_with_cursor().await;
    add_blocks((0..5).map(|_| deposit_to(alice)));
    // The first 3 new blocks are in the archive, which returns 2 of them in a reply.
    with_ledger(|ledger| {
        ledger.archived_count = OLD_BLOCKS + 3;
        ledger.archive_reply_limit = Some(2);
    });

    scan().await;

    let expected: Vec<_> = (OLD_BLOCKS..OLD_BLOCKS + 5)
        .map(|index| (alice, key(index)))
        .collect();
    assert_eq!(drain_sent(), expected);
    assert_eq!(state().cursor, Some(OLD_BLOCKS + 5));
    assert_eq!(
        with_ledger(|ledger| ledger.archive_calls.clone()),
        vec![
            GetBlocksArgs {
                start: OLD_BLOCKS,
                length: 3
            },
            GetBlocksArgs {
                start: OLD_BLOCKS + 2,
                length: 1
            },
        ]
    );
}

#[tokio::test]
async fn a_failed_ledger_call_keeps_the_cursor_and_the_next_scan_continues() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice)]);
    set_time_seconds(NOW + 60);
    with_ledger(|ledger| ledger.ledger_error = Some("down".to_string()));

    scan().await;

    assert_eq!(
        state(),
        ScanState {
            cursor: Some(OLD_BLOCKS),
            last_success_seconds: Some(NOW),
            failure_count: 1,
        }
    );
    assert_eq!(drain_sent(), vec![]);

    with_ledger(|ledger| ledger.ledger_error = None);
    scan().await;

    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS))]);
    assert_eq!(state().last_success_seconds, Some(NOW + 60));
}

#[tokio::test]
async fn a_failed_first_scan_sets_no_cursor() {
    set_up();
    with_ledger(|ledger| ledger.ledger_error = Some("down".to_string()));

    scan().await;

    assert_eq!(state().cursor, None);
    assert_eq!(state().failure_count, 1);
}

#[tokio::test]
async fn a_failed_archive_call_skips_no_block() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice), deposit_to(alice)]);
    with_ledger(|ledger| {
        ledger.archived_count = OLD_BLOCKS + 1;
        ledger.archive_error = Some("down".to_string());
    });

    scan().await;

    // The second block was in the reply of the ledger, but the first one was not read.
    assert_eq!(drain_sent(), vec![]);
    assert_eq!(state().cursor, Some(OLD_BLOCKS));
    assert_eq!(state().failure_count, 1);

    with_ledger(|ledger| ledger.archive_error = None);
    scan().await;

    assert_eq!(
        drain_sent(),
        vec![(alice, key(OLD_BLOCKS)), (alice, key(OLD_BLOCKS + 1))]
    );
}

#[tokio::test]
async fn an_empty_archive_reply_is_a_failure() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice)]);
    with_ledger(|ledger| {
        ledger.archived_count = OLD_BLOCKS + 1;
        ledger.archive_reply_limit = Some(0);
    });

    scan().await;

    assert_eq!(state().cursor, Some(OLD_BLOCKS));
    assert_eq!(state().failure_count, 1);
}

#[tokio::test]
async fn a_user_who_unsubscribes_during_a_scan_gets_nothing() {
    let alice = set_up_with_cursor().await;
    subscribers::subscribe(user(2), NOW);
    add_blocks([deposit_to(alice)]);
    with_ledger(|ledger| {
        ledger.during_next_call = Some(Box::new(move || {
            subscribers::unsubscribe(alice);
        }))
    });

    scan().await;

    assert_eq!(drain_sent(), vec![]);
    assert_eq!(state().cursor, Some(OLD_BLOCKS + 1));
}

#[tokio::test]
async fn without_subscribers_the_scan_makes_no_call_and_restarts_at_the_end() {
    let alice = set_up_with_cursor().await;
    subscribers::unsubscribe(alice);
    add_blocks([deposit_to(alice)]);

    scan().await;

    assert_eq!(state().cursor, None);
    assert_eq!(with_ledger(|ledger| ledger.ledger_calls.len()), 0);

    subscribers::subscribe(alice, NOW);
    scan().await;
    add_blocks([deposit_to(alice)]);
    scan().await;

    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS + 1))]);
}

#[tokio::test]
async fn without_the_configuration_the_scan_makes_no_call_and_restarts_at_the_end() {
    let alice = set_up_with_cursor().await;
    set_configured(false);
    add_blocks([deposit_to(alice)]);

    scan().await;

    assert_eq!(state().cursor, None);
    assert_eq!(state().failure_count, 0);
    assert_eq!(with_ledger(|ledger| ledger.ledger_calls.len()), 0);

    set_configured(true);
    scan().await;
    add_blocks([deposit_to(alice)]);
    scan().await;

    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS + 1))]);
}

#[tokio::test]
async fn an_upgrade_continues_at_the_cursor() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice)]);

    // An upgrade empties the heap and reads the stable memory again.
    subscribers::SUBSCRIBERS_BY_ACCOUNT.set(None);
    STATE.with_borrow_mut(|state| {
        *state = StableCell::init(
            get_memory(DEPOSIT_NOTIFICATION_SCAN_MEMORY_ID),
            ScanState::default(),
        )
    });
    scan().await;

    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS))]);
}

#[tokio::test]
async fn later_scans_do_nothing_and_a_dropped_scan_releases_the_lock() {
    let alice = set_up_with_cursor().await;
    add_blocks([deposit_to(alice)]);
    with_ledger(|ledger| ledger.is_stuck = true);
    {
        let mut first_scan = pin!(scan());
        let poll = first_scan
            .as_mut()
            .poll(&mut Context::from_waker(Waker::noop()));
        assert!(poll.is_pending());
        with_ledger(|ledger| ledger.is_stuck = false);

        // The second scan must not release the lock of the first one, so also try a third scan.
        scan().await;
        scan().await;

        assert_eq!(with_ledger(|ledger| ledger.ledger_calls.len()), 1);
        assert_eq!(drain_sent(), vec![]);
    }

    // The CDK drops the future of a scan that trapped.
    scan().await;

    assert_eq!(drain_sent(), vec![(alice, key(OLD_BLOCKS))]);
}

fn reply(
    chain_length: u64,
    first_block_index: u64,
    block_count: usize,
    archived: &[(u64, u64)],
) -> QueryBlocksResponse {
    QueryBlocksResponse {
        chain_length,
        certificate: None,
        blocks: vec![block(None, NOW); block_count],
        first_block_index,
        archived_blocks: archived
            .iter()
            .map(|&(start, length)| ArchivedBlockRange {
                start,
                length,
                callback: candid::types::reference::Func {
                    principal: user(1),
                    method: "get_blocks".to_string(),
                }
                .into(),
            })
            .collect(),
    }
}

#[test]
fn a_reply_with_a_gap_at_the_cursor_is_an_error() {
    for (name, response) in [
        ("blocks after the cursor", reply(100, 51, 10, &[])),
        ("blocks before the cursor", reply(100, 49, 10, &[])),
        ("no blocks", reply(100, 50, 0, &[])),
        ("archive after the cursor", reply(100, 90, 10, &[(51, 10)])),
        ("archive before the cursor", reply(100, 90, 10, &[(40, 10)])),
        ("chain shorter than the cursor", reply(49, 0, 0, &[])),
    ] {
        assert!(locate_blocks(50, response).is_err(), "{name}");
    }
}

#[test]
fn the_archive_range_that_holds_the_cursor_is_used() {
    let response = reply(100, 90, 10, &[(40, 10), (50, 5), (55, 35)]);

    match locate_blocks(52, response) {
        Ok(BlocksAtCursor::InArchive { length, .. }) => assert_eq!(length, 3),
        other => panic!("unexpected: {other:?}"),
    }
}

/// The reply of a ledger that has a new operation. `ic-ledger-types` does not know it.
#[test]
fn a_block_with_an_unknown_operation_does_not_stop_the_scan() {
    #[derive(CandidType)]
    enum NewOperation {
        Freeze { account: Vec<u8> },
    }
    #[derive(CandidType)]
    struct NewTransaction {
        memo: u64,
        operation: Option<NewOperation>,
        created_at_time: ic_ledger_types::Timestamp,
        icrc1_memo: Option<Vec<u8>>,
    }
    #[derive(CandidType)]
    struct NewBlock {
        parent_hash: Option<Vec<u8>>,
        transaction: NewTransaction,
        timestamp: ic_ledger_types::Timestamp,
    }
    let timestamp = ic_ledger_types::Timestamp { timestamp_nanos: 0 };
    let bytes = candid::encode_one(vec![NewBlock {
        parent_hash: None,
        transaction: NewTransaction {
            memo: 0,
            operation: Some(NewOperation::Freeze { account: vec![1] }),
            created_at_time: timestamp,
            icrc1_memo: None,
        },
        timestamp,
    }])
    .unwrap();

    let blocks: Vec<Block> = candid::decode_one(&bytes).unwrap();

    assert_eq!(blocks[0].transaction.operation, None);
}
