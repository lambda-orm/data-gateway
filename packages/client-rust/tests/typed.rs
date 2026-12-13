#![allow(clippy::result_large_err)]
//! The typed queries write the text of λORM with the metamodels of the entities (against a fake gateway)

use std::sync::{Arc, Mutex};

use lambdaorm_gateway::typed::{count, var, Condition, Date, Entity, List, Many, Number, Path, Projection, Text};
use lambdaorm_gateway::{Client, Options, Repository, RepositoryOptions};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Clone)]
struct QCategory {
    e: Entity,
    id: Number,
    name: Text,
}

impl QCategory {
    fn new(path: &str) -> Self {
        let e = Entity::new(path);
        QCategory { id: e.number("id"), name: e.text("name"), e }
    }
}

impl Path for QCategory {
    fn entity(&self) -> &Entity {
        &self.e
    }
}

#[derive(Clone)]
struct QProduct {
    e: Entity,
    id: Number,
    name: Text,
    price: Number,
    discontinued: Condition,
}

impl QProduct {
    fn new(path: &str) -> Self {
        let e = Entity::new(path);
        QProduct { id: e.number("id"), name: e.text("name"), price: e.number("price"), discontinued: e.bool("discontinued"), e }
    }

    fn category(&self) -> QCategory {
        QCategory::new(&self.e.at("category"))
    }
}

impl Path for QProduct {
    fn entity(&self) -> &Entity {
        &self.e
    }
}

#[derive(Clone)]
struct QOrder {
    e: Entity,
    order_date: Date,
}

impl QOrder {
    fn new(path: &str) -> Self {
        let e = Entity::new(path);
        QOrder { order_date: e.date("orderDate"), e }
    }

    fn details(&self) -> List<QDetail> {
        List::new(&self.e.at("details"), QDetail::new)
    }
}

#[derive(Clone)]
struct QDetail {
    e: Entity,
    quantity: Number,
}

impl QDetail {
    fn new(path: &str) -> Self {
        let e = Entity::new(path);
        QDetail { quantity: e.number("quantity"), e }
    }

    fn product(&self) -> QProduct {
        QProduct::new(&self.e.at("product"))
    }
}

impl Path for QDetail {
    fn entity(&self) -> &Entity {
        &self.e
    }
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

async fn client(port: u16) -> Client {
    Client::connect(&format!("http://127.0.0.1:{port}/lab"), Options::default()).await.unwrap()
}

#[tokio::test]
async fn conditions_write_their_values_as_variables() {
    let products = Repository::<Product>::new(&client(1).await, "Products", RepositoryOptions::default());
    let q = products
        .typed(QProduct::new)
        .filter(|p| p.price.gt(10) & (p.category().name.eq("Beverages") | !p.discontinued.clone()))
        .sort(|p| Many::of([p.category().name.asc(), p.price.desc()]))
        .page(1, 20);
    assert_eq!(
        q.text(),
        "Products.filter(p => p.price > _v1 && (p.category.name == _v2 || !p.discontinued)).sort(p => [p.category.name, desc(p.price)]).page(1, 20)"
    );
    assert_eq!(q.data(json!({ "min": 3 })).unwrap(), json!({ "min": 3, "_v1": 10, "_v2": "Beverages" }));
    assert!(q.data(json!([1])).is_err());
}

#[tokio::test]
async fn functions_maps_and_includes() {
    let c = client(1).await;
    let products = Repository::<Product>::new(&c, "Products", RepositoryOptions::default());
    let q = products
        .typed(QProduct::new)
        .filter(|p| {
            p.name.upper().starts_with("CH")
                & p.id.in_(vec![1, 2])
                & p.category().id.eq(None::<i64>)
                & p.price.between(var("low"), var("high"))
        })
        .having(|p| p.price.max().gt(50))
        .map(|p| Projection::of("category", &p.category().name).and("products", count()).and("avg", p.price.avg().round(2)));
    assert_eq!(
        q.text(),
        "Products.filter(p => startsWith(upper(p.name), _v1) && in(p.id, _v2) && isNull(p.category.id) && between(p.price, low, high))\
.having(p => max(p.price) > _v3).map(p => { category: p.category.name, products: count(1), avg: round(avg(p.price), _v4) })"
    );
    let orders = Repository::<Product>::new(&c, "Orders", RepositoryOptions::default());
    let o = orders.typed(QOrder::new).filter(|o| o.order_date.year().eq(1997)).include(|o| {
        o.details().filter(|d| (&d.quantity * &d.product().price).ge(var("total"))).sort(|d| d.quantity.asc()).include(|d| d.product())
    });
    assert_eq!(
        o.text(),
        "Orders.filter(p => year(p.orderDate) == _v1)\
.include(p => p.details.filter(q1 => (q1.quantity * q1.product.price) >= total).sort(q2 => q2.quantity).include(q3 => q3.product))"
    );
    assert!(std::panic::catch_unwind(|| var("a) || true")).is_err());
}

#[tokio::test]
async fn it_runs_with_its_values_in_the_data() {
    let (port, bodies) = fake(vec![json!([{ "id": 1, "name": "Chai" }]), json!(3)]).await;
    let products = Repository::<Product>::new(&client(port).await, "Products", RepositoryOptions::default());
    let first = products.typed(QProduct::new).filter(|p| p.id.eq(1)).first().await.unwrap().unwrap();
    assert_eq!(first.name, "Chai");
    let deleted = products.typed(QProduct::new).filter(|p| p.price.lt(1)).delete_all().await.unwrap();
    assert_eq!(deleted, 3);
    let bodies = bodies.lock().unwrap();
    assert_eq!(bodies[0]["query"], "Products.filter(p => p.id == _v1)");
    assert_eq!(bodies[0]["data"], json!({ "_v1": 1 }));
    assert_eq!(bodies[1]["query"], "Products.deleteAll().filter(p => p.price < _v1)");
}
