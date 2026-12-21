//! Limits the notifications for each user, so that many small deposits cannot flood a person or
//! use up the cycles.

use candid::Principal;
use std::cell::RefCell;
use std::collections::BTreeMap;

/// The most notifications that one user gets in one window. The scan drops the rest.
pub const MAX_NOTIFICATIONS_PER_WINDOW: u32 = 5;
/// A window starts with the first notification to the user.
pub const WINDOW_SECONDS: u64 = 60 * 60;

struct Window {
    start_seconds: u64,
    count: u32,
}

impl Window {
    fn is_open(&self, now_seconds: u64) -> bool {
        now_seconds.saturating_sub(self.start_seconds) < WINDOW_SECONDS
    }
}

thread_local! {
    /// On the heap, so an upgrade starts new windows.
    static WINDOWS: RefCell<BTreeMap<Principal, Window>> = const { RefCell::new(BTreeMap::new()) };
}

/// Counts one notification to `user`. Returns `false` if the user is at the limit.
///
/// To unsubscribe does not reset the window.
pub fn try_acquire(user: Principal, now_seconds: u64) -> bool {
    WINDOWS.with_borrow_mut(|windows| {
        let window = windows.entry(user).or_insert(Window {
            start_seconds: now_seconds,
            count: 0,
        });
        if !window.is_open(now_seconds) {
            *window = Window {
                start_seconds: now_seconds,
                count: 0,
            };
        }
        if window.count >= MAX_NOTIFICATIONS_PER_WINDOW {
            return false;
        }
        window.count += 1;
        true
    })
}

/// Frees the memory of the windows that ended.
pub fn remove_closed_windows(now_seconds: u64) {
    WINDOWS.with_borrow_mut(|windows| windows.retain(|_, window| window.is_open(now_seconds)));
}

#[cfg(test)]
pub fn clear() {
    WINDOWS.with_borrow_mut(BTreeMap::clear);
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: u64 = 1_800_000_000;

    fn user(n: u8) -> Principal {
        Principal::from_slice(&[n])
    }

    #[test]
    fn a_user_at_the_limit_waits_for_the_next_window() {
        clear();
        for _ in 0..MAX_NOTIFICATIONS_PER_WINDOW {
            assert!(try_acquire(user(1), NOW));
        }

        assert!(!try_acquire(user(1), NOW));
        assert!(!try_acquire(user(1), NOW + WINDOW_SECONDS - 1));
        assert!(try_acquire(user(1), NOW + WINDOW_SECONDS));
    }

    #[test]
    fn users_have_separate_limits() {
        clear();
        while try_acquire(user(1), NOW) {}

        assert!(try_acquire(user(2), NOW));
    }

    #[test]
    fn only_closed_windows_are_removed() {
        clear();
        while try_acquire(user(1), NOW) {}
        while try_acquire(user(2), NOW + 10) {}

        remove_closed_windows(NOW + WINDOW_SECONDS);

        assert_eq!(WINDOWS.with_borrow(BTreeMap::len), 1);
        assert!(!try_acquire(user(2), NOW + WINDOW_SECONDS));
    }
}
