//! The rows of an answer in the binary format of the gateway (`application/vnd.lambdaorm.rows`, docs/ROWS_FORMAT.md),
//! straight into the type of the program: the same values as the JSON of the answer.

use std::fmt;

use serde::de::{self, DeserializeOwned, DeserializeSeed, IntoDeserializer, MapAccess, SeqAccess, Visitor};
use serde::Deserialize;
use serde_json::Value;

use super::{cause_of, ErrorBody, Undecoded};
use crate::connection::Transport;
use crate::error::Error;

pub(crate) const MEDIA_TYPE: &str = "application/vnd.lambdaorm.rows";

const HEADER: &[u8] = &[b'L', b'R', 1];
/// The values inside others: what the JSON of serde takes too
const DEPTH: usize = 128;

mod tag {
    pub const NULL: u8 = 0;
    pub const FALSE: u8 = 1;
    pub const TRUE: u8 = 2;
    pub const INT: u8 = 3;
    pub const DOUBLE: u8 = 4;
    pub const TEXT: u8 = 5;
    pub const ASCII: u8 = 6;
    pub const INSTANT: u8 = 7;
    pub const DAY: u8 = 8;
    pub const LIST: u8 = 9;
    pub const LIST_OPEN: u8 = 10;
    pub const LIST_END: u8 = 11;
    pub const SHAPE: u8 = 12;
    pub const OBJECT: u8 = 13;
    pub const SHARED: u8 = 14;
    pub const SHARED_REF: u8 = 15;
    pub const ERROR: u8 = 16;
    pub const BATCH: u8 = 17;
    pub const SHORT: u8 = 0x40;
    pub const SMALL_INT: u8 = 0x80;
}

#[derive(Debug)]
pub(crate) enum Fault {
    /// the bytes end before the value does
    Cut,
    /// they are not of the format
    Format(&'static str),
    /// the read failed after its first rows: the JSON of its error
    Gateway(String),
    /// a value is not of the type of the program
    Type(serde_json::Error),
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Fault::Cut => f.write_str("the answer was cut before its end"),
            Fault::Format(what) => write!(f, "the answer is not rows in binary: {what}"),
            Fault::Gateway(error) => f.write_str(error),
            Fault::Type(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for Fault {}

impl de::Error for Fault {
    fn custom<T: fmt::Display>(message: T) -> Self {
        Fault::Type(de::Error::custom(message))
    }
}

impl From<Fault> for Undecoded {
    fn from(fault: Fault) -> Self {
        Undecoded::Transport(Box::new(match fault {
            Fault::Type(e) => return Undecoded::Type(e),
            Fault::Gateway(error) => gateway_error(&error),
            other => Error::transport(Transport::Http, other.to_string()),
        }))
    }
}

/// The error that comes after some rows, from its JSON
pub(crate) fn gateway_error(json: &str) -> Error {
    let body: ErrorBody = serde_json::from_str(json).unwrap_or_default();
    Error::gateway(
        Transport::Http,
        body.status.unwrap_or(500),
        body.error,
        body.code.as_ref(),
        body.message.unwrap_or_default(),
        body.suggestions.unwrap_or_default(),
    )
    .with_fault(body.category, body.entity, body.action)
}

type Read<T> = Result<T, Fault>;

/// What the values of a batch refer to: the names of each shape, and where the objects that are in several places are
#[derive(Default)]
struct Known {
    shapes: Vec<Vec<Box<str>>>,
    shared: Vec<usize>,
}

impl Known {
    fn clear(&mut self) {
        self.shapes.clear();
        self.shared.clear();
    }
}

#[derive(Clone, Copy)]
struct Cursor<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Cursor<'a> {
    fn peek(&self) -> Read<u8> {
        self.bytes.get(self.at).copied().ok_or(Fault::Cut)
    }

    fn byte(&mut self) -> Read<u8> {
        let byte = self.peek()?;
        self.at += 1;
        Ok(byte)
    }

    fn take(&mut self, length: usize) -> Read<&'a [u8]> {
        let bytes = self.bytes[self.at..].get(..length).ok_or(Fault::Cut)?;
        self.at += length;
        Ok(bytes)
    }

    fn varint(&mut self) -> Read<u64> {
        let mut number = 0;
        for shift in (0..64).step_by(7) {
            let byte = self.byte()?;
            number |= u64::from(byte & 0x7f) << shift;
            if byte < 0x80 {
                return Ok(number);
            }
        }
        Err(Fault::Format("a number is too long"))
    }

    fn size(&mut self) -> Read<usize> {
        usize::try_from(self.varint()?).map_err(|_| Fault::Format("a length is too long"))
    }

    fn zigzag(&mut self) -> Read<i64> {
        let n = self.varint()?;
        Ok((n >> 1) as i64 ^ -((n & 1) as i64))
    }

    fn text(&mut self, length: usize) -> Read<&'a str> {
        std::str::from_utf8(self.take(length)?).map_err(|_| Fault::Format("a text is not UTF-8"))
    }

