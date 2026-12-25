#![allow(clippy::result_large_err)]
//! The repository of an entity writes the queries of λORM as text (against a fake gateway)

use std::sync::{Arc, Mutex};

use lambdaorm_gateway::{Client, Options, Repository, RepositoryOptions};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Debug, Default, Serialize, Deserialize)]
struct Country {
    iso3: String,
    #[serde(default)]
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    population: Option<i64>,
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

#[tokio::test]
async fn the_queries_of_a_repository_are_text() {
    let (port, bodies) = fake(vec![
        json!([{ "iso3": "ARG", "name": "Argentina" }]),
        json!([{ "iso3": "ARG", "name": "Argentina" }, { "iso3": "BRA", "name": "Brasil" }]),
        json!(2),
        json!([1, 1]),
        json!(1),
        json!(2),
        json!([]),
    ])
    .await;
    let client = Client::connect(&format!("http://127.0.0.1:{port}/lab"), Options::new().api_key("k")).await.unwrap();
    let countries =
        Repository::<Country>::new(&client, "Countries", RepositoryOptions { view: Some("lab.reader".into()), ..Default::default() });

    let first = countries.query().filter("p => p.iso3 == iso3").include("p => p.states").first(json!({ "iso3": "ARG" })).await.unwrap();
    assert_eq!(first.unwrap().name, "Argentina");
    let list = countries.query().filter("p => p.region == 'Americas'").sort("p => p.name").page(1, 10).list(json!({})).await.unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(countries.query().filter("p => p.iso3 == iso3").delete_all(json!({ "iso3": "ARG" })).await.unwrap(), 2);
    let new = Country { iso3: "ARG".into(), population: Some(45), ..Default::default() };
    countries.bulk_insert(&[new], &["p => p.states"]).await.unwrap();
    let renamed = Country { iso3: "ARG".into(), name: "Argentina!".into(), ..Default::default() };
    assert_eq!(countries.update(&renamed, &[]).await.unwrap(), 1);
    let both = [renamed, Country { iso3: "BRA".into(), ..Default::default() }];
    assert_eq!(countries.bulk_delete(&both, &["p => p.states"]).await.unwrap(), 2);
    assert!(countries.query().filter("p => p.iso3 == 'XXX'").first(json!({})).await.unwrap().is_none());

    let bodies = bodies.lock().unwrap();
    let queries: Vec<&str> = bodies.iter().map(|b| b["query"].as_str().unwrap()).collect();
    assert_eq!(
        queries[..6],
        [
            "Countries.first().filter(p => p.iso3 == iso3).include(p => p.states)",
            "Countries.filter(p => p.region == 'Americas').sort(p => p.name).page(1, 10)",
            "Countries.deleteAll().filter(p => p.iso3 == iso3)",
            "Countries.bulkInsert().include(p => p.states)",
            "Countries.update()",
            "Countries.bulkDelete().include(p => p.states)",
        ]
    );
    assert!(bodies.iter().all(|b| b["options"]["view"] == "lab.reader"));
    assert_eq!(bodies[3]["data"][0]["population"], 45);
    assert_eq!(countries.query().map("p => { name: p.name }").text(), "Countries.map(p => { name: p.name })");
}

#[derive(Debug, PartialEq, Deserialize)]
struct Total {
    region: String,
    countries: i64,
}

#[tokio::test]
async fn a_query_of_a_repository_reads_its_result_into_a_type_of_its_own() {
    let rows = json!([{ "region": "Americas", "countries": 57 }, { "region": "Europe", "countries": 53 }]);
    let (port, bodies) = fake(vec![rows.clone(), rows]).await;
    let client = Client::connect(&format!("http://127.0.0.1:{port}/lab"), Options::new().api_key("k")).await.unwrap();
    let countries = Repository::<Country>::new(&client, "Countries", RepositoryOptions::default());

    let totals: Vec<Total> = countries
        .query()
        .having("p => count(p.iso3) > minimum")
        .map("p => { region: p.region, countries: count(p.iso3) }")
        .execute_as(json!({ "minimum": 50 }))
        .await
        .unwrap();
    assert_eq!(totals[0], Total { region: "Americas".into(), countries: 57 });
    let again: Vec<Total> = countries.execute_as(".map(p => { region: p.region, countries: count(p.iso3) })", json!({})).await.unwrap();
    assert_eq!(again.len(), 2);

    let bodies = bodies.lock().unwrap();
    assert_eq!(
        bodies[0]["query"],
        "Countries.having(p => count(p.iso3) > minimum).map(p => { region: p.region, countries: count(p.iso3) })"
    );
    assert_eq!(bodies[0]["data"], json!({ "minimum": 50 }));
}
