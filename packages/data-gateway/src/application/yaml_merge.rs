//! The text of a lambdaORM.yaml with a new value, keeping the comments, the order and the style of what didn't change
//! (orig: `yamlMerge.ts` of @lambdaorm/data-gateway-node, on the `Document` of `yaml`).
//!
//! The text is read with the positions of its nodes; the old value and the new one are compared node by node (maps key
//! by key, lists of named items, the entities, properties, sources…, by their name, other lists by position) and only
//! what changed is written over the original text: a scalar in its place and its style, a pair or an item removed with
//! its lines (and the comments right above it), a new one inserted after its neighbour with the indentation the file
//! uses. What can't be changed in place (a flow collection, a scalar that becomes a map) is written again whole, with
//! its key. The result is read again: if it is not the new value, the whole file is written from the value.

use saphyr_parser::{Event, Parser, ScalarStyle};
use serde_json::{Map, Value};

/// The schema of a YAML read as a value, as λORM takes it from its file: a scalar the user wrote without quotes is also
/// a string where the schema has one (`default: 0`), what a value alone (`serde_json::from_value`) refuses.
pub fn schema_of(value: &Value) -> Result<lambdaorm_base::Schema, serde_yaml_ng::Error> {
    serde_yaml_ng::from_str(&serde_yaml_ng::to_string(value)?)
}

/// A node of the text: where it is (bytes) and what it holds
struct Node {
    kind: Kind,
    start: usize,
    /// the end of its last content (a block collection ends at the end of its last value)
    end: usize,
}

enum Kind {
    Scalar(ScalarStyle),
    Map { pairs: Vec<Pair>, flow: bool },
    Seq { items: Vec<Node>, flow: bool },
    Alias,
}

struct Pair {
    key: String,
    key_start: usize,
    key_end: usize,
    value: Node,
}

/// Where a node is written from: what replaces it starts after the colon of its key, or after the dash of its item
#[derive(Clone, Copy)]
enum Place {
    Root,
    Value { after_colon: usize, key_col: usize },
    Item { after_dash: usize, dash_col: usize },
}

/// Something this module doesn't change in place: the node that holds it is written again
struct Unsupported;

/// How the file writes what is new: the width of its indentation, its lists under their key (indented or in its
/// column), and spaces inside { } and [ ]
#[derive(Clone, Copy)]
struct Style {
    indent: usize,
    indented_seq: bool,
    /// spaces inside { }, and inside [ ]
    padded: (bool, bool),
}

struct Text<'a> {
    text: &'a str,
    style: Style,
}

/// The text with the value, keeping what didn't change
pub fn merge(text: &str, value: &Value) -> String {
    let old: Option<Value> = serde_yaml_ng::from_str(text).ok();
    if old.as_ref() == Some(value) {
        return text.to_owned();
    }
    let style = style_of(text);
    if let (Some(old), Some(root)) = (old, parse(text)) {
        let t = Text { text, style };
        let mut edits = Vec::new();
        if t.update(&root, &old, value, Place::Root, &mut edits).is_ok()
            && let Some(merged) = apply(text, edits)
            && serde_yaml_ng::from_str::<Value>(&merged).ok().as_ref() == Some(value)
        {
            return merged;
        }
    }
    render(value, style)
}

/// The whole file from the value, in the style given
fn render(value: &Value, style: Style) -> String {
    let t = Text { text: "", style };
    let written = match value {
        Value::Object(m) if !m.is_empty() => t.block(value, 0, true),
        Value::Array(a) if !a.is_empty() => t.block(value, 0, true),
        _ => t.inline(value, 0),
    } + "\n";
    if serde_yaml_ng::from_str::<Value>(&written).ok().as_ref() == Some(value) {
        written
    } else {
        serde_yaml_ng::to_string(value).unwrap_or_default()
    }
}

// ─── reading ─────────────────────────────────────────────────────────────────────────────────────────────────────────