    fn shape(&mut self, known: &mut Known) -> Read<()> {
        let (number, count) = (self.size()?, self.size()?);
        let mut names = Vec::with_capacity(count.min(256));
        for _ in 0..count {
            let length = self.size()?;
            names.push(self.text(length)?.into());
        }
        // a value that is read again has the ones that it had
        match number.cmp(&known.shapes.len()) {
            std::cmp::Ordering::Less => known.shapes[number] = names,
            std::cmp::Ordering::Equal => known.shapes.push(names),
            std::cmp::Ordering::Greater => return Err(Fault::Format("a shape is missing")),
        }
        Ok(())
    }

    fn shared(&mut self, known: &mut Known) -> Read<()> {
        let number = self.size()?;
        match number.cmp(&known.shared.len()) {
            std::cmp::Ordering::Less => known.shared[number] = self.at,
            std::cmp::Ordering::Equal => known.shared.push(self.at),
            std::cmp::Ordering::Greater => return Err(Fault::Format("a shared object is missing")),
        }
        Ok(())
    }
}

/// Goes over a value without reading it. When its bytes are not all there, it goes on from where it was
#[derive(Default)]
struct Skip {
    /// the values left of each list and object that is open
    open: Vec<usize>,
}

impl Skip {
    fn value(&mut self, cursor: &mut Cursor<'_>, known: &mut Known) -> Read<()> {
        loop {
            let mut next = *cursor;
            let inside = match next.byte()? {
                tag::NULL | tag::FALSE | tag::TRUE | tag::SMALL_INT.. => 0,
                tag::INT | tag::INSTANT | tag::DAY | tag::SHARED_REF => {
                    next.varint()?;
                    0
                }
                tag::DOUBLE => {
                    next.take(8)?;
                    0
                }
                tag::TEXT | tag::ASCII => {
                    let length = next.size()?;
                    next.take(length)?;
                    0
                }
                short @ tag::SHORT..tag::SMALL_INT => {
                    next.take(usize::from(short - tag::SHORT))?;
                    0
                }
                tag::LIST => next.size()?,
                tag::OBJECT => {
                    let shape = next.size()?;
                    known.shapes.get(shape).ok_or(Fault::Format("a shape is missing"))?.len()
                }
                tag::SHAPE => {
                    next.shape(known)?;
                    *cursor = next;
                    continue;
                }
                tag::SHARED => {
                    next.shared(known)?;
                    *cursor = next;
                    continue;
                }
                _ => return Err(Fault::Format("a value was expected")),
            };
            *cursor = next;
            if inside > 0 {
                self.open.push(inside);
                continue;
            }
            // this value ended, and with it the ones that it was the last of
            loop {
                let Some(left) = self.open.last_mut() else { return Ok(()) };
                *left -= 1;
                if *left > 0 {
                    break;
                }
                self.open.pop();
            }
        }
    }
}

struct Decoder<'a, 'k> {
    cursor: Cursor<'a>,
    known: &'k mut Known,
    depth: usize,
}

