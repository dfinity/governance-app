use ic_ledger_types::{Block, GetBlocksArgs, QueryArchiveFn, QueryBlocksResponse};

#[cfg(not(test))]
pub use prod::{query_archived_blocks, query_blocks};

#[cfg(test)]
pub use testing::{query_archived_blocks, query_blocks};

#[cfg(not(test))]
mod prod {
    use super::{Block, GetBlocksArgs, QueryArchiveFn, QueryBlocksResponse};
    use ic_ledger_types::MAINNET_LEDGER_CANISTER_ID;

    /// Reads blocks from the ICP ledger. The call has a time limit, so a slow ledger cannot
    /// block an upgrade of this canister.
    pub async fn query_blocks(args: GetBlocksArgs) -> Result<QueryBlocksResponse, String> {
        ic_ledger_types::query_blocks(MAINNET_LEDGER_CANISTER_ID, &args)
            .await
            .map_err(|error| format!("query_blocks failed: {error}"))
    }

    /// Reads blocks from the archive canister that `callback` names.
    pub async fn query_archived_blocks(
        callback: &QueryArchiveFn,
        args: GetBlocksArgs,
    ) -> Result<Vec<Block>, String> {
        ic_ledger_types::query_archived_blocks(callback, &args)
            .await
            .map_err(|error| format!("The call to the archive failed: {error}"))?
            .map(|range| range.blocks)
            .map_err(|error| format!("The archive returned an error: {error}"))
    }
}

/// A ledger with one archive, in memory.
#[cfg(test)]
pub mod testing {
    use super::{Block, GetBlocksArgs, QueryArchiveFn, QueryBlocksResponse};
    use candid::{types::reference::Func, Principal};
    use ic_ledger_types::ArchivedBlockRange;
    use std::cell::RefCell;

    #[derive(Default)]
    pub struct FakeLedger {
        pub blocks: Vec<Block>,
        /// The blocks before this index are in the archive.
        pub archived_count: u64,
        /// The most blocks that one reply of the archive holds.
        pub archive_reply_limit: Option<usize>,
        pub ledger_error: Option<String>,
        pub archive_error: Option<String>,
        /// The ledger never replies.
        pub is_stuck: bool,
        /// Runs once, while the next ledger call is in flight.
        pub during_next_call: Option<Box<dyn FnOnce()>>,
        /// The arguments of the calls to the ledger.
        pub ledger_calls: Vec<GetBlocksArgs>,
        /// The arguments of the calls to the archive.
        pub archive_calls: Vec<GetBlocksArgs>,
    }

    thread_local! {
        static LEDGER: RefCell<FakeLedger> = RefCell::default();
    }

    pub fn with_ledger<R>(f: impl FnOnce(&mut FakeLedger) -> R) -> R {
        LEDGER.with_borrow_mut(f)
    }

    fn slice(blocks: &[Block], start: u64, end: u64) -> Vec<Block> {
        blocks
            .iter()
            .take(end as usize)
            .skip(start as usize)
            .cloned()
            .collect()
    }

    pub async fn query_blocks(args: GetBlocksArgs) -> Result<QueryBlocksResponse, String> {
        let (is_stuck, during_call) = with_ledger(|ledger| {
            ledger.ledger_calls.push(args.clone());
            (ledger.is_stuck, ledger.during_next_call.take())
        });
        if is_stuck {
            std::future::pending::<()>().await;
        }
        if let Some(during_call) = during_call {
            during_call();
        }

        with_ledger(|ledger| {
            if let Some(error) = &ledger.ledger_error {
                return Err(error.clone());
            }
            let chain_length = ledger.blocks.len() as u64;
            let end = (args.start + args.length).min(chain_length);
            let archived_end = end.min(ledger.archived_count);
            let archived_blocks = if args.start < archived_end {
                vec![ArchivedBlockRange {
                    start: args.start,
                    length: archived_end - args.start,
                    callback: Func {
                        principal: Principal::management_canister(),
                        method: "get_blocks".to_string(),
                    }
                    .into(),
                }]
            } else {
                vec![]
            };
            // As on mainnet, this is the first block in the ledger, not in the reply, if the
            // reply has no blocks.
            let first_block_index = args.start.max(ledger.archived_count);
            Ok(QueryBlocksResponse {
                chain_length,
                certificate: None,
                blocks: slice(&ledger.blocks, first_block_index, end),
                first_block_index,
                archived_blocks,
            })
        })
    }

    pub async fn query_archived_blocks(
        _callback: &QueryArchiveFn,
        args: GetBlocksArgs,
    ) -> Result<Vec<Block>, String> {
        with_ledger(|ledger| {
            ledger.archive_calls.push(args.clone());
            if let Some(error) = &ledger.archive_error {
                return Err(error.clone());
            }
            let end = (args.start + args.length).min(ledger.archived_count);
            let mut blocks = slice(&ledger.blocks, args.start, end);
            blocks.truncate(ledger.archive_reply_limit.unwrap_or(usize::MAX));
            Ok(blocks)
        })
    }
}
