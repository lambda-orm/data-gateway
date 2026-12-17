//! The documentation an agent reads from the MCP of a schema (docs/AI_MCP_TOOL_WORK.md §9): short guides written for an
//! agent (lambdaorm://guide/<name>) and the English pages of the wiki (lambdaorm://docs/<section>/<page>, copied by
//! scripts/sync-docs.py into assets/docs/), embedded in the binary — offline, and of the version of the gateway that
//! answers. Served as resources, searched by docs_search and read by docs_read.

use serde_json::{Value, json};

use super::docs_pages::PAGES;

/// A page of documentation
pub struct Page {
    /// for a page of the wiki, its section and name (`queries/Select`); for a guide, `guide/<name>`
    pub name: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub text: &'static str,
}

/// The guides written for an agent: the way in, each one points to the pages that go further
pub const GUIDES: &[Page] = &[
    Page {
        name: "guide/start",
        title: "Start here",
        description: "Read first: what λORM and the gateway are, the first five calls, the query language in one box (SQL → λORM), where everything else is, the rules",
        text: include_str!("../../assets/guides/start.md"),
    },
    Page {
        name: "guide/work",
        title: "Working on a schema through its MCP",
        description: "Work as a person in the IDE: evaluate the model, save diagrams, queries and scripts in the workbench, change the model and the databases, projects",
        text: include_str!("../../assets/guides/work.md"),
    },
    Page {
        name: "guide/expressions",
        title: "The λORM query language",
        description: "Select, filters, aggregations, include, functions, writes: what orm_execute takes",
        text: include_str!("../../assets/expressions-guide.md"),
    },
    Page {
        name: "guide/schema",
        title: "The lambdaORM.yaml",
        description: "Its sections (domain, application, infrastructure), properties, relations, and how model_patch changes them",
        text: include_str!("../../assets/guides/schema.md"),
    },
    Page {
        name: "guide/scripts",
        title: "Scripts (3xpr)",
        description: "Programs that run several queries in one transaction: orm_execute_script, saved and named scripts",
        text: include_str!("../../assets/guides/scripts.md"),
    },
];

fn uri_of(page: &Page) -> String {
    if page.name.starts_with("guide/") {
        format!("lambdaorm://{}", page.name)
    } else {
        format!("lambdaorm://docs/{}", page.name)
    }
}

fn all() -> impl Iterator<Item = &'static Page> {
    GUIDES.iter().chain(PAGES.iter())
}

/// The resources of the documentation, for resources/list
pub fn resources() -> Vec<Value> {
    all()
        .map(|p| {
            json!({
                "uri": uri_of(p),
                "name": p.name,
                "title": p.title,
                "description": p.description,
                "mimeType": "text/markdown"
            })
        })
        .collect()
}

/// A page by its URI (lambdaorm://guide/…, lambdaorm://docs/…) or its name (queries/Select, guide/schema)
pub fn page(uri_or_name: &str) -> Option<&'static Page> {
    let name = uri_or_name
        .strip_prefix("lambdaorm://docs/")
        .or_else(|| uri_or_name.strip_prefix("lambdaorm://"))
        .unwrap_or(uri_or_name)
        .trim_end_matches(".md");
    all().find(|p| p.name == name || p.name.eq_ignore_ascii_case(name))
}

/// The answer of docs_read, and the content of resources/read
pub fn read(uri_or_name: &str) -> Option<Value> {
    page(uri_or_name)
        .map(|p| json!({ "uri": uri_of(p), "title": p.title, "mimeType": "text/markdown", "text": p.text }))
}

fn words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric() && c != '_')
        .filter(|w| w.chars().count() > 1)
        .map(str::to_lowercase)
        .collect()
}