/// The rows of a whole answer, or its only value
pub(crate) fn whole<T: DeserializeOwned>(bytes: &[u8]) -> Read<T> {
    if !bytes.starts_with(HEADER) {
        return Err(Fault::Format("another version, or not the format"));
    }
    let mut decoder = Decoder { cursor: Cursor { bytes, at: HEADER.len() }, known: &mut Known::default(), depth: 0 };
    T::deserialize(&mut decoder)
}

impl Decoder<'_, '_> {
    /// Up to the tag of the next value: the shapes and the numbers of the objects that come before it are taken
    fn tag(&mut self) -> Read<u8> {
        loop {
            match self.cursor.byte()? {
                tag::SHAPE => self.cursor.shape(self.known)?,
                tag::SHARED => self.cursor.shared(self.known)?,
                other => return Ok(other),
            }
        }
    }

    /// What there is after some rows: whether the list goes on
    fn more(&mut self) -> Read<bool> {
        loop {
            match self.cursor.peek()? {
                tag::BATCH => {
                    self.cursor.at += 1;
                    self.known.clear();
                }
                tag::LIST_END => {
                    self.cursor.at += 1;
                    return Ok(false);
                }
                tag::ERROR => {
                    self.cursor.at += 1;
                    return Err(self.error()?);
                }
                _ => return Ok(true),
            }
        }
    }

    fn error(&mut self) -> Read<Fault> {
        String::deserialize(&mut *self).map(Fault::Gateway)
    }

    fn inside<T>(&mut self, read: impl FnOnce(&mut Self) -> Read<T>) -> Read<T> {
        if self.depth == DEPTH {
            return Err(Fault::Format("too many levels"));
        }
        self.depth += 1;
        let result = read(self);
        self.depth -= 1;
        result
    }
}

impl<'de> de::Deserializer<'de> for &mut Decoder<'_, '_> {
    type Error = Fault;

    fn deserialize_any<V: Visitor<'de>>(self, visitor: V) -> Read<V::Value> {
        match self.tag()? {
            tag::NULL => visitor.visit_unit(),
            tag::FALSE => visitor.visit_bool(false),
            tag::TRUE => visitor.visit_bool(true),
            small @ tag::SMALL_INT.. => visitor.visit_u64(u64::from(small - tag::SMALL_INT)),
            short @ tag::SHORT..tag::SMALL_INT => visitor.visit_str(self.cursor.text(usize::from(short - tag::SHORT))?),
            tag::TEXT | tag::ASCII => {
                let length = self.cursor.size()?;
                visitor.visit_str(self.cursor.text(length)?)
            }
            tag::INT => match self.cursor.zigzag()? {
                n @ 0.. => visitor.visit_u64(n as u64),
                n => visitor.visit_i64(n),
            },
            tag::DOUBLE => {
                let bytes = self.cursor.take(8)?;
                visitor.visit_f64(f64::from_le_bytes(bytes.try_into().map_err(|_| Fault::Cut)?))
            }
            tag::INSTANT => {
                let millis = self.cursor.zigzag()?;
                visitor.visit_str(Day::text(millis.div_euclid(86_400_000), Some(millis.rem_euclid(86_400_000) as u32)).as_str())
            }
            tag::DAY => visitor.visit_str(Day::text(self.cursor.zigzag()?, None).as_str()),
            tag::LIST => {
                let left = self.cursor.size()?;
                self.inside(|decoder| {
                    let mut items = Items { decoder, left };
                    let value = visitor.visit_seq(&mut items)?;
                    if items.left > 0 {
                        return Err(de::Error::invalid_length(items.left, &"fewer values in a list"));
                    }
                    Ok(value)
                })
            }
            tag::LIST_OPEN => self.inside(|decoder| {
                let mut rows = Rows { decoder, ended: false };
                let value = visitor.visit_seq(&mut rows)?;
                if !rows.ended && rows.decoder.more()? {
                    return Err(de::Error::custom("the list has more values than the type"));
                }
                Ok(value)
            }),
            tag::OBJECT => {
                let shape = self.cursor.size()?;
                let count = self.known.shapes.get(shape).ok_or(Fault::Format("a shape is missing"))?.len();
                self.inside(|decoder| {
                    let mut fields = Fields { decoder, shape, next: 0, count };
                    let value = visitor.visit_map(&mut fields)?;
                    if fields.next < count {
                        return Err(de::Error::invalid_length(count, &"fewer properties in an object"));
                    }
                    Ok(value)
                })
            }
            tag::SHARED_REF => {
                let number = self.cursor.size()?;
                let place = *self.known.shared.get(number).ok_or(Fault::Format("a shared object is missing"))?;
                let back = std::mem::replace(&mut self.cursor.at, place);
                let value = self.inside(|decoder| decoder.deserialize_any(visitor));
                self.cursor.at = back;
                value
            }
            tag::ERROR => Err(self.error()?),
            _ => Err(Fault::Format("a value was expected")),
        }
    }

    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Read<V::Value> {
        if self.cursor.peek()? == tag::NULL {
            self.cursor.at += 1;
            return visitor.visit_none();
        }
        visitor.visit_some(self)
    }

    fn deserialize_newtype_struct<V: Visitor<'de>>(self, name: &'static str, visitor: V) -> Read<V::Value> {
        // the RawValue of serde_json is the text of a JSON
        if name == "$serde_json::private::RawValue" {
            let value = Value::deserialize(self)?;
            return de::Deserializer::deserialize_newtype_struct(value, name, visitor).map_err(Fault::Type);
        }
        visitor.visit_newtype_struct(self)
    }

    fn deserialize_enum<V: Visitor<'de>>(self, name: &'static str, variants: &'static [&'static str], visitor: V) -> Read<V::Value> {
        match Value::deserialize(self)? {
            Value::String(text) => visitor.visit_enum(text.into_deserializer()),
            value => de::Deserializer::deserialize_enum(value, name, variants, visitor).map_err(Fault::Type),
        }
    }

    fn deserialize_ignored_any<V: Visitor<'de>>(self, visitor: V) -> Read<V::Value> {
        Skip::default().value(&mut self.cursor, self.known)?;
        visitor.visit_unit()
    }

    serde::forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string bytes byte_buf unit unit_struct seq tuple
        tuple_struct map struct identifier
    }
}

