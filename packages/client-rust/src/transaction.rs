//! The interactive transactions of the gateway (G1, gateway ≥ 9.6)

use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::client::{args, to_value, Client, QueryOptions, ScriptOptions};
use crate::error::{Error, ErrorCode, Result};

/// The stage and the view of an interactive transaction (none: those of the connection)
#[derive(Clone, Debug, Default, Serialize)]
pub struct TransactionOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<String>,
}

#[derive(Deserialize)]
struct Begun {
    id: String,
    stage: Option<String>,
    view: Option<String>,
    #[serde(rename = "expiresAt")]
    expires_at: Option<String>,
}

/// An interactive transaction of the gateway (≥ 9.6, with `transactions.enabled` and the action `transaction`; over
/// http(s), ws(s) and MCP): its executes and scripts see what it wrote, until [`Transaction::commit`] or
/// [`Transaction::rollback`]. It holds a connection of the source in the gateway: end it ([`Client::transaction`]
/// does).
pub struct Transaction {
    client: Client,
    id: String,
    stage: Option<String>,
    view: Option<String>,
    expires_at: Option<String>,
    ended: AtomicBool,
}

impl Client {
    /// Begins an interactive transaction.
    pub async fn begin(&self, options: Option<&TransactionOptions>) -> Result<Transaction> {
        let mut o = options.cloned().unwrap_or_default();
        if !o.stage.as_deref().is_some_and(|s| !s.is_empty()) {
            o.stage = self.default_stage().map(str::to_string);
        }
        let begun: Begun = self.call_as("transactionBegin", args(vec![("stage", json!(o.stage)), ("view", json!(o.view))])).await?;
        Ok(Transaction {
            client: self.clone(),
            id: begun.id,
            stage: begun.stage,
            view: begun.view,
            expires_at: begun.expires_at,
            ended: AtomicBool::new(false),
        })
    }

    /// Runs `work` in an interactive transaction, as `orm.transaction` of @lambdaorm/lib: committed when it returns
    /// `Ok`, rolled back when it returns an error (that error is returned).
    ///
    /// ```no_run
    /// # async fn f(client: lambdaorm_gateway::Client) -> lambdaorm_gateway::Result<()> {
    /// client
    ///     .transaction(None, |tx| async move {
    ///         tx.execute("Categories.insert()", serde_json::json!({ "name": "Tea" }), None).await?;
    ///         Ok(())
    ///     })
    ///     .await
    /// # }
    /// ```
    pub async fn transaction<T, F, Fut>(&self, options: Option<&TransactionOptions>, work: F) -> Result<T>
    where
        F: FnOnce(Arc<Transaction>) -> Fut,
        Fut: Future<Output = Result<T>>,
    {
        let tx = Arc::new(self.begin(options).await?);
        match work(Arc::clone(&tx)).await {
            Ok(value) => {
                if !tx.ended() {
                    tx.commit().await?;
                }
                Ok(value)
            }
            Err(error) => {
                let _ = tx.rollback().await;
                Err(error)
            }
        }
    }
}

impl Transaction {
    /// Its id in the gateway
    pub fn id(&self) -> &str {
        &self.id
    }

    /// Its stage
    pub fn stage(&self) -> Option<&str> {
        self.stage.as_deref()
    }

    /// Its view
    pub fn view(&self) -> Option<&str> {
        self.view.as_deref()
    }

    /// When the gateway rolls it back if it is idle
    pub fn expires_at(&self) -> Option<&str> {
        self.expires_at.as_deref()
    }

    /// It was committed or rolled back
    pub fn ended(&self) -> bool {
        self.ended.load(Ordering::SeqCst)
    }

    fn open(&self) -> Result<()> {
        if self.ended() {
            return Err(Error::new(ErrorCode::Invalid, format!("the transaction {} already ended", self.id)));
        }
        Ok(())
    }

    /// Runs a query in the transaction: its result as JSON. [`Transaction::execute_as`] decodes it into a type.
    pub async fn execute(&self, query: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<Value> {
        self.execute_as(query, data, options).await
    }

    /// Runs a query in the transaction and decodes its result into T.
    pub async fn execute_as<T: DeserializeOwned>(&self, query: &str, data: impl Serialize, options: Option<&QueryOptions>) -> Result<T> {
        self.open()?;
        let options = options.map(|o| to_value(o, "the options")).transpose()?.unwrap_or(Value::Null);
        let a = args(vec![
            ("query", json!(query)),
            ("data", to_value(data, "the data")?),
            ("options", options),
            ("transaction", json!(self.id)),
        ]);
        self.client.call_as("execute", a).await
    }

    /// Runs a script in the transaction (the gateway needs `scripts.enabled`).
    pub async fn execute_script(&self, script: &str, data: impl Serialize, options: Option<&ScriptOptions>) -> Result<Value> {
        self.open()?;
        let options = options.map(|o| to_value(o, "the options")).transpose()?.unwrap_or(Value::Null);
        let a = args(vec![
            ("script", json!(script)),
            ("data", to_value(data, "the data")?),
            ("options", options),
            ("transaction", json!(self.id)),
        ]);
        self.client.call("executeScript", a).await
    }

    /// Makes what it wrote durable, and ends it.
    pub async fn commit(&self) -> Result<()> {
        self.open()?;
        self.ended.store(true, Ordering::SeqCst);
        self.client.call("transactionCommit", args(vec![("id", json!(self.id))])).await.map(|_| ())
    }

    /// Undoes what it wrote, and ends it (nothing when it already ended).
    pub async fn rollback(&self) -> Result<()> {
        if self.ended.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        self.client.call("transactionRollback", args(vec![("id", json!(self.id))])).await.map(|_| ())
    }
}