fn parse(text: &str) -> Option<Node> {
    // the positions are in characters: to bytes
    let bytes: Vec<usize> = text
        .char_indices()
        .map(|(b, _)| b)
        .chain(std::iter::once(text.len()))
        .collect();
    let at = |index: usize| bytes.get(index).copied().unwrap_or(text.len());
    let mut events = Vec::new();
    for item in Parser::new_from_str(text) {
        let (event, span) = item.ok()?;
        events.push((event, at(span.start.index()), at(span.end.index())));
    }
    let mut reader = Reader { text, events, pos: 0 };
    // StreamStart, DocumentStart, the node, DocumentEnd, StreamEnd: one document
    if !matches!(reader.next()?.0, Event::StreamStart) || !matches!(reader.next()?.0, Event::DocumentStart(_)) {
        return None;
    }
    let root = reader.node()?;
    if !matches!(reader.next()?.0, Event::DocumentEnd) || !matches!(reader.next()?.0, Event::StreamEnd) {
        return None;
    }
    Some(root)
}

struct Reader<'a> {
    text: &'a str,
    events: Vec<(Event<'a>, usize, usize)>,
    pos: usize,
}

impl<'a> Reader<'a> {
    fn next(&mut self) -> Option<(Event<'a>, usize, usize)> {
        let item = self.events.get(self.pos).cloned();
        self.pos += 1;
        item
    }

    fn node(&mut self) -> Option<Node> {
        let (event, start, end) = self.next()?;
        match event {
            Event::Scalar(_, style, _, _) => {
                let end = if matches!(style, ScalarStyle::Literal | ScalarStyle::Folded) {
                    // a block scalar takes the blank lines after it
                    start + self.text[start..end].trim_end().len()
                } else {
                    end
                };
                Some(Node {
                    kind: Kind::Scalar(style),
                    start,
                    end,
                })
            }
            Event::Alias(_) => Some(Node {
                kind: Kind::Alias,
                start,
                end,
            }),
            Event::MappingStart(..) => {
                let flow = end > start;
                let mut pairs = Vec::new();
                loop {
                    if matches!(self.events.get(self.pos)?.0, Event::MappingEnd) {
                        let (_, _, close) = self.next()?;
                        let last = pairs.last().map(|p: &Pair| p.value.end.max(p.key_end)).unwrap_or(start);
                        return Some(Node {
                            kind: Kind::Map { pairs, flow },
                            start,
                            end: if flow { close } else { last },
                        });
                    }
                    let (key, key_start, key_end) = match self.next()? {
                        (Event::Scalar(key, ..), s, e) => (key.into_owned(), s, e),
                        _ => return None,
                    };
                    let value = self.node()?;
                    pairs.push(Pair {
                        key,
                        key_start,
                        key_end,
                        value,
                    });
                }
            }
            Event::SequenceStart(..) => {
                let flow = end > start;
                let mut items = Vec::new();
                loop {
                    if matches!(self.events.get(self.pos)?.0, Event::SequenceEnd) {
                        let (_, _, close) = self.next()?;
                        let last = items.last().map(|n: &Node| n.end).unwrap_or(start);
                        return Some(Node {
                            kind: Kind::Seq { items, flow },
                            start,
                            end: if flow { close } else { last },
                        });
                    }
                    items.push(self.node()?);
                }
            }
            _ => None,
        }
    }
}

/// The indentation of the file, its lists and its brackets
fn style_of(text: &str) -> Style {
    let lines: Vec<&str> = text.lines().collect();
    let depth = |s: &str| s.len() - s.trim_start().len();
    let (mut indented, mut in_column) = (0, 0);
    let mut widths = std::collections::BTreeMap::<usize, usize>::new();
    for (i, line) in lines.iter().enumerate() {
        let Some(next) = lines.get(i + 1) else { break };
        let trimmed = line.trim_end();
        if trimmed.trim_start().starts_with('#') || !trimmed.ends_with(':') {
            continue;
        }
        let next_trimmed = next.trim_start();
        if next_trimmed.starts_with("- ") || *next_trimmed == *"-" {
            match depth(next).cmp(&depth(line)) {
                std::cmp::Ordering::Greater => indented += 1,
                std::cmp::Ordering::Equal => in_column += 1,
                std::cmp::Ordering::Less => {}
            }
        } else if depth(next) > depth(line) && !next_trimmed.is_empty() {
            *widths.entry(depth(next) - depth(line)).or_default() += 1;
        }
    }
    let padded = |open: u8, close: u8| {
        let pairs = text.as_bytes().windows(2).filter(|w| w[0] == open && w[1] != close);
        let (spaced, tight) = pairs.fold((0, 0), |(s, t), w| if w[1] == b' ' { (s + 1, t) } else { (s, t + 1) });
        spaced > tight
    };
    Style {
        indent: widths
            .into_iter()
            .max_by_key(|(_, n)| *n)
            .map(|(w, _)| w)
            .filter(|w| (1..=8).contains(w))
            .unwrap_or(2),
        indented_seq: indented >= in_column,
        padded: (padded(b'{', b'}'), padded(b'[', b']')),
    }
}