/// The values of a list
struct Items<'d, 'a, 'k> {
    decoder: &'d mut Decoder<'a, 'k>,
    left: usize,
}

impl<'de> SeqAccess<'de> for &mut Items<'_, '_, '_> {
    type Error = Fault;

    fn next_element_seed<T: DeserializeSeed<'de>>(&mut self, seed: T) -> Read<Option<T::Value>> {
        if self.left == 0 {
            return Ok(None);
        }
        self.left -= 1;
        seed.deserialize(&mut *self.decoder).map(Some)
    }

    fn size_hint(&self) -> Option<usize> {
        Some(self.left)
    }
}

/// The values of a list whose length is not known
struct Rows<'d, 'a, 'k> {
    decoder: &'d mut Decoder<'a, 'k>,
    ended: bool,
}

impl<'de> SeqAccess<'de> for &mut Rows<'_, '_, '_> {
    type Error = Fault;

    fn next_element_seed<T: DeserializeSeed<'de>>(&mut self, seed: T) -> Read<Option<T::Value>> {
        if self.ended || !self.decoder.more()? {
            self.ended = true;
            return Ok(None);
        }
        seed.deserialize(&mut *self.decoder).map(Some)
    }
}

/// The properties of an object
struct Fields<'d, 'a, 'k> {
    decoder: &'d mut Decoder<'a, 'k>,
    shape: usize,
    next: usize,
    count: usize,
}

impl<'de> MapAccess<'de> for &mut Fields<'_, '_, '_> {
    type Error = Fault;

    fn next_key_seed<K: DeserializeSeed<'de>>(&mut self, seed: K) -> Read<Option<K::Value>> {
        if self.next == self.count {
            return Ok(None);
        }
        let name = &*self.decoder.known.shapes[self.shape][self.next];
        self.next += 1;
        seed.deserialize(Name(name)).map(Some)
    }

    fn next_value_seed<V: DeserializeSeed<'de>>(&mut self, seed: V) -> Read<V::Value> {
        seed.deserialize(&mut *self.decoder)
    }

    fn size_hint(&self) -> Option<usize> {
        Some(self.count - self.next)
    }
}

