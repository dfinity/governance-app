use ic_stable_structures::{
    memory_manager::{MemoryId, MemoryManager, VirtualMemory},
    DefaultMemoryImpl,
};
use std::cell::RefCell;

/// Each stable structure has its own ID. Never reuse or change an ID, because the data stays
/// in stable memory across upgrades.
///
/// - 0 to 3: in use, below.
/// - 4: the deposit notification subscribers.
/// - 5: reserved for the cursor of the ledger scan for deposit notifications.
/// - 6 to 9: free.
/// - 10 to 14: the `identity-notifications` library, below.
pub const USER_DATA_MEMORY_ID: MemoryId = MemoryId::new(0);
pub const ICP_TO_USD_MONTH_HISTORY_MEMORY_ID: MemoryId = MemoryId::new(1);
pub const ICP_TO_USD_DAILY_HISTORY_MEMORY_ID: MemoryId = MemoryId::new(2);
pub const USD_TO_FIAT_DAILY_HISTORY_MEMORY_ID: MemoryId = MemoryId::new(3);
pub const DEPOSIT_NOTIFICATION_SUBSCRIBERS_MEMORY_ID: MemoryId = MemoryId::new(4);

/// The memories of the `identity-notifications` library. Pass the same IDs on every upgrade.
/// Other IDs point the library at empty memories, and the queued notifications are lost.
pub const NOTIFICATION_MEMORIES: identity_notifications::Memories =
    identity_notifications::Memories {
        entries: MemoryId::new(10),
        content: MemoryId::new(11),
        metrics: MemoryId::new(12),
        state: MemoryId::new(13),
        pauses: MemoryId::new(14),
    };

pub type Memory = VirtualMemory<DefaultMemoryImpl>;

thread_local! {
    static MEMORY_MANAGER: RefCell<MemoryManager<DefaultMemoryImpl>> =
        RefCell::new(MemoryManager::init(DefaultMemoryImpl::default()));
}

pub fn get_memory(memory_id: MemoryId) -> Memory {
    MEMORY_MANAGER.with(|manager| manager.borrow().get(memory_id))
}

/// Gives the memory manager to a library that takes its memories from it.
pub fn with_memory_manager<R>(f: impl FnOnce(&MemoryManager<DefaultMemoryImpl>) -> R) -> R {
    MEMORY_MANAGER.with(|manager| f(&manager.borrow()))
}
