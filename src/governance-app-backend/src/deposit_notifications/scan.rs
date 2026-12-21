//! Reads the new blocks of the ICP ledger and sends a notification for each deposit to a
//! subscriber.
//!
//! The cursor is the next block to read. The canister sends the notifications for some blocks
//! and moves the cursor past them in one message, with no `await` between. So a failed call, a
//! trap or an upgrade can never skip a block, and never leaves blocks half done.

use candid::CandidType;
use ic_ledger_types::{Block, BlockIndex, GetBlocksArgs, QueryArchiveFn, QueryBlocksResponse};
use ic_stable_structures::{storable::Bound, StableCell, Storable};
use serde::Deserialize;
use std::borrow::Cow;
use std::cell::{Cell, RefCell};
use std::time::Duration;

use super::deposit::{deposit_in, notification_for, Deposit};
use super::{ledger_client, outbox, rate_limit};
use crate::exchange_rate::time::time_seconds;
use crate::stable_memory::{get_memory, Memory, DEPOSIT_NOTIFICATION_SCAN_MEMORY_ID};

const SCAN_INTERVAL: Duration = Duration::from_secs(60);
/// The ledger adds about 10 blocks in a minute, so one query is enough for a normal scan.
const MAX_BLOCKS_PER_QUERY: u64 = 500;
/// Limits the work of one scan after an outage. The next scan continues at the cursor.
const MAX_QUERIES_PER_SCAN: u32 = 4;

/// The state of the scan. Each new field must be an `Option`, so that an upgrade can read the
/// state of the previous version.
#[derive(CandidType, Clone, Debug, Default, Deserialize, Eq, PartialEq)]
pub struct ScanState {
    /// The next block to read. `None` if the scan does not follow the ledger. The next scan
    /// then starts at the end of the chain.
    pub cursor: Option<BlockIndex>,
    pub last_success_seconds: Option<u64>,
    pub failure_count: u64,
}

impl Storable for ScanState {
    fn to_bytes(&self) -> Cow<'_, [u8]> {
        Cow::Owned(candid::encode_one(self).expect("Failed to encode ScanState"))
    }

    fn into_bytes(self) -> Vec<u8> {
        candid::encode_one(&self).expect("Failed to encode ScanState")
    }

    fn from_bytes(bytes: Cow<'_, [u8]>) -> Self {
        candid::decode_one(&bytes).expect("Failed to decode ScanState")
    }

    const BOUND: Bound = Bound::Unbounded;
}

thread_local! {
    static STATE: RefCell<StableCell<ScanState, Memory>> = RefCell::new(StableCell::init(
        get_memory(DEPOSIT_NOTIFICATION_SCAN_MEMORY_ID),
        ScanState::default(),
    ));
    static IS_SCANNING: Cell<bool> = const { Cell::new(false) };
}

pub fn state() -> ScanState {
    STATE.with_borrow(|state| state.get().clone())
}

fn update_state(update: impl FnOnce(&mut ScanState)) {
    STATE.with_borrow_mut(|cell| {
        let mut state = cell.get().clone();
        update(&mut state);
        if state != *cell.get() {
            cell.set(state);
        }
    });
}

/// Marks a scan as in progress, until the guard is dropped. If the scan traps after a call, the
/// CDK drops the future of the scan, and so the guard.
struct ScanGuard;

impl ScanGuard {
    /// Returns `None` if another scan is in progress.
    fn acquire() -> Option<Self> {
        if IS_SCANNING.replace(true) {
            // Do not create a guard here, because its drop releases the lock of the other scan.
            return None;
        }
        Some(Self)
    }
}

impl Drop for ScanGuard {
    fn drop(&mut self) {
        IS_SCANNING.set(false);
    }
}

/// Starts the scans. No timer survives an upgrade, so `post_upgrade` must call this too.
pub fn init_scan_timer() {
    ic_cdk_timers::set_timer_interval(SCAN_INTERVAL, scan);
}

/// Runs one scan. If another scan is in progress, it does nothing.
///
/// Without a subscriber or without the notification configuration, nobody can get a
/// notification. The scan then makes no call and forgets the cursor. So the first scan after
/// that starts at the end of the chain and sends nothing about the blocks before it.
async fn scan() {
    let Some(_guard) = ScanGuard::acquire() else {
        return;
    };
    rate_limit::remove_closed_windows(time_seconds());

    if !super::has_subscribers() || !outbox::is_configured() {
        update_state(|state| state.cursor = None);
        return;
    }

    match read_new_blocks().await {
        Ok(()) => update_state(|state| state.last_success_seconds = Some(time_seconds())),
        Err(error) => {
            ic_cdk::println!("The scan for deposits failed: {error}");
            update_state(|state| state.failure_count = state.failure_count.saturating_add(1));
        }
    }
}