/// The name of a property: a text, or the number that it is when the keys of the map are numbers, as in JSON
struct Name<'n>(&'n str);

macro_rules! number_keys {
    ($($method:ident $visit:ident)*) => {$(
        fn $method<V: Visitor<'de>>(self, visitor: V) -> Read<V::Value> {
            match self.0.parse() {
                Ok(number) => visitor.$visit(number),
                Err(_) => visitor.visit_str(self.0),
            }
        }
    )*};
}

impl<'de> de::Deserializer<'de> for Name<'_> {
    type Error = Fault;

    fn deserialize_any<V: Visitor<'de>>(self, visitor: V) -> Read<V::Value> {
        visitor.visit_str(self.0)
    }

    number_keys! {
        deserialize_i8 visit_i8 deserialize_i16 visit_i16 deserialize_i32 visit_i32 deserialize_i64 visit_i64
        deserialize_u8 visit_u8 deserialize_u16 visit_u16 deserialize_u32 visit_u32 deserialize_u64 visit_u64
        deserialize_bool visit_bool
    }

    fn deserialize_option<V: Visitor<'de>>(self, visitor: V) -> Read<V::Value> {
        visitor.visit_some(self)
    }

    fn deserialize_newtype_struct<V: Visitor<'de>>(self, _: &'static str, visitor: V) -> Read<V::Value> {
        visitor.visit_newtype_struct(self)
    }

    fn deserialize_enum<V: Visitor<'de>>(self, _: &'static str, _: &'static [&'static str], visitor: V) -> Read<V::Value> {
        visitor.visit_enum(self.0.into_deserializer())
    }

    serde::forward_to_deserialize_any! {
        i128 u128 f32 f64 char str string bytes byte_buf unit unit_struct seq tuple tuple_struct map struct identifier
        ignored_any
    }
}

/// The text of a date, as the JSON of the gateway has it, without memory of its own
struct Day {
    text: [u8; 32],
    length: usize,
}

impl Day {
    /// The days since 1970, and the milliseconds of the day of an instant
    fn text(days: i64, millis: Option<u32>) -> Day {
        use fmt::Write;
        // the civil date of a day, by eras of 400 years that begin in March
        let z = days.saturating_add(719_468);
        let era = z.div_euclid(146_097);
        let day_of_era = z.rem_euclid(146_097);
        let year_of_era = (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
        let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
        let month = (5 * day_of_year + 2) / 153;
        let day = day_of_year - (153 * month + 2) / 5 + 1;
        let month = if month < 10 { month + 3 } else { month - 9 };
        let year = year_of_era + era * 400 + i64::from(month <= 2);
        let mut out = Day { text: [0; 32], length: 0 };
        // the text always has room, but for a year that no database gives
        let _ = if (0..10_000).contains(&year) {
            out.digits(year as u32, 4);
            Ok(())
        } else {
            write!(out, "{year:+07}")
        };
        for part in [month, day] {
            out.push(b'-');
            out.digits(part as u32, 2);
        }
        if let Some(millis) = millis {
            let parts =
                [(b'T', millis / 3_600_000, 2), (b':', millis / 60_000 % 60, 2), (b':', millis / 1000 % 60, 2), (b'.', millis % 1000, 3)];
            for (before, part, digits) in parts {
                out.push(before);
                out.digits(part, digits);
            }
            out.push(b'Z');
        }
        out
    }

    fn push(&mut self, byte: u8) {
        if let Some(place) = self.text.get_mut(self.length) {
            *place = byte;
            self.length += 1;
        }
    }

    fn digits(&mut self, number: u32, count: u32) {
        for place in (0..count).rev() {
            self.push(b'0' + (number / 10_u32.pow(place) % 10) as u8);
        }
    }

    fn as_str(&self) -> &str {
        std::str::from_utf8(&self.text[..self.length]).unwrap_or_default()
    }
}

impl fmt::Write for Day {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        text.bytes().for_each(|b| self.push(b));
        Ok(())
    }
}