/// The pages that best match a text: by its words in the title (most), the headings, the description and the body;
/// each with its URI, its title and the lines where the words are
pub fn search(text: &str, section: Option<&str>, limit: usize) -> Value {
    let wanted = words(text);
    if wanted.is_empty() {
        return json!({ "results": [], "total": 0 });
    }
    let phrase = text.trim().to_lowercase();
    let mut scored: Vec<(f64, &Page, Vec<String>)> = all()
        .filter(|p| section.is_none_or(|s| p.name.starts_with(&format!("{s}/"))))
        .filter_map(|p| {
            let title = p.title.to_lowercase();
            let description = p.description.to_lowercase();
            let body = p.text.to_lowercase();
            let mut score = 0.0;
            let mut found_all = true;
            for w in &wanted {
                let in_title = title.contains(w.as_str());
                let in_headings = p
                    .text
                    .lines()
                    .filter(|l| l.starts_with('#'))
                    .any(|l| l.to_lowercase().contains(w.as_str()));
                let times = body.matches(w.as_str()).count();
                if times == 0 && !in_title {
                    found_all = false;
                }
                score += if in_title { 10.0 } else { 0.0 }
                    + if in_headings { 4.0 } else { 0.0 }
                    + if description.contains(w.as_str()) { 2.0 } else { 0.0 }
                    + (1.0 + times as f64).ln();
            }
            if wanted.len() > 1 && body.contains(&phrase) {
                score += 8.0;
            }
            if found_all {
                score *= 2.0;
            }
            if p.name.starts_with("guide/") {
                score *= 1.2;
            }
            // the lines that hold the most words: where to look in the page
            let mut lines: Vec<(usize, &str)> = p
                .text
                .lines()
                .filter(|l| !l.trim().is_empty())
                .map(|l| {
                    let lower = l.to_lowercase();
                    (wanted.iter().filter(|w| lower.contains(w.as_str())).count(), l)
                })
                .filter(|(n, _)| *n > 0)
                .collect();
            lines.sort_by_key(|l| std::cmp::Reverse(l.0));
            let snippets: Vec<String> = lines
                .into_iter()
                .take(3)
                .map(|(_, l)| {
                    let l = l.trim();
                    if l.chars().count() > 220 {
                        format!("{}…", l.chars().take(219).collect::<String>())
                    } else {
                        l.to_owned()
                    }
                })
                .collect();
            (score > 0.0 && (found_all || !snippets.is_empty())).then_some((score, p, snippets))
        })
        .collect();
    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let total = scored.len();
    let results: Vec<Value> = scored
        .into_iter()
        .take(limit)
        .map(|(score, p, snippets)| {
            json!({
                "uri": uri_of(p),
                "title": p.title,
                "description": p.description,
                "score": (score * 10.0).round() / 10.0,
                "snippets": snippets
            })
        })
        .collect();
    json!({ "results": results, "total": total })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_page_is_there_and_has_a_title() {
        assert!(PAGES.len() > 50, "the pages of the wiki: run scripts/sync-docs.py");
        for p in all() {
            assert!(!p.title.is_empty() && !p.text.is_empty(), "{}", p.name);
            assert!(read(&uri_of(p)).is_some(), "{}", p.name);
        }
        let mut names: Vec<&str> = all().map(|p| p.name).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), GUIDES.len() + PAGES.len(), "a page twice");
    }

    #[test]
    fn pages_by_uri_or_name() {
        assert_eq!(
            page("lambdaorm://docs/queries/Select").map(|p| p.name),
            Some("queries/Select")
        );
        assert_eq!(page("queries/select.md").map(|p| p.name), Some("queries/Select"));
        assert_eq!(page("lambdaorm://guide/schema").map(|p| p.name), Some("guide/schema"));
        assert_eq!(
            page("guide/expressions").map(|p| p.title),
            Some("The λORM query language")
        );
        assert!(page("lambdaorm://docs/nope").is_none());
    }

    #[test]
    fn a_search_finds_the_page() {
        let found = search("relation target", None, 5);
        let uris: Vec<&str> = found["results"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|r| r["uri"].as_str())
            .collect();
        assert!(uris.iter().any(|u| u.contains("schema")), "{uris:?}");
        let include = search("include", Some("queries"), 3);
        assert_eq!(include["results"][0]["uri"], "lambdaorm://docs/queries/Include");
        assert!(
            include["results"][0]["snippets"]
                .as_array()
                .is_some_and(|s| !s.is_empty())
        );
        assert_eq!(search("  ", None, 5)["total"], 0);
    }
}
