//! The interactive transactions of a schema (G1): open between requests, of the credential that began them, in the
//! stage and view of their begin, one statement at a time; rolled back when idle or too old.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use lambdaorm::OwnedTransaction;

/// An open transaction
#[derive(Debug)]
pub struct OpenTransaction {
    pub id: String,
    pub tx: OwnedTransaction,
    /// the credential that began it: for another one it doesn't exist
    pub owner: String,
    pub stage: String,
    pub view: String,
    pub created: Instant,
    last: Mutex<Instant>,
    /// a statement running: a second one at the same time is refused
    pub busy: tokio::sync::Mutex<()>,
}

impl OpenTransaction {
    pub fn new(id: String, tx: OwnedTransaction, owner: String, stage: String, view: String) -> Self {
        let now = Instant::now();
        OpenTransaction {
            id,
            tx,
            owner,
            stage,
            view,
            created: now,
            last: Mutex::new(now),
            busy: tokio::sync::Mutex::new(()),
        }
    }

    /// A request now: its idle time starts again
    pub fn touch(&self) {
        *self.last.lock().expect("the time of its last request") = Instant::now();
    }

    fn expired(&self, idle: Duration, life: Duration, now: Instant) -> bool {
        let last = *self.last.lock().expect("the time of its last request");
        now.duration_since(last) > idle || now.duration_since(self.created) > life
    }
}

/// The open transactions of a schema
#[derive(Debug)]
pub struct Transactions {
    open: Mutex<HashMap<String, Arc<OpenTransaction>>>,
    sweeping: std::sync::Once,
}

impl Default for Transactions {
    fn default() -> Self {
        Transactions {
            open: Mutex::new(HashMap::new()),
            sweeping: std::sync::Once::new(),
        }
    }
}

impl Transactions {
    fn open(&self) -> std::sync::MutexGuard<'_, HashMap<String, Arc<OpenTransaction>>> {
        self.open.lock().expect("the open transactions")
    }

    pub fn insert(&self, transaction: Arc<OpenTransaction>) {
        self.open().insert(transaction.id.clone(), transaction);
    }

    pub fn get(&self, id: &str) -> Option<Arc<OpenTransaction>> {
        self.open().get(id).cloned()
    }

    pub fn remove(&self, id: &str) -> Option<Arc<OpenTransaction>> {
        self.open().remove(id)
    }

    /// How many are open, and how many of them of a credential
    pub fn counts(&self, owner: &str) -> (usize, usize) {
        let open = self.open();
        (open.len(), open.values().filter(|t| t.owner == owner).count())
    }

    /// Takes out those idle or too old (to roll back)
    pub fn expired(&self, idle: Duration, life: Duration) -> Vec<Arc<OpenTransaction>> {
        let now = Instant::now();
        let mut open = self.open();
        let ids: Vec<String> = open
            .values()
            .filter(|t| t.expired(idle, life, now))
            .map(|t| t.id.clone())
            .collect();
        ids.iter().filter_map(|id| open.remove(id)).collect()
    }

    /// Takes out all of them (when the schema stops)
    pub fn drain(&self) -> Vec<Arc<OpenTransaction>> {
        self.open().drain().map(|(_, t)| t).collect()
    }

    /// Once: a task that rolls back those idle or too old, while the schema is there
    pub fn sweep(self: &Arc<Self>, idle: Duration, life: Duration) {
        let weak: Weak<Self> = Arc::downgrade(self);
        self.sweeping.call_once(|| {
            tokio::spawn(async move {
                let every = (idle / 4).clamp(Duration::from_millis(200), Duration::from_secs(5));
                loop {
                    tokio::time::sleep(every).await;
                    let Some(transactions) = weak.upgrade() else {
                        return;
                    };
                    for t in transactions.expired(idle, life) {
                        crate::infrastructure::log::info(&format!(
                            "the transaction {} of \"{}\" expired: rolled back",
                            t.id, t.owner
                        ));
                        let _ = t.tx.rollback().await;
                    }
                }
            });
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_counts_of_the_open_ones() {
        let transactions = Transactions::default();
        assert_eq!(transactions.counts("ana"), (0, 0));
        assert!(transactions.get("x").is_none());
        assert!(transactions.remove("x").is_none());
        assert!(
            transactions
                .expired(Duration::from_secs(1), Duration::from_secs(1))
                .is_empty()
        );
    }
}