/// The answer of a read in streaming: its rows are given as they arrive, a batch of the gateway or a part of one.
/// Dropping it drops the request: the gateway stops the read.
pub(crate) struct BinaryRows {
    response: reqwest::Response,
    /// from the start of the batch: its rows can refer to what came before in it
    batch: Vec<u8>,
    /// up to where its rows were given, and up to where they are whole
    given: usize,
    whole: usize,
    /// where the last whole row ends: `whole` can be inside the next one
    ends: usize,
    rows: usize,
    known: Known,
    skip: Skip,
    started: bool,
    finished: bool,
}

impl BinaryRows {
    pub fn new(response: reqwest::Response) -> BinaryRows {
        BinaryRows {
            response,
            batch: Vec::new(),
            given: 0,
            whole: 0,
            ends: 0,
            rows: 0,
            known: Known::default(),
            skip: Skip::default(),
            started: false,
            finished: false,
        }
    }

    pub async fn next<T: DeserializeOwned>(&mut self) -> Result<Option<Vec<T>>, Undecoded> {
        while !self.finished {
            match self.arrived() {
                Ok(()) | Err(Fault::Cut) => {}
                Err(fault) => {
                    self.finished = true;
                    return Err(fault.into());
                }
            }
            if self.rows > 0 {
                return self.decode().map(Some).map_err(Undecoded::from);
            }
            if self.finished {
                break;
            }
            let cut = |why: String| Undecoded::Transport(Box::new(Error::transport(Transport::Http, why)));
            match self.response.chunk().await {
                Ok(Some(chunk)) => self.batch.extend_from_slice(&chunk),
                Ok(None) => {
                    self.finished = true;
                    return Err(cut("the stream was cut before its end".into()));
                }
                Err(e) => {
                    self.finished = true;
                    return Err(cut(format!("the stream was cut: {}", cause_of(&e))));
                }
            }
        }
        Ok(None)
    }

    /// Goes over the rows of this batch that are whole. The end of the batch waits for its rows to be given
    fn arrived(&mut self) -> Read<()> {
        if !self.started {
            if self.batch.len() <= HEADER.len() {
                return Ok(());
            }
            if !self.batch.starts_with(HEADER) || self.batch[HEADER.len()] != tag::LIST_OPEN {
                return Err(Fault::Format("the stream is not a list"));
            }
            self.batch.drain(..=HEADER.len());
            self.started = true;
        }
        loop {
            let mut cursor = Cursor { bytes: &self.batch, at: self.whole };
            if self.skip.open.is_empty() {
                let next = cursor.peek()?;
                if matches!(next, tag::BATCH | tag::LIST_END | tag::ERROR) && self.rows > 0 {
                    return Ok(());
                }
                match next {
                    tag::BATCH => {
                        self.batch.drain(..=self.whole);
                        (self.given, self.whole, self.ends) = (0, 0, 0);
                        self.known.clear();
                        continue;
                    }
                    tag::LIST_END => {
                        self.finished = true;
                        return Ok(());
                    }
                    tag::ERROR => {
                        cursor.at += 1;
                        let error = String::deserialize(&mut Decoder { cursor, known: &mut self.known, depth: 0 })?;
                        return Err(Fault::Gateway(error));
                    }
                    _ => {}
                }
            }
            let result = self.skip.value(&mut cursor, &mut self.known);
            self.whole = cursor.at;
            result?;
            self.ends = self.whole;
            self.rows += 1;
        }
    }

    fn decode<T: DeserializeOwned>(&mut self) -> Read<Vec<T>> {
        let count = std::mem::take(&mut self.rows);
        let mut decoder = Decoder {
            cursor: Cursor { bytes: &self.batch, at: std::mem::replace(&mut self.given, self.ends) },
            known: &mut self.known,
            depth: 0,
        };
        let mut rows = Vec::with_capacity(count);
        for _ in 0..count {
            rows.push(T::deserialize(&mut decoder)?);
        }
        Ok(rows)
    }
}
