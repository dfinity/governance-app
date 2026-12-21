//! Which ledger blocks are deposits, and what the user reads about them.

use ic_ledger_types::{AccountIdentifier, Block, BlockIndex, Operation, Tokens};
use identity_notifications::Notification;
use std::time::Duration;

/// The smallest deposit that sends a notification: 0.1 ICP.
pub const MIN_DEPOSIT_E8S: u64 = 10_000_000;

/// An older deposit is not news. The scan can be this late after an outage.
pub const MAX_DEPOSIT_AGE_SECONDS: u64 = 24 * 60 * 60;

/// How long Internet Identity tries to deliver a notification.
const NOTIFICATION_LIFETIME: Duration = Duration::from_secs(24 * 60 * 60);

/// The page that opens when the user taps the notification.
const ACCOUNTS_PATH: &str = "/accounts";

const NANOS_PER_SECOND: u64 = 1_000_000_000;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Deposit {
    pub to: AccountIdentifier,
    pub amount: Tokens,
    pub timestamp_seconds: u64,
}

/// Returns the deposit in `block`, or `None` if the block has none, if the deposit is too small
/// or too old, or if the sender and the receiver are the same account.
pub fn deposit_in(block: &Block, now_seconds: u64) -> Option<Deposit> {
    let (to, amount) = match block.transaction.operation.as_ref()? {
        Operation::Mint { to, amount } => (*to, *amount),
        // The ICP ledger also reports an ICRC-2 `transfer_from` as `Transfer`, with a `spender`.
        Operation::Transfer {
            from, to, amount, ..
        }
        | Operation::TransferFrom {
            from, to, amount, ..
        } if from != to => (*to, *amount),
        Operation::Transfer { .. }
        | Operation::TransferFrom { .. }
        | Operation::Approve { .. }
        | Operation::Burn { .. } => return None,
    };
    let timestamp_seconds = block.timestamp.timestamp_nanos / NANOS_PER_SECOND;
    // The clock of the ledger can be ahead of the clock of this canister.
    let age_seconds = now_seconds.saturating_sub(timestamp_seconds);

    (amount.e8s() >= MIN_DEPOSIT_E8S && age_seconds <= MAX_DEPOSIT_AGE_SECONDS).then_some(Deposit {
        to,
        amount,
        timestamp_seconds,
    })
}

/// The notification for `deposit`. It names no sender and no memo, because anyone can choose
/// them. The key makes a second send for the same block replace the first.
pub fn notification_for(block_index: BlockIndex, deposit: &Deposit) -> Notification {
    Notification {
        title: "ICP received".to_string(),
        body: Some(format!(
            "You received {} ICP in your main account.",
            format_icp(deposit.amount)
        )),
        url: Some(ACCOUNTS_PATH.to_string()),
        key: Some(format!("deposit-{block_index}")),
        expires_in: Some(NOTIFICATION_LIFETIME),
        ..Default::default()
    }
}

