//! The rows of an answer in binary (`application/vnd.lambdaorm.rows`, docs/ROWS_FORMAT.md): what a client asks for in its
//! `Accept` instead of JSON. The same values as the JSON of the answer, without the names of the columns in each row,
//! the numbers and the dates as they are in memory, and an object that is in several rows (the one of a relation to one)
//! only once. A large answer is sent while it is encoded, so the client reads it at the same time.

use std::collections::HashMap;
use std::sync::Arc;

use h3lp::{Map, Value};

use crate::domain::error::GatewayError;

/// The first bytes of an answer: `LR` and the version of the format
const HEADER: [u8; 3] = [b'L', b'R', 1];

/// The size of the pieces of a large answer
const PIECE: usize = 64 * 1024;
/// Up to how many values an answer is encoded where it is: passing it to another thread costs more than encoding it
pub const SMALL: usize = 4_000;

mod tag {
    pub const NULL: u8 = 0;
    pub const FALSE: u8 = 1;
    pub const TRUE: u8 = 2;
    /// zigzag varint
    pub const INT: u8 = 3;
    /// 8 bytes, little endian
    pub const DOUBLE: u8 = 4;
    /// its length in bytes and its UTF-8
    pub const TEXT: u8 = 5;
    /// the same, only ASCII
    pub const ASCII: u8 = 6;
    /// milliseconds since 1970 (zigzag varint): in JSON, `2022-07-30T10:15:54.000Z`
    pub const INSTANT: u8 = 7;
    /// days since 1970 (zigzag varint): in JSON, `2022-07-30`
    pub const DAY: u8 = 8;
    /// how many, and the values
    pub const LIST: u8 = 9;
    /// a list whose length is not known: its values up to LIST_END (or an ERROR)
    pub const LIST_OPEN: u8 = 10;
    pub const LIST_END: u8 = 11;
    /// the names of the properties of the objects that follow: its number, how many, and the names
    pub const SHAPE: u8 = 12;
    /// the number of its shape, and a value for each name
    pub const OBJECT: u8 = 13;
    /// a number for the object that follows, that is in other places too
    pub const SHARED: u8 = 14;
    /// the object with that number
    pub const SHARED_REF: u8 = 15;
    /// the read failed after its first rows: the JSON of the error, as a text
    pub const ERROR: u8 = 16;
    /// a batch of a stream: the shapes and the shared objects start again
    pub const BATCH: u8 = 17;
    /// 0x40 | length: an ASCII text of less than 64 bytes
    pub const SHORT: u8 = 0x40;
    /// 0x80 | n: an integer from 0 to 127
    pub const SMALL_INT: u8 = 0x80;
}

/// Writes values in the format; what it wrote goes out by `out`
struct Encoder {
    buffer: Vec<u8>,
    /// the names of each shape
    shapes: Vec<Vec<Arc<str>>>,
    /// the shape of the last object at each depth: the next one there almost always has the same
    last: Vec<usize>,
    /// the objects written that are in several places, by their address; kept, so that the address is of no other when
    /// the rows that have them are freed
    shared: HashMap<*const Map, (u32, Arc<Map>)>,
}

impl Encoder {
    fn new() -> Self {
        Self {
            buffer: Vec::with_capacity(1024),
            shapes: Vec::new(),
            last: Vec::new(),
            shared: HashMap::new(),
        }
    }

    fn varint(&mut self, mut n: u64) {
        while n >= 0x80 {
            self.buffer.push(n as u8 | 0x80);
            n >>= 7;
        }
        self.buffer.push(n as u8);
    }

    fn zigzag(&mut self, n: i64) {
        self.varint(((n << 1) ^ (n >> 63)) as u64);
    }

    fn int(&mut self, n: i64) {
        if (0..128).contains(&n) {
            self.buffer.push(tag::SMALL_INT | n as u8);
        } else {
            self.buffer.push(tag::INT);
            self.zigzag(n);
        }
    }

    fn text(&mut self, text: &str) {
        if !text.is_ascii() {
            self.buffer.push(tag::TEXT);
            self.varint(text.len() as u64);
        } else if text.len() < 64 {
            self.buffer.push(tag::SHORT | text.len() as u8);
        } else {
            self.buffer.push(tag::ASCII);
            self.varint(text.len() as u64);
        }
        self.buffer.extend_from_slice(text.as_bytes());
    }