/// The edits in order, written over the text; none may overlap
fn apply(text: &str, mut edits: Vec<(usize, usize, String)>) -> Option<String> {
    // stable: two insertions at one place keep their order
    edits.sort_by_key(|(start, end, _)| (*start, *end));
    let mut out = String::with_capacity(text.len());
    let mut cursor = 0;
    for (start, end, replacement) in edits {
        if start < cursor || end < start || end > text.len() {
            return None;
        }
        out.push_str(&text[cursor..start]);
        out.push_str(&replacement);
        cursor = end;
    }
    out.push_str(&text[cursor..]);
    Some(out)
}

// ─── comparing ───────────────────────────────────────────────────────────────────────────────────────────────────────

/// The name of an item of a list of the schema
fn name_of(value: &Value) -> Option<&str> {
    value.get("name").and_then(Value::as_str)
}

/// A list whose items all have a name, none twice
fn named(list: &[Value]) -> bool {
    let mut seen = std::collections::HashSet::new();
    list.iter()
        .all(|v| v.is_object() && name_of(v).is_some_and(|n| seen.insert(n)))
}

impl Text<'_> {
    fn line_start(&self, pos: usize) -> usize {
        self.text[..pos].rfind('\n').map(|i| i + 1).unwrap_or(0)
    }

    /// After the end of the line of pos (its comment and its newline)
    fn line_end(&self, pos: usize) -> usize {
        self.text[pos..]
            .find('\n')
            .map(|i| pos + i + 1)
            .unwrap_or(self.text.len())
    }

    fn col(&self, pos: usize) -> usize {
        self.text[self.line_start(pos)..pos].chars().count()
    }

    /// Only spaces before pos in its line
    fn first_in_line(&self, pos: usize) -> bool {
        self.text[self.line_start(pos)..pos].trim().is_empty()
    }

    /// The start of a line, taking the comments right above it in its column
    fn with_comments_above(&self, line: usize, col: usize) -> usize {
        let mut start = line;
        while start > 0 {
            let above = self.line_start(start - 1);
            let text = &self.text[above..start - 1];
            let depth = text.len() - text.trim_start().len();
            if depth == col && text.trim_start().starts_with('#') {
                start = above;
            } else {
                break;
            }
        }
        start
    }

    /// What is removed from start to end, with the blank lines after it when there is none before it (the blank
    /// line that separated it from the next one goes with it)
    fn blank_lines_after(&self, start: usize, end: usize) -> usize {
        let before_blank = start == 0 || {
            let above = self.line_start(start - 1);
            self.text[above..start].trim().is_empty()
        };
        if before_blank {
            return end;
        }
        let mut end = end;
        while end < self.text.len() {
            let next = self.line_end(end);
            if !self.text[end..next].trim().is_empty() {
                break;
            }
            end = next;
        }
        end
    }

    fn after_colon(&self, pair: &Pair) -> Option<usize> {
        self.text[pair.key_end..].find(':').map(|i| pair.key_end + i + 1)
    }

    /// The dash of an item of a block list
    fn dash_of(&self, item: &Node) -> Option<usize> {
        let before = self.text[..item.start].trim_end_matches([' ', '\t']);
        before.ends_with('-').then(|| before.len() - 1)
    }

    /// The end of what replaces a node: an empty value (key:) ends where it starts, after the colon
    fn end_of(node: &Node, from: usize) -> usize {
        if node.start == node.end {
            from
        } else {
            node.end.max(from)
        }
    }

    fn update(
        &self,
        node: &Node,
        old: &Value,
        new: &Value,
        place: Place,
        edits: &mut Vec<(usize, usize, String)>,
    ) -> Result<(), Unsupported> {
        if old == new {
            return Ok(());
        }
        let mut own = Vec::new();
        if self.update_in_place(node, old, new, place, &mut own).is_ok() {
            edits.extend(own);
            return Ok(());
        }
        // written again whole, after its colon or its dash
        match place {
            Place::Root => Err(Unsupported),
            Place::Value { after_colon, key_col } => {
                edits.push((
                    after_colon,
                    Self::end_of(node, after_colon),
                    self.value_text(new, key_col),
                ));
                Ok(())
            }
            Place::Item { after_dash, dash_col } => {
                edits.push((
                    after_dash,
                    Self::end_of(node, after_dash),
                    self.item_text(new, dash_col),
                ));
                Ok(())
            }
        }
    }

    fn update_in_place(
        &self,
        node: &Node,
        old: &Value,
        new: &Value,
        place: Place,
        edits: &mut Vec<(usize, usize, String)>,
    ) -> Result<(), Unsupported> {
        match (&node.kind, old, new) {
            (Kind::Scalar(style), _, _) if !new.is_object() && !new.is_array() && node.start < node.end => {
                edits.push((node.start, node.end, self.scalar_text(node, *style, new, place)));
                Ok(())
            }
            // an empty one written [] or {} that now has maps or lists: in blocks
            (Kind::Map { flow: true, pairs, .. }, _, Value::Object(m))
                if pairs.is_empty() && m.values().any(|v| v.is_object() || v.is_array()) =>
            {
                Err(Unsupported)
            }
            (Kind::Seq { flow: true, items, .. }, _, Value::Array(a))
                if items.is_empty() && a.iter().any(|v| v.is_object() || v.is_array()) =>
            {
                Err(Unsupported)
            }
            (Kind::Map { flow: true, .. }, _, Value::Object(_))
            | (Kind::Seq { flow: true, .. }, _, Value::Array(_)) => {
                edits.push((node.start, node.end, self.flow(new)));
                Ok(())
            }
            (Kind::Map { pairs, flow: false }, Value::Object(old), Value::Object(new))
                if !new.is_empty() && !pairs.is_empty() =>
            {
                self.update_map(pairs, old, new, edits)
            }
            (Kind::Seq { items, flow: false }, Value::Array(old), Value::Array(new))
                if !new.is_empty() && !items.is_empty() =>
            {
                self.update_seq(items, old, new, edits)
            }
            _ => Err(Unsupported),
        }
    }

    fn update_map(
        &self,
        pairs: &[Pair],
        old: &Map<String, Value>,
        new: &Map<String, Value>,
        edits: &mut Vec<(usize, usize, String)>,
    ) -> Result<(), Unsupported> {
        let key_col = self.col(pairs[0].key_start);
        for pair in pairs {
            let after_colon = self.after_colon(pair).ok_or(Unsupported)?;
            let old_value = old.get(&pair.key).ok_or(Unsupported)?;
            match new.get(&pair.key) {
                Some(value) => self.update(
                    &pair.value,
                    old_value,
                    value,
                    Place::Value { after_colon, key_col },
                    edits,
                )?,
                None => {
                    // removed with its lines; a first key after the dash of its item can't be
                    if !self.first_in_line(pair.key_start) {
                        return Err(Unsupported);
                    }
                    let start = self.with_comments_above(self.line_start(pair.key_start), key_col);
                    let end = self.line_end(Self::end_of(&pair.value, after_colon));
                    edits.push((start, self.blank_lines_after(start, end), String::new()));
                }
            }
        }
        let added: Vec<(&String, &Value)> = new.iter().filter(|(k, _)| !old.contains_key(*k)).collect();
        if !added.is_empty() {
            let last = pairs.last().ok_or(Unsupported)?;
            let at = self.line_end(Self::end_of(&last.value, self.after_colon(last).ok_or(Unsupported)?));
            let mut text = if self.text[..at].ends_with('\n') {
                String::new()
            } else {
                "\n".into()
            };
            for (key, value) in added {
                text.push_str(&format!(
                    "{}{}:{}\n",
                    " ".repeat(key_col),
                    self.key(key),
                    self.value_text(value, key_col)
                ));
            }
            edits.push((at, at, text));
        }
        Ok(())
    }

    fn update_seq(
        &self,
        items: &[Node],
        old: &[Value],
        new: &[Value],
        edits: &mut Vec<(usize, usize, String)>,
    ) -> Result<(), Unsupported> {
        if items.len() != old.len() {
            return Err(Unsupported);
        }
        let dashes: Vec<usize> = items
            .iter()
            .map(|i| self.dash_of(i))
            .collect::<Option<_>>()
            .ok_or(Unsupported)?;
        let dash_col = self.col(dashes[0]);
        // the old item of each new one: by name, or by position
        let by_name = named(old) && named(new);
        let mut matches: Vec<Option<usize>> = new
            .iter()
            .enumerate()
            .map(|(j, v)| {
                if by_name {
                    old.iter().position(|o| name_of(o) == name_of(v))
                } else {
                    (j < old.len()).then_some(j)
                }
            })
            .collect();
        // between two items that stay, the new ones take the old ones in order (a rename changes the item in place)
        if by_name {
            let mut j = 0;
            while j < new.len() {
                if matches[j].is_some() {
                    j += 1;
                    continue;
                }
                let gap_end = (j..new.len()).find(|&k| matches[k].is_some()).unwrap_or(new.len());
                let low = matches[..j].iter().rev().flatten().next().map(|i| i + 1).unwrap_or(0);
                let high = matches[gap_end..].iter().flatten().next().copied().unwrap_or(old.len());
                let taken: Vec<usize> = matches.iter().flatten().copied().collect();
                let mut free = (low..high).filter(|i| !taken.contains(i));
                for slot in matches.iter_mut().take(gap_end).skip(j) {
                    match free.next() {
                        Some(i) => *slot = Some(i),
                        None => break,
                    }
                }
                j = gap_end;
            }
        }
        // the items that stay keep their order, else the list is written again
        let kept: Vec<usize> = matches.iter().flatten().copied().collect();
        if kept.windows(2).any(|w| w[0] >= w[1]) {
            return Err(Unsupported);
        }
        for (i, item) in items.iter().enumerate() {
            if kept.contains(&i) {
                continue;
            }
            if !self.first_in_line(dashes[i]) {
                return Err(Unsupported);
            }
            let start = self.with_comments_above(self.line_start(dashes[i]), dash_col);
            edits.push((
                start,
                self.blank_lines_after(start, self.line_end(item.end)),
                String::new(),
            ));
        }
        let mut previous: Option<usize> = None;
        for (j, value) in new.iter().enumerate() {
            match matches[j] {
                Some(i) => {
                    self.update(
                        &items[i],
                        &old[i],
                        value,
                        Place::Item {
                            after_dash: dashes[i] + 1,
                            dash_col,
                        },
                        edits,
                    )?;
                    previous = Some(i);
                }
                None => {
                    let at = match previous {
                        Some(i) => self.line_end(items[i].end),
                        None => self.with_comments_above(self.line_start(dashes[0]), dash_col),
                    };
                    let mut text = if at > 0 && !self.text[..at].ends_with('\n') {
                        "\n".to_owned()
                    } else {
                        String::new()
                    };
                    text.push_str(&format!(
                        "{}-{}\n",
                        " ".repeat(dash_col),
                        self.item_text(value, dash_col)
                    ));
                    edits.push((at, at, text));
                }
            }
        }
        Ok(())
    }

    // ─── writing ─────────────────────────────────────────────────────────────────────────────────────────────────────

    /// What follows the colon of a key
    fn value_text(&self, value: &Value, key_col: usize) -> String {
        let inner = key_col + self.style.indent;
        match value {
            Value::Object(m) if !m.is_empty() => format!("\n{}", self.block(value, inner, true)),
            Value::Array(a) if !a.is_empty() && !Self::short_list(a) => {
                let col = if self.style.indented_seq { inner } else { key_col };
                format!("\n{}", self.block(value, col, true))
            }
            _ => format!(" {}", self.inline(value, inner)),
        }
    }

    /// A list of a few scalars, written in one line ([id], [insert, update])
    fn short_list(list: &[Value]) -> bool {
        list.iter()
            .all(|v| !v.is_object() && !v.is_array() && !v.as_str().is_some_and(|s| s.contains('\n')))
            && list.iter().map(|v| v.to_string().len() + 2).sum::<usize>() < 80
    }

    /// What follows the dash of an item
    fn item_text(&self, value: &Value, dash_col: usize) -> String {
        match value {
            Value::Object(m) if !m.is_empty() => format!(" {}", self.block(value, dash_col + 2, false)),
            Value::Array(a) if !a.is_empty() => format!(" {}", self.block(value, dash_col + 2, false)),
            _ => format!(" {}", self.inline(value, dash_col + 2)),
        }
    }

    /// A map or a list in blocks, its lines at col (the first one too, unless it follows a dash)
    fn block(&self, value: &Value, col: usize, first_indented: bool) -> String {
        let prefix = |i: usize| {
            if i == 0 && !first_indented {
                String::new()
            } else {
                " ".repeat(col)
            }
        };
        match value {
            Value::Object(m) => m
                .iter()
                .enumerate()
                .map(|(i, (k, v))| format!("{}{}:{}", prefix(i), self.key(k), self.value_text(v, col)))
                .collect::<Vec<_>>()
                .join("\n"),
            Value::Array(a) => a
                .iter()
                .enumerate()
                .map(|(i, v)| format!("{}-{}", prefix(i), self.item_text(v, col)))
                .collect::<Vec<_>>()
                .join("\n"),
            _ => self.inline(value, col),
        }
    }

    fn key(&self, key: &str) -> String {
        plain_or_quoted(key, false)
    }

    /// A value in one line (a text of several lines, as a block |, its lines at indent)
    fn inline(&self, value: &Value, indent: usize) -> String {
        match value {
            Value::Null => "null".into(),
            Value::Bool(b) => b.to_string(),
            Value::Number(n) => n.to_string(),
            Value::String(s) if s.contains('\n') => literal(s, indent),
            Value::String(s) => plain_or_quoted(s, false),
            Value::Object(m) if m.is_empty() => "{}".into(),
            Value::Array(a) if a.is_empty() => "[]".into(),
            _ => self.flow(value),
        }
    }

    /// A map or a list in one line: { a: 1 } and [a, b]
    fn flow(&self, value: &Value) -> String {
        let (map_pad, seq_pad) = (
            if self.style.padded.0 { " " } else { "" },
            if self.style.padded.1 { " " } else { "" },
        );
        match value {
            Value::Object(m) if m.is_empty() => "{}".into(),
            Value::Array(a) if a.is_empty() => "[]".into(),
            Value::Object(m) => {
                let pairs: Vec<String> = m
                    .iter()
                    .map(|(k, v)| format!("{}: {}", plain_or_quoted(k, true), self.flow(v)))
                    .collect();
                format!("{{{map_pad}{}{map_pad}}}", pairs.join(", "))
            }
            Value::Array(a) => {
                let items: Vec<String> = a.iter().map(|v| self.flow(v)).collect();
                format!("[{seq_pad}{}{seq_pad}]", items.join(", "))
            }
            Value::String(s) => plain_or_quoted(s, true),
            other => self.inline(other, 0),
        }
    }

    /// A new scalar in the place of another, in its style: quoted if it was, a block if it was
    fn scalar_text(&self, node: &Node, style: ScalarStyle, value: &Value, place: Place) -> String {
        let Value::String(s) = value else {
            return self.inline(value, 0);
        };
        match style {
            ScalarStyle::DoubleQuoted => serde_json::to_string(s).unwrap_or_default(),
            ScalarStyle::SingleQuoted if !s.contains('\n') => format!("'{}'", s.replace('\'', "''")),
            ScalarStyle::Literal | ScalarStyle::Folded if s.contains('\n') => {
                // the indentation of its lines as they are
                let body = &self.text[self.line_end(node.start).min(node.end)..node.end];
                let indent = body
                    .lines()
                    .find(|l| !l.trim().is_empty())
                    .map(|l| l.len() - l.trim_start().len())
                    .unwrap_or_else(|| self.indent_of(place));
                literal(s, indent)
            }
            _ => self.inline(value, self.indent_of(place)),
        }
    }

    fn indent_of(&self, place: Place) -> usize {
        match place {
            Place::Root => self.style.indent,
            Place::Value { key_col, .. } => key_col + self.style.indent,
            Place::Item { dash_col, .. } => dash_col + 2,
        }
    }
}