/// Formats an amount with all its decimals and no zeros at the end, e.g. "12.5".
fn format_icp(amount: Tokens) -> String {
    let text = amount.to_string();
    text.trim_end_matches('0').trim_end_matches('.').to_string()
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use candid::Principal;
    use ic_ledger_types::{Memo, Subaccount, Timestamp, Transaction, DEFAULT_FEE};

    const NOW: u64 = 1_800_000_000;

    fn account(n: u8) -> AccountIdentifier {
        AccountIdentifier::new(&Principal::from_slice(&[n]), &Subaccount([0; 32]))
    }

    pub fn block(operation: Option<Operation>, timestamp_seconds: u64) -> Block {
        let timestamp = Timestamp {
            timestamp_nanos: timestamp_seconds * NANOS_PER_SECOND,
        };
        Block {
            parent_hash: None,
            transaction: Transaction {
                memo: Memo(0),
                operation,
                created_at_time: timestamp,
                icrc1_memo: None,
            },
            timestamp,
        }
    }

    pub fn transfer(from: AccountIdentifier, to: AccountIdentifier, e8s: u64) -> Operation {
        Operation::Transfer {
            from,
            to,
            amount: Tokens::from_e8s(e8s),
            fee: DEFAULT_FEE,
        }
    }

    fn transfer_from(from: AccountIdentifier, to: AccountIdentifier, e8s: u64) -> Operation {
        Operation::TransferFrom {
            from,
            to,
            spender: account(9),
            amount: Tokens::from_e8s(e8s),
            fee: DEFAULT_FEE,
        }
    }

    fn mint(to: AccountIdentifier, e8s: u64) -> Operation {
        Operation::Mint {
            to,
            amount: Tokens::from_e8s(e8s),
        }
    }

    #[test]
    fn transfers_and_mints_are_deposits() {
        let (alice, bob) = (account(1), account(2));

        for operation in [
            transfer(alice, bob, MIN_DEPOSIT_E8S),
            transfer_from(alice, bob, MIN_DEPOSIT_E8S),
            mint(bob, MIN_DEPOSIT_E8S),
        ] {
            assert_eq!(
                deposit_in(&block(Some(operation.clone()), NOW), NOW),
                Some(Deposit {
                    to: bob,
                    amount: Tokens::from_e8s(MIN_DEPOSIT_E8S),
                    timestamp_seconds: NOW,
                }),
                "{operation:?}"
            );
        }
    }

    #[test]
    fn other_operations_are_not_deposits() {
        let (alice, bob) = (account(1), account(2));
        let amount = Tokens::from_e8s(MIN_DEPOSIT_E8S);

        for operation in [
            None,
            Some(transfer(alice, alice, MIN_DEPOSIT_E8S)),
            Some(transfer_from(alice, alice, MIN_DEPOSIT_E8S)),
            Some(Operation::Burn {
                from: alice,
                amount,
            }),
            Some(Operation::Approve {
                from: alice,
                spender: bob,
                expires_at: None,
                fee: DEFAULT_FEE,
            }),
        ] {
            assert_eq!(
                deposit_in(&block(operation.clone(), NOW), NOW),
                None,
                "{operation:?}"
            );
        }
    }

    #[test]
    fn a_small_deposit_is_ignored() {
        let small = mint(account(1), MIN_DEPOSIT_E8S - 1);

        assert_eq!(deposit_in(&block(Some(small), NOW), NOW), None);
    }

    #[test]
    fn an_old_deposit_is_ignored() {
        let deposit = Some(mint(account(1), MIN_DEPOSIT_E8S));
        let oldest = NOW - MAX_DEPOSIT_AGE_SECONDS;

        assert!(deposit_in(&block(deposit.clone(), oldest), NOW).is_some());
        assert!(deposit_in(&block(deposit, oldest - 1), NOW).is_none());
    }

    #[test]
    fn a_deposit_from_a_clock_that_is_ahead_counts() {
        let deposit = Some(mint(account(1), MIN_DEPOSIT_E8S));

        assert!(deposit_in(&block(deposit, NOW + 60), NOW).is_some());
    }

    #[test]
    fn the_notification_gives_the_amount_and_the_block_key() {
        let deposit = Deposit {
            to: account(1),
            amount: Tokens::from_e8s(1_250_000_000),
            timestamp_seconds: NOW,
        };

        let notification = notification_for(42, &deposit);

        assert_eq!(notification.title, "ICP received");
        assert_eq!(
            notification.body.as_deref(),
            Some("You received 12.5 ICP in your main account.")
        );
        assert_eq!(notification.key.as_deref(), Some("deposit-42"));
        assert_eq!(notification.metadata, None);
    }

    #[test]
    fn amounts_have_no_zeros_at_the_end() {
        for (e8s, text) in [
            (10_000_000, "0.1"),
            (100_000_000, "1"),
            (10_000_000_000, "100"),
            (100_000_001, "1.00000001"),
            (u64::MAX, "184467440737.09551615"),
        ] {
            assert_eq!(format_icp(Tokens::from_e8s(e8s)), text);
        }
    }
}