    /// The number of the shape of an object, written when it is new
    fn shape(&mut self, map: &Map, depth: usize) -> usize {
        fn same(names: &[Arc<str>], map: &Map) -> bool {
            names.len() == map.len() && names.iter().zip(map.keys()).all(|(a, b)| Arc::ptr_eq(a, b) || a == b)
        }
        if self.last.len() <= depth {
            self.last.resize(depth + 1, usize::MAX);
        }
        let last = self.last[depth];
        if let Some(names) = self.shapes.get(last)
            && same(names, map)
        {
            return last;
        }
        let found = self.shapes.iter().position(|names| same(names, map));
        let shape = found.unwrap_or_else(|| {
            let shape = self.shapes.len();
            self.buffer.push(tag::SHAPE);
            self.varint(shape as u64);
            self.varint(map.len() as u64);
            let names: Vec<Arc<str>> = map.keys().cloned().collect();
            for name in &names {
                self.varint(name.len() as u64);
                self.buffer.extend_from_slice(name.as_bytes());
            }
            self.shapes.push(names);
            shape
        });
        self.last[depth] = shape;
        shape
    }

    fn value(&mut self, value: &Value, depth: usize) -> serde_json::Result<()> {
        match value {
            Value::Null => self.buffer.push(tag::NULL),
            Value::Bool(b) => self.buffer.push(if *b { tag::TRUE } else { tag::FALSE }),
            Value::Int(n) => self.int(*n),
            // as its JSON: one without decimals is an integer, and what is not a number, null
            Value::Float(f) => {
                if !f.is_finite() {
                    self.buffer.push(tag::NULL);
                } else if f.fract() == 0.0 && f.abs() < 9_007_199_254_740_992.0 {
                    self.int(*f as i64);
                } else {
                    self.buffer.push(tag::DOUBLE);
                    self.buffer.extend_from_slice(&f.to_le_bytes());
                }
            }
            Value::String(text) => self.text(text),
            Value::DateTime(at) => {
                self.buffer.push(tag::INSTANT);
                self.zigzag(at.as_nanosecond().div_euclid(1_000_000) as i64);
            }
            Value::Date(day) => {
                let epoch = jiff_day(*day);
                self.buffer.push(tag::DAY);
                self.zigzag(epoch);
            }
            Value::List(items) => {
                self.buffer.push(tag::LIST);
                self.varint(items.len() as u64);
                for item in items.iter() {
                    self.value(item, depth + 1)?;
                }
            }
            Value::Object(map) => {
                // an object that only this value has can't be in another place of it
                if Arc::strong_count(map) > 1 {
                    let next = self.shared.len() as u32;
                    match self.shared.entry(Arc::as_ptr(map)) {
                        std::collections::hash_map::Entry::Occupied(known) => {
                            let number = known.get().0;
                            self.buffer.push(tag::SHARED_REF);
                            self.varint(u64::from(number));
                            return Ok(());
                        }
                        std::collections::hash_map::Entry::Vacant(place) => {
                            place.insert((next, Arc::clone(map)));
                            self.buffer.push(tag::SHARED);
                            self.varint(u64::from(next));
                        }
                    }
                }
                let shape = self.shape(map, depth);
                self.buffer.push(tag::OBJECT);
                self.varint(shape as u64);
                for value in map.values() {
                    self.value(value, depth + 1)?;
                }
            }
            // a decimal, a time and bytes: the text of their JSON
            Value::Decimal(_) | Value::Time(_) | Value::Bytes(_) => {
                let json = serde_json::to_value(value)?;
                self.text(json.as_str().unwrap_or_default());
            }
        }
        Ok(())
    }
}

/// The days of a date since 1970
fn jiff_day(day: jiff::civil::Date) -> i64 {
    let epoch = jiff::civil::date(1970, 1, 1);
    i64::from(day.since(epoch).map_or(0, |span| span.get_days()))
}

/// Whether a value has more than `most` values, without going over all of them
pub fn larger_than(value: &Value, most: usize) -> bool {
    fn count(value: &Value, left: &mut usize) -> bool {
        if *left == 0 {
            return true;
        }
        *left -= 1;
        match value {
            Value::List(items) => items.iter().any(|item| count(item, left)),
            Value::Object(map) => {
                // the cells count without going into them, unless they are objects
                *left = left.saturating_sub(map.len());
                map.values()
                    .any(|v| matches!(v, Value::List(_) | Value::Object(_)) && count(v, left))
            }
            _ => false,
        }
    }
    count(value, &mut { most })
}

/// A value whole, in the format
pub fn whole(value: &Value) -> serde_json::Result<Vec<u8>> {
    let mut encoder = Encoder::new();
    encoder.buffer.extend_from_slice(&HEADER);
    encoder.value(value, 0)?;
    Ok(encoder.buffer)
}