/// A text of several lines as a block: | keeps one newline at its end, |- none; else in double quotes
fn literal(s: &str, indent: usize) -> String {
    let body = s.strip_suffix('\n').unwrap_or(s);
    let first = body.lines().next().unwrap_or_default();
    if body.ends_with('\n') || first.starts_with(' ') || body.contains('\r') || body.contains('\t') {
        return serde_json::to_string(s).unwrap_or_default();
    }
    let indicator = if s.ends_with('\n') { "|" } else { "|-" };
    let pad = " ".repeat(indent);
    let lines: Vec<String> = body
        .split('\n')
        .map(|l| {
            if l.is_empty() {
                String::new()
            } else {
                format!("{pad}{l}")
            }
        })
        .collect();
    format!("{indicator}\n{}", lines.join("\n"))
}

/// A text as YAML writes it plain when it can (not a number, a boolean, null…), else in quotes; in a { } or [ ], also
/// quoted with , [ ] { }
fn plain_or_quoted(s: &str, in_flow: bool) -> String {
    let written = serde_yaml_ng::to_string(&Value::String(s.to_owned())).unwrap_or_default();
    let written = written.trim_end_matches('\n');
    if written.contains('\n') || written.is_empty() {
        return serde_json::to_string(s).unwrap_or_default();
    }
    if in_flow && !written.starts_with(['\'', '"']) && s.contains([',', '[', ']', '{', '}']) {
        return format!("'{}'", s.replace('\'', "''"));
    }
    written.to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_plain_scalar_is_also_a_string() {
        let value: Value = serde_yaml_ng::from_str(
            "domain: { entities: [{ name: A, properties: [{ name: n, type: integer, default: 0 }, { name: t, default: '0' }, { name: b, default: true }] }] }",
        )
        .unwrap();
        let schema = schema_of(&value).unwrap();
        let defaults: Vec<_> = schema.domain.entities[0]
            .properties
            .iter()
            .flatten()
            .map(|p| p.default.as_deref())
            .collect();
        assert_eq!(defaults, [Some("0"), Some("0"), Some("true")]);
    }

    fn yaml(text: &str) -> Value {
        serde_yaml_ng::from_str(text).unwrap()
    }

    /// The text with the value changed by f: it reads as the new value
    fn changed(text: &str, f: impl FnOnce(&mut Value)) -> String {
        let mut value = yaml(text);
        f(&mut value);
        let merged = merge(text, &value);
        assert_eq!(yaml(&merged), value, "{merged}");
        merged
    }

    const SCHEMA: &str = "# the schema of the shop
domain:
  entities:
    # what is sold
    - name: Products   # the products
      primaryKey: [id]
      properties:
        - name: id
          type: integer
        - { name: price, type: decimal }
      text: |
        line one
        line two

    - name: Orders
      relations:
        - name: product
          entity: Products
infrastructure:
  sources: []
  paths: { src: src, data: data }
other: \"quoted\"
";

    #[test]
    fn nothing_changed_is_the_same_text() {
        assert_eq!(merge(SCHEMA, &yaml(SCHEMA)), SCHEMA);
    }

    #[test]
    fn a_scalar_in_its_place() {
        let merged = changed(SCHEMA, |v| {
            v["domain"]["entities"][0]["properties"][0]["type"] = json!("bigint")
        });
        assert_eq!(merged, SCHEMA.replace("type: integer", "type: bigint"));
        let merged = changed(SCHEMA, |v| v["other"] = json!("it's \"new\""));
        assert!(merged.ends_with("other: \"it's \\\"new\\\"\"\n"), "{merged}");
        let merged = changed(SCHEMA, |v| v["domain"]["entities"][0]["name"] = json!("Items"));
        assert!(merged.contains("- name: Items   # the products\n"), "{merged}");
        let merged = changed(SCHEMA, |v| {
            v["domain"]["entities"][0]["text"] = json!("one\ntwo\nthree\n")
        });
        assert!(
            merged.contains("      text: |\n        one\n        two\n        three\n\n    - name: Orders"),
            "{merged}"
        );
    }

    #[test]
    fn pairs_and_items_added_and_removed() {
        let merged = changed(SCHEMA, |v| {
            v["domain"]["entities"][0]["properties"]
                .as_array_mut()
                .unwrap()
                .push(json!({ "name": "description", "type": "string", "length": 200 }));
        });
        assert!(
            merged.contains("        - { name: price, type: decimal }\n        - name: description\n          type: string\n          length: 200\n      text: |"),
            "{merged}"
        );
        // the comment above an item goes with it
        let merged = changed(SCHEMA, |v| {
            v["domain"]["entities"].as_array_mut().unwrap().remove(0);
        });
        assert!(
            merged.starts_with("# the schema of the shop\ndomain:\n  entities:\n    - name: Orders\n"),
            "{merged}"
        );
        let merged = changed(SCHEMA, |v| {
            v["domain"]["entities"][1].as_object_mut().unwrap().remove("relations");
        });
        assert!(merged.contains("    - name: Orders\ninfrastructure:"), "{merged}");
        let merged = changed(SCHEMA, |v| {
            v["application"] = json!({ "listeners": [{ "name": "audit", "on": ["insert"] }] });
        });
        assert!(
            merged.ends_with("other: \"quoted\"\napplication:\n  listeners:\n    - name: audit\n      on: [insert]\n"),
            "{merged}"
        );
    }

    #[test]
    fn written_again_with_their_key() {
        // a flow collection, in one line
        let merged = changed(SCHEMA, |v| v["infrastructure"]["paths"]["domain"] = json!("src/domain"));
        assert!(
            merged.contains("  paths: { src: src, data: data, domain: src/domain }\n"),
            "{merged}"
        );
        // [] that now has items: in blocks
        let merged = changed(SCHEMA, |v| {
            v["infrastructure"]["sources"] = json!([{ "name": "main", "dialect": "PostgreSQL" }]);
        });
        assert!(
            merged.contains("  sources:\n    - name: main\n      dialect: PostgreSQL\n  paths:"),
            "{merged}"
        );
        // the last item removed: []
        let merged = changed(SCHEMA, |v| v["domain"]["entities"][1]["relations"] = json!([]));
        assert!(merged.contains("      relations: []\ninfrastructure:"), "{merged}");
        // an empty value that gets one
        let merged = changed("a:\nb: 1\n", |v| v["a"] = json!({ "c": 2 }));
        assert_eq!(merged, "a:\n  c: 2\nb: 1\n");
    }

    #[test]
    fn the_style_of_the_file() {
        // lists in the column of their key, an indentation of 4
        let text = "domain:\n    entities:\n    - name: A\n      properties:\n      - name: id\n";
        let merged = changed(text, |v| {
            v["domain"]["enums"] = json!([{ "name": "Color", "values": [{ "name": "red" }] }])
        });
        assert!(
            merged.ends_with("    enums:\n    - name: Color\n      values:\n      - name: red\n"),
            "{merged}"
        );
    }

    #[test]
    fn reordered_lists_are_written_again() {
        let merged = changed(SCHEMA, |v| v["domain"]["entities"].as_array_mut().unwrap().reverse());
        assert!(
            merged.starts_with("# the schema of the shop\ndomain:\n  entities:\n    - name: Orders"),
            "{merged}"
        );
        assert!(
            merged.contains("infrastructure:\n  sources: []\n  paths: { src: src, data: data }"),
            "{merged}"
        );
    }

    /// The schemas of the labs: the same text when nothing changes, and each entity removed or renamed in place
    #[test]
    fn the_schemas_of_the_labs() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lab");
        let mut files = Vec::new();
        for lab in [
            "ilusor/workspace/ilusor",
            "tpch/workspace/tpch",
            "two-gateways/workspace/northwind",
            "neondatabase/workspace/employees",
            "ilusor/tests-lab",
        ] {
            let file = root.join(lab).join("lambdaORM.yaml");
            if let Ok(text) = std::fs::read_to_string(&file) {
                files.push((file, text));
            }
        }
        for (file, text) in &files {
            let value = yaml(text);
            assert_eq!(&merge(text, &value), text, "{}", file.display());
            let count = value["domain"]["entities"].as_array().map(Vec::len).unwrap_or(0);
            for i in (0..count).step_by(25) {
                let merged = changed(text, |v| {
                    v["domain"]["entities"].as_array_mut().unwrap().remove(i);
                });
                assert!(merged.len() < text.len());
                let merged = changed(text, |v| v["domain"]["entities"][i]["name"] = json!("Renamed"));
                // only that line changed
                let differ = text.lines().zip(merged.lines()).filter(|(a, b)| a != b).count();
                assert_eq!(differ, 1, "{} entity {i}", file.display());
            }
        }
    }
}
