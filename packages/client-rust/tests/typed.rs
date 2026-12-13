#![allow(clippy::result_large_err)]
//! The typed queries: the builder of λORM in Rust, its values as variables of the data (against a fake gateway)

use std::sync::{Arc, Mutex};

use lambdaorm_gateway::typed::{avg, count, select, var, Entity, Field, Relation};
use lambdaorm_gateway::{Client, Options, Repository, RepositoryOptions};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

struct Categories;
impl Entity for Categories {
    const NAME: &'static str = "Categories";
}
impl Categories {
    const ID: Field<Categories, i64> = Field::new("id");
    const NAME: Field<Categories, String> = Field::new("name");
}

struct Products;
impl Entity for Products {
    const NAME: &'static str = "Products";
}
impl Products {
    const ID: Field<Products, i64> = Field::new("id");
    const NAME: Field<Products, String> = Field::new("name");
    const PRICE: Field<Products, f64> = Field::new("price");
    const DISCONTINUED: Field<Products, bool> = Field::new("discontinued");
    const CATEGORY: Relation<Products, Categories> = Relation::new("category");
}

struct Orders;
impl Entity for Orders {
    const NAME: &'static str = "Orders";
}
impl Orders {
    const ID: Field<Orders, i64> = Field::new("id");
    const DETAILS: Relation<Orders, OrderDetails> = Relation::new("details");
}

struct OrderDetails;
impl Entity for OrderDetails {
    const NAME: &'static str = "Orders.details";
}
impl OrderDetails {
    const QUANTITY: Field<OrderDetails, i64> = Field::new("quantity");
    const PRODUCT: Relation<OrderDetails, Products> = Relation::new("product");
}

#[derive(Debug, Serialize, Deserialize)]
struct Product {
    id: i64,
    name: String,
}

/// A gateway that answers `answers` in order and keeps the bodies of the requests
async fn fake(answers: Vec<Value>) -> (u16, Arc<Mutex<Vec<Value>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let bodies = Arc::new(Mutex::new(Vec::new()));
    let seen = Arc::clone(&bodies);
    tokio::spawn(async move {
        for answer in answers {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buffer = [0; 8192];
            loop {
                let n = socket.read(&mut buffer).await.unwrap();
                request.extend_from_slice(&buffer[..n]);
                let text = String::from_utf8_lossy(&request).to_string();
                if let Some(end) = text.find("\r\n\r\n") {
                    let length = text[..end]
                        .lines()
                        .find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                        .unwrap_or(0);
                    if request.len() >= end + 4 + length {
                        seen.lock().unwrap().push(serde_json::from_slice(&request[end + 4..end + 4 + length]).unwrap_or(Value::Null));
                        break;
                    }
                }
            }
            let body = answer.to_string();
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(response.as_bytes()).await.unwrap();
        }
    });
    (port, bodies)
}

#[test]
fn the_values_of_a_query_are_variables_of_its_data() {
    let query = Products::filter(
        Products::PRICE.gt(10.0) & (Products::CATEGORY.field(Categories::NAME).eq("Beverages") | !Products::DISCONTINUED.expr()),
    )
    .sort([Products::CATEGORY.field(Categories::NAME).asc(), Products::PRICE.desc()])
    .page(1, 20)
    .build();
    assert_eq!(
        query.text(),
        "Products.filter(p => ((p.price > _v1) && ((p.category.name == _v2) || !(p.discontinued))))\
.sort(p => [asc(p.category.name), desc(p.price)]).page(1, 20)"
    );
    assert_eq!(query.data(json!({ "min": 3 })).unwrap(), json!({ "min": 3, "_v1": 10.0, "_v2": "Beverages" }));
    assert!(query.data(json!([1])).is_err());
}

#[test]
fn functions_maps_and_includes() {
    let query = Products::filter(
        Products::NAME.starts_with("Ch")
            & Products::ID.is_in([1, 2])
            & Products::CATEGORY.field(Categories::ID).is_null()
            & Products::PRICE.between(var("low"), var("high")),
    )
    .having(count(Products::ID).gt(5))
    .map(
        select()
            .named("category", Products::CATEGORY.field(Categories::NAME))
            .named("products", count(Products::ID))
            .named("avg", avg(Products::PRICE)),
    )
    .build();
    assert_eq!(
        query.text(),
        "Products.filter(p => (((startsWith(p.name, _v1) && in(p.id, [_v2, _v3])) && isNull(p.category.id)) && between(p.price, low, high)))\
.having(p => (count(p.id) > _v4)).map(p => {category: p.category.name, products: count(p.id), avg: avg(p.price)})"
    );
    let orders = Orders::filter(Orders::ID.eq(var("id")))
        .include([Orders::DETAILS.with(|d| {
            d.filter((OrderDetails::QUANTITY.expr() * 2).ge(var("total")))
                .sort([OrderDetails::QUANTITY.asc()])
                .include([OrderDetails::PRODUCT.into()])
        })])
        .build();
    assert_eq!(
        orders.text(),
        "Orders.filter(p => (p.id == id)).include(p => p.details.filter(q => ((q.quantity * _v1) >= total))\
.sort(q => asc(q.quantity)).include(q => q.product))"
    );
    assert!(std::panic::catch_unwind(|| var::<i64>("a) || true")).is_err());
}

#[tokio::test]
async fn a_repository_runs_them() {
    let (port, bodies) = fake(vec![json!([{ "id": 1, "name": "Chai" }]), json!(3)]).await;
    let client = Client::connect(&format!("http://127.0.0.1:{port}/lab"), Options::default()).await.unwrap();
    let products = Repository::<Product>::new(&client, "Products", RepositoryOptions::default());
    let rows = products.fetch(&Products::filter(Products::ID.eq(1)), ()).await.unwrap();
    assert_eq!(rows[0].name, "Chai");
    let deleted = products.count(&Products::delete_all().filter(Products::PRICE.lt(1.0)), ()).await.unwrap();
    assert_eq!(deleted, 3);
    let bodies = bodies.lock().unwrap();
    assert_eq!(bodies[0]["query"], "Products.filter(p => (p.id == _v1))");
    assert_eq!(bodies[0]["data"], json!({ "_v1": 1 }));
    assert_eq!(bodies[1]["query"], "Products.deleteAll().filter(p => (p.price < _v1))");
}