/// A value in pieces, each one given when it is ready; it ends when `send` says that nobody takes them (false). Each row
/// is freed when it is encoded.
pub fn in_pieces(value: Value, mut send: impl FnMut(Vec<u8>) -> bool) {
    let mut encoder = Encoder::new();
    encoder.buffer.extend_from_slice(&HEADER);
    let written = match value {
        Value::List(rows) => {
            encoder.buffer.push(tag::LIST_OPEN);
            let mut written = Ok(());
            let rows = Arc::try_unwrap(rows).unwrap_or_else(|rows| rows.as_ref().clone());
            for row in rows {
                written = encoder.value(&row, 1);
                if written.is_err() {
                    break;
                }
                if encoder.buffer.len() >= PIECE {
                    let next = Vec::with_capacity(PIECE + PIECE / 4);
                    if !send(std::mem::replace(&mut encoder.buffer, next)) {
                        return;
                    }
                }
            }
            if written.is_ok() {
                encoder.buffer.push(tag::LIST_END);
            }
            written
        }
        other => encoder.value(&other, 0),
    };
    if let Err(error) = written {
        encoder.buffer.extend(end(Some(&GatewayError::internal(format!(
            "the answer could not be encoded: {error}"
        )))));
    }
    send(encoder.buffer);
}

/// What goes before the batches of a stream
pub fn start() -> Vec<u8> {
    [HEADER.as_slice(), &[tag::LIST_OPEN]].concat()
}

/// What goes after the batches of a stream: its end, or the error that cut it (its JSON, with its status)
pub fn end(error: Option<&GatewayError>) -> Vec<u8> {
    let Some(error) = error else {
        return vec![tag::LIST_END];
    };
    let mut body = error.body();
    body["status"] = serde_json::Value::from(error.status);
    let mut encoder = Encoder::new();
    encoder.buffer.push(tag::ERROR);
    encoder.text(&body.to_string());
    encoder.buffer
}

