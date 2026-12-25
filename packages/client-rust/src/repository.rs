//! The repository of an entity: the methods of λORM's Repository, each one a query of λORM the gateway runs

use std::marker::PhantomData;

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::client::{Client, QueryOptions};
use crate::error::Result;

/// Where the queries of a repository run: the stage and the view of the schema (none: the connection's, the first)
#[derive(Clone, Debug, Default)]
pub struct RepositoryOptions {
    pub stage: Option<String>,
    pub view: Option<String>,
}

/// The repository of an entity on a connection to the gateway: the methods of λORM's Repository (`insert`, `update`,
/// `list`, `first`…, and `query`), each one a query of λORM the gateway runs with the permissions of the credential.
/// T is the type of the entity: the result of a query is read into it.
///
/// ```no_run
/// # #[derive(serde::Serialize, serde::Deserialize)] struct Country { iso3: String }
/// # async fn f(client: lambdaorm_gateway::Client) -> lambdaorm_gateway::Result<()> {
/// use lambdaorm_gateway::{Repository, RepositoryOptions};
/// let countries = Repository::<Country>::new(&client, "Countries", RepositoryOptions::default());
/// let argentina = countries
///     .query()
///     .filter("p => p.iso3 == iso3")
///     .include("p => p.states")
///     .first(serde_json::json!({ "iso3": "ARG" }))
///     .await?;
/// # Ok(()) }
/// ```
pub struct Repository<T> {
    /// The name of the entity in the domain
    pub name: String,
    client: Client,
    options: RepositoryOptions,
    entity: PhantomData<fn() -> T>,
}

impl<T> Clone for Repository<T> {
    fn clone(&self) -> Self {
        Repository { name: self.name.clone(), client: self.client.clone(), options: self.options.clone(), entity: PhantomData }
    }
}

impl<T: Serialize + DeserializeOwned> Repository<T> {
    /// The repository of the entity `name` on a connection
    pub fn new(client: &Client, name: &str, options: RepositoryOptions) -> Self {
        Repository { name: name.to_owned(), client: client.clone(), options, entity: PhantomData }
    }

    /// The connection the repository runs on
    pub fn client(&self) -> &Client {
        &self.client
    }

    pub(crate) fn query_options(&self) -> Option<QueryOptions> {
        if self.options.stage.is_none() && self.options.view.is_none() {
            return None;
        }
        Some(QueryOptions { stage: self.options.stage.clone(), view: self.options.view.clone(), ..Default::default() })
    }

    /// Runs a query of the entity given after its name: `.filter(p => p.id == id)`
    pub async fn execute(&self, query: &str, data: impl Serialize) -> Result<Value> {
        self.client.execute(&format!("{}{query}", self.name), data, self.query_options().as_ref()).await
    }

    /// Runs a query of the entity given after its name and reads its result into R (the rows of a `map`, a count…)
    pub async fn execute_as<R: DeserializeOwned>(&self, query: &str, data: impl Serialize) -> Result<R> {
        self.client.execute_as(&format!("{}{query}", self.name), data, self.query_options().as_ref()).await
    }

    /// A query of the entity built by its clauses: `filter`, `include`, `having`, `map`, `sort`, `page`
    pub fn query(&self) -> Query<T> {
        Query { repository: self.clone(), clauses: Vec::new() }
    }

    /// Runs a typed query (`Countries::filter(…)`, the builder of `typed`) with the variables of `data` (`()`:
    /// none): its result as it comes
    pub async fn run<E>(&self, query: &crate::typed::Query<E>, data: impl Serialize) -> Result<Value> {
        let built = query.build();
        self.client.execute(built.text(), built.data(data)?, self.query_options().as_ref()).await
    }

    /// Runs a typed query and reads its rows into T
    pub async fn fetch<E>(&self, query: &crate::typed::Query<E>, data: impl Serialize) -> Result<Vec<T>> {
        self.fetch_as(query, data).await
    }