/// Reads blocks from the cursor until the end of the chain, or until the limit of one scan.
/// After an error, the cursor stays at the first block that was not processed.
async fn read_new_blocks() -> Result<(), String> {
    let Some(mut cursor) = state().cursor else {
        let args = GetBlocksArgs {
            start: 0,
            length: 0,
        };
        let chain_length = ledger_client::query_blocks(args).await?.chain_length;
        update_state(|state| state.cursor = Some(chain_length));
        return Ok(());
    };

    for _ in 0..MAX_QUERIES_PER_SCAN {
        let args = GetBlocksArgs {
            start: cursor,
            length: MAX_BLOCKS_PER_QUERY,
        };
        let response = ledger_client::query_blocks(args).await?;
        let chain_length = response.chain_length;

        let blocks = match locate_blocks(cursor, response)? {
            BlocksAtCursor::EndOfChain => return Ok(()),
            BlocksAtCursor::InLedger(blocks) => blocks,
            BlocksAtCursor::InArchive { callback, length } => {
                let args = GetBlocksArgs {
                    start: cursor,
                    length: length.min(MAX_BLOCKS_PER_QUERY),
                };
                ledger_client::query_archived_blocks(&callback, args).await?
            }
        };
        if blocks.is_empty() {
            return Err(format!("Got no blocks at index {cursor}."));
        }

        cursor = process_blocks(cursor, &blocks);
        if cursor >= chain_length {
            return Ok(());
        }
    }
    Ok(())
}

/// Where the block at the cursor is.
#[derive(Debug)]
enum BlocksAtCursor {
    /// There is no new block.
    EndOfChain,
    /// The ledger returned these blocks. The first one is the block at the cursor.
    InLedger(Vec<Block>),
    /// An archive has the next `length` blocks.
    InArchive {
        callback: QueryArchiveFn,
        length: u64,
    },
}

/// Finds the blocks that start exactly at `cursor` in a reply of the ledger. Any other blocks
/// would leave a gap, so they are an error.
fn locate_blocks(
    cursor: BlockIndex,
    response: QueryBlocksResponse,
) -> Result<BlocksAtCursor, String> {
    if cursor == response.chain_length {
        return Ok(BlocksAtCursor::EndOfChain);
    }
    if cursor > response.chain_length {
        return Err(format!(
            "The cursor {cursor} is after the end of the chain at {}.",
            response.chain_length
        ));
    }
    for range in response.archived_blocks {
        let end = range.start.saturating_add(range.length);
        if (range.start..end).contains(&cursor) {
            return Ok(BlocksAtCursor::InArchive {
                callback: range.callback,
                length: end - cursor,
            });
        }
    }
    if response.first_block_index == cursor && !response.blocks.is_empty() {
        return Ok(BlocksAtCursor::InLedger(response.blocks));
    }
    Err(format!("The ledger did not return the block {cursor}."))
}

/// Sends the notifications for `blocks` and moves the cursor past them. Returns the new cursor.
///
/// This function must stay without an `await`: see the module documentation. It reads the
/// subscribers now, so a user who unsubscribed during the ledger call gets nothing.
fn process_blocks(first_index: BlockIndex, blocks: &[Block]) -> BlockIndex {
    let now_seconds = time_seconds();
    let mut cursor = first_index;
    for block in blocks {
        if let Some(deposit) = deposit_in(block, now_seconds) {
            notify_subscriber(cursor, &deposit, now_seconds);
        }
        cursor += 1;
    }
    update_state(|state| state.cursor = Some(cursor));
    cursor
}

fn notify_subscriber(block_index: BlockIndex, deposit: &Deposit, now_seconds: u64) {
    let Some(subscriber) = super::find_subscriber(&deposit.to) else {
        return;
    };
    // The user did not ask for the deposits from before the subscription.
    if deposit.timestamp_seconds < subscriber.subscribed_at_seconds {
        return;
    }
    if rate_limit::try_acquire(subscriber.principal, now_seconds) {
        outbox::send(subscriber.principal, notification_for(block_index, deposit));
    }
}

#[cfg(test)]
fn clear() {
    update_state(|state| *state = ScanState::default());
    IS_SCANNING.set(false);
}

#[cfg(test)]
mod tests;