/// The rows of a part of a list, encoded apart from the others: they go between [`start`] and [`end`]
pub fn batch(rows: &[Value]) -> serde_json::Result<Vec<u8>> {
    let mut encoder = Encoder::new();
    encoder.buffer.push(tag::BATCH);
    for row in rows {
        encoder.value(row, 1)?;
    }
    Ok(encoder.buffer)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads the format back as the JSON it stands for: what the client does
    struct Decoder<'a> {
        bytes: &'a [u8],
        shapes: HashMap<u64, Vec<String>>,
        shared: HashMap<u64, serde_json::Value>,
    }

    impl Decoder<'_> {
        fn byte(&mut self) -> u8 {
            let b = self.bytes[0];
            self.bytes = &self.bytes[1..];
            b
        }
        fn varint(&mut self) -> u64 {
            let (mut n, mut shift) = (0, 0);
            loop {
                let b = self.byte();
                n |= u64::from(b & 0x7f) << shift;
                if b < 0x80 {
                    return n;
                }
                shift += 7;
            }
        }
        fn zigzag(&mut self) -> i64 {
            let n = self.varint();
            (n >> 1) as i64 ^ -((n & 1) as i64)
        }
        fn text(&mut self, len: usize) -> String {
            let (text, rest) = self.bytes.split_at(len);
            self.bytes = rest;
            String::from_utf8(text.to_vec()).unwrap()
        }
        fn value(&mut self) -> serde_json::Value {
            use serde_json::json;
            match self.byte() {
                tag::NULL => json!(null),
                tag::FALSE => json!(false),
                tag::TRUE => json!(true),
                tag::INT => json!(self.zigzag()),
                tag::DOUBLE => {
                    let (n, rest) = self.bytes.split_at(8);
                    self.bytes = rest;
                    json!(f64::from_le_bytes(n.try_into().unwrap()))
                }
                tag::TEXT | tag::ASCII => {
                    let len = self.varint() as usize;
                    json!(self.text(len))
                }
                tag::INSTANT => {
                    let at = jiff::Timestamp::from_millisecond(self.zigzag()).unwrap();
                    json!(at.strftime("%Y-%m-%dT%H:%M:%S%.3fZ").to_string())
                }
                tag::DAY => {
                    let day = jiff::civil::date(1970, 1, 1) + jiff::Span::new().days(self.zigzag());
                    json!(day.to_string())
                }
                tag::LIST => {
                    let n = self.varint();
                    (0..n).map(|_| self.value()).collect()
                }
                tag::LIST_OPEN => {
                    let mut items = Vec::new();
                    while self.bytes[0] != tag::LIST_END {
                        if self.bytes[0] == tag::BATCH {
                            self.byte();
                            self.shapes.clear();
                            self.shared.clear();
                            continue;
                        }
                        items.push(self.value());
                    }
                    self.byte();
                    items.into()
                }
                tag::SHAPE => {
                    let shape = self.varint();
                    let names = (0..self.varint())
                        .map(|_| {
                            let len = self.varint() as usize;
                            self.text(len)
                        })
                        .collect();
                    self.shapes.insert(shape, names);
                    self.value()
                }
                tag::OBJECT => {
                    let shape = self.varint();
                    let names = self.shapes[&shape].clone();
                    serde_json::Value::Object(names.into_iter().map(|name| (name, self.value())).collect())
                }
                tag::SHARED => {
                    let number = self.varint();
                    let value = self.value();
                    self.shared.insert(number, value.clone());
                    value
                }
                tag::SHARED_REF => {
                    let number = self.varint();
                    self.shared[&number].clone()
                }
                b if b >= tag::SMALL_INT => json!(b & 0x7f),
                b if b >= tag::SHORT => json!(self.text(usize::from(b & 0x3f))),
                b => panic!("the tag {b}"),
            }
        }
    }

    fn decode(bytes: &[u8]) -> serde_json::Value {
        assert_eq!(bytes[..3], HEADER);
        let mut decoder = Decoder {
            bytes: &bytes[3..],
            shapes: HashMap::new(),
            shared: HashMap::new(),
        };
        let value = decoder.value();
        assert!(decoder.bytes.is_empty());
        value
    }

    fn rows(n: i64) -> Value {
        let nation: Value = [("name", Value::from("Perú")), ("key", Value::from(7))]
            .into_iter()
            .collect();
        let at: jiff::Timestamp = "1996-03-13T10:15:54.123Z".parse().unwrap();
        Value::list(
            (0..n)
                .map(|i| {
                    let mut row = vec![
                        ("id", Value::from(i * 1000 - 5)),
                        ("price", Value::from(i as f64 * 1.37)),
                        ("whole", Value::from(17.0)),
                        ("nan", Value::from(f64::NAN)),
                        ("at", Value::from(at)),
                        ("day", Value::from(jiff::civil::date(1969, 12, 30))),
                        ("time", Value::from(jiff::civil::time(10, 5, 0, 0))),
                        ("long", Value::from("x".repeat(100))),
                        ("nation", nation.clone()),
                        ("tags", Value::list(vec![Value::from(true), Value::Null])),
                    ];
                    if i % 3 == 0 {
                        row.pop();
                    }
                    row.into_iter().collect()
                })
                .collect(),
        )
    }

    #[test]
    fn the_rows_are_those_of_the_json() {
        for n in [0, 1, 7, 20_000] {
            let value = rows(n);
            let json = serde_json::to_value(&value).unwrap();
            assert_eq!(larger_than(&value, SMALL), n > 1000);
            assert_eq!(decode(&whole(&value).unwrap()), json, "{n} rows");
            let mut pieces = Vec::new();
            in_pieces(value.clone(), |piece| {
                pieces.push(piece);
                true
            });
            assert_eq!(pieces.len() > 1, n > 1000);
            assert_eq!(decode(&pieces.concat()), json, "{n} rows in pieces");
        }
        assert_eq!(decode(&whole(&Value::from(300)).unwrap()), 300);
    }

    #[test]
    fn nobody_takes_the_pieces() {
        let mut sent = 0;
        in_pieces(rows(20_000), |_| {
            sent += 1;
            false
        });
        assert_eq!(sent, 1);
    }

    #[test]
    fn an_object_in_several_rows_goes_once() {
        let bytes = whole(&rows(50)).unwrap();
        let name = "Perú".as_bytes();
        assert_eq!(bytes.windows(name.len()).filter(|w| *w == name).count(), 1);
    }

    #[test]
    fn a_stream_and_its_error() {
        let Value::List(items) = rows(5) else { unreachable!() };
        let batches = [batch(&items[..3]).unwrap(), batch(&items[3..]).unwrap()].concat();
        let whole = [start(), batches, end(None)].concat();
        assert_eq!(decode(&whole), serde_json::to_value(&*items).unwrap());
        let error = end(Some(&GatewayError::forbidden("cut")));
        assert_eq!(error[0], tag::ERROR);
        assert!(String::from_utf8_lossy(&error).contains("\"status\":403"));
    }
}