    /// Runs a typed query and reads its result into R (the shape of its `map`)
    pub async fn fetch_as<E, R: DeserializeOwned>(&self, query: &crate::typed::Query<E>, data: impl Serialize) -> Result<R> {
        let built = query.build();
        self.client.execute_as(built.text(), built.data(data)?, self.query_options().as_ref()).await
    }

    /// Runs a typed query of a write (`Countries::delete_all()`, `update_all`…): the number of rows
    pub async fn count<E>(&self, query: &crate::typed::Query<E>, data: impl Serialize) -> Result<i64> {
        self.run(query, data).await.map(|v| count(&v))
    }

    fn with(&self, include: &[&str]) -> Query<T> {
        let mut query = self.query();
        for predicate in include.iter().filter(|p| !p.is_empty()) {
            query = query.include(predicate);
        }
        query
    }

    /// Inserts an entity (with the relations of `include`): what λORM answers, its keys
    pub async fn insert(&self, entity: &T, include: &[&str]) -> Result<Value> {
        self.with(include).action("insert()", entity).await
    }

    /// Inserts several entities (with the relations of `include`)
    pub async fn bulk_insert(&self, entities: &[T], include: &[&str]) -> Result<Value> {
        self.with(include).action("bulkInsert()", entities).await
    }

    /// Updates an entity by its key (with the relations of `include`): the number of rows
    pub async fn update(&self, entity: &T, include: &[&str]) -> Result<i64> {
        self.with(include).action("update()", entity).await.map(|v| count(&v))
    }

    /// Updates or inserts an entity (with the relations of `include`): the number of rows
    pub async fn merge(&self, entity: &T, include: &[&str]) -> Result<i64> {
        self.with(include).action("merge()", entity).await.map(|v| count(&v))
    }

    /// Inserts or updates an entity (with the relations of `include`): the number of rows
    pub async fn upsert(&self, entity: &T, include: &[&str]) -> Result<i64> {
        self.with(include).action("upsert()", entity).await.map(|v| count(&v))
    }

    /// Deletes an entity by its key (with the relations of `include`): the number of rows
    pub async fn delete(&self, entity: &T, include: &[&str]) -> Result<i64> {
        self.with(include).action("delete()", entity).await.map(|v| count(&v))
    }

    /// Deletes several entities by their keys (with the relations of `include`): the number of rows
    pub async fn bulk_delete(&self, entities: &[T], include: &[&str]) -> Result<i64> {
        self.with(include).action("bulkDelete()", entities).await.map(|v| count(&v))
    }

    /// Updates or inserts several entities
    pub async fn bulk_merge(&self, entities: &[T], include: &[&str]) -> Result<Value> {
        self.with(include).action("bulkMerge()", entities).await
    }

    /// Every entity (as `query().list`)
    pub async fn list(&self, data: impl Serialize) -> Result<Vec<T>> {
        self.query().list(data).await
    }
}

/// A query of an entity, built by its clauses (in the order of λORM: filter, include, having, map, sort, page) as
/// texts of λORM: `p => p.iso3 == iso3`. It runs with an action: `execute`, `list`, `first`, `delete_all`,
/// `update_all`…
pub struct Query<T> {
    repository: Repository<T>,
    clauses: Vec<String>,
}

impl<T: Serialize + DeserializeOwned> Query<T> {
    fn clause(mut self, name: &str, predicate: &str) -> Self {
        self.clauses.push(format!(".{name}({predicate})"));
        self
    }

    /// Keeps the rows of a predicate: `p => p.region == region`
    pub fn filter(self, predicate: &str) -> Self {
        self.clause("filter", predicate)
    }

    /// Brings the relations: `p => p.states`, `p => [p.states, p.region]`, `p => p.states.filter(s => …)`
    pub fn include(self, predicate: &str) -> Self {
        self.clause("include", predicate)
    }

    /// Filters the groups of a `map` with aggregates
    pub fn having(self, predicate: &str) -> Self {
        self.clause("having", predicate)
    }

