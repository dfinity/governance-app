#[cfg(not(test))]
pub use prod::{is_configured, send};

#[cfg(test)]
pub use testing::{is_configured, send};

#[cfg(not(test))]
mod prod {
    pub use identity_notifications::send;

    /// Whether the library can send. It drops each notification while the origin or the sender
    /// is not set, so this reads the configuration with the code of the library.
    pub fn is_configured() -> bool {
        identity_notifications::internal::config::read().is_ok_and(|config| config.sender.is_some())
    }
}

#[cfg(test)]
pub mod testing {
    use candid::Principal;
    use identity_notifications::Notification;
    use std::cell::{Cell, RefCell};

    thread_local! {
        static IS_CONFIGURED: Cell<bool> = const { Cell::new(true) };
        static SENT: RefCell<Vec<(Principal, Notification)>> = const { RefCell::new(Vec::new()) };
    }

    pub fn is_configured() -> bool {
        IS_CONFIGURED.get()
    }

    pub fn set_configured(is_configured: bool) {
        IS_CONFIGURED.set(is_configured);
    }

    pub fn send(recipient: Principal, notification: Notification) {
        SENT.with_borrow_mut(|sent| sent.push((recipient, notification)));
    }

    /// Returns the recipient and the key of each notification since the last call.
    pub fn drain_sent() -> Vec<(Principal, String)> {
        SENT.take()
            .into_iter()
            .map(|(recipient, notification)| (recipient, notification.key.unwrap()))
            .collect()
    }
}