    /// What each row answers: `p => { name: p.name, count: count(1) }`
    pub fn map(self, predicate: &str) -> Self {
        self.clause("map", predicate)
    }

    /// Orders the rows: `p => p.name`, `p => [p.region, desc(p.name)]`
    pub fn sort(self, predicate: &str) -> Self {
        self.clause("sort", predicate)
    }

    /// A page of the rows: its number (from 1) and its size
    pub fn page(mut self, page: u32, records: u32) -> Self {
        self.clauses.push(format!(".page({page}, {records})"));
        self
    }

    /// The query of λORM the gateway runs: `Countries.filter(p => p.iso3 == iso3).include(p => p.states)`
    pub fn text(&self) -> String {
        format!("{}{}", self.repository.name, self.clauses.concat())
    }

    fn with_action(&self, action: &str) -> String {
        format!("{}.{action}{}", self.repository.name, self.clauses.concat())
    }

    async fn action(&self, action: &str, data: impl Serialize) -> Result<Value> {
        let r = &self.repository;
        r.client.execute(&self.with_action(action), data, r.query_options().as_ref()).await
    }

    /// Runs the query: its result as it comes (a `map` answers other shapes than T)
    pub async fn execute(&self, data: impl Serialize) -> Result<Value> {
        let r = &self.repository;
        r.client.execute(&self.text(), data, r.query_options().as_ref()).await
    }

    /// Runs the query and reads its result into R: the rows of a `map` into a type of their own
    ///
    /// ```ignore
    /// #[derive(Deserialize)]
    /// struct Total { country: String, states: i64 }
    /// let totals: Vec<Total> = states.query().having("p => count(p.id) > minimum")
    ///     .map("p => { country: p.country.name, states: count(p.id) }").execute_as(json!({ "minimum": 30 })).await?;
    /// ```
    pub async fn execute_as<R: DeserializeOwned>(&self, data: impl Serialize) -> Result<R> {
        let r = &self.repository;
        r.client.execute_as(&self.text(), data, r.query_options().as_ref()).await
    }

    /// Runs the query and reads its rows into T
    pub async fn list(&self, data: impl Serialize) -> Result<Vec<T>> {
        let r = &self.repository;
        r.client.execute_as(&self.text(), data, r.query_options().as_ref()).await
    }

    /// The first row of the query, None when there is none
    pub async fn first(&self, data: impl Serialize) -> Result<Option<T>> {
        let r = &self.repository;
        let rows: Vec<T> = r.client.execute_as(&self.with_action("first()"), data, r.query_options().as_ref()).await?;
        Ok(rows.into_iter().next())
    }

    /// Deletes the rows of the query (its `filter`): the number of rows
    pub async fn delete_all(&self, data: impl Serialize) -> Result<i64> {
        self.action("deleteAll()", data).await.map(|v| count(&v))
    }

    /// Sets what `set` says in the rows of the query (its `filter`): `p => { name: concat(p.name, '!') }`
    pub async fn update_all(&self, set: &str, data: impl Serialize) -> Result<i64> {
        self.action(&format!("updateAll({set})"), data).await.map(|v| count(&v))
    }

    /// Inserts an entity with the relations of the query's `include`
    pub async fn insert(&self, entity: &T) -> Result<Value> {
        self.action("insert()", entity).await
    }

    /// Inserts several entities with the relations of the query's `include`
    pub async fn bulk_insert(&self, entities: &[T]) -> Result<Value> {
        self.action("bulkInsert()", entities).await
    }
}

/// A result of λORM that is a number of rows (a number, or a list of them)
fn count(result: &Value) -> i64 {
    match result {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)).unwrap_or(0),
        Value::Array(items) => items.iter().map(count).sum(),
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_number_of_rows() {
        assert_eq!(count(&json!(2)), 2);
        assert_eq!(count(&json!(1.0)), 1);
        assert_eq!(count(&json!([1, 1, 2])), 4);
        assert_eq!(count(&json!({ "id": 1 })), 0);
    }
}
