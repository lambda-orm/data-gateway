# The rows in binary

`POST /{schema}/execute` and `POST /{schema}/queries/{name}` answer their rows in binary when the request asks for it:

```
Accept: application/vnd.lambdaorm.rows, application/json;q=0.9
```

They are the same values as the JSON of the answer, in less bytes and with less work on both sides: the names of the
columns go once, the numbers and the dates as they are in memory, and an object that is in several rows (the customer of its
orders) only once. A large answer is sent while it is encoded, so the client reads it at the same time. Without that
`Accept`, or in an error, an answer without rows (204) and a gateway that doesn't have the format, everything is as always:
JSON. A binary answer has no `ETag`, and `?format=beautiful` does nothing in it.

With `options.stream`, or with `application/x-ndjson` also in the `Accept`, it is a read in streaming: its batches come as
the gateway reads them (`options.trace` keeps the lines of NDJSON).

The clients of Java, Go, C#, Rust and Node ask for it by themselves (the one of Node, not in its reads in streaming).

## The bytes

`4C 52 01` (`LR` and the version of the format), and one value. A value is a tag of one byte and what follows it. `varint` is
an unsigned integer in groups of 7 bits, the lowest first, the highest bit of each byte saying that another one follows;
`zigzag` is a varint of `(n << 1) ^ (n >> 63)`.

| Tag | Value | What follows |
|---|---|---|
| `00` | null | |
| `01` `02` | false, true | |
| `03` | an integer | zigzag |
| `04` | a number with decimals | 8 bytes, IEEE 754, little endian |
| `05` | a text | its length in bytes (varint) and its UTF-8 |
| `06` | a text, only ASCII | the same |
| `07` | an instant: `2022-07-30T10:15:54.000Z` in JSON | milliseconds since 1970-01-01 UTC (zigzag) |
| `08` | a day: `2022-07-30` in JSON | days since 1970-01-01 (zigzag) |
| `09` | a list | how many (varint) and its values |
| `0A` | a list whose length is not known | its values, up to `0B` or `10` |
| `0B` | the end of that list | |
| `0C` | the names of a shape, before the value that uses them | its number, how many names (varints), and each name: its length and its UTF-8 |
| `0D` | an object | the number of its shape (varint) and a value for each name |
| `0E` | the object that follows is in other places too | its number (varint), and the object |
| `0F` | an object that already came with `0E` | its number (varint) |
| `10` | the read failed after its first rows | a text: the JSON of the error, with its `status` |
| `11` | a batch of a stream | nothing: the shapes and the shared objects start again |
| `40`–`7F` | an ASCII text of 0 to 63 bytes | its bytes |
| `80`–`FF` | an integer from 0 to 127 | |

As in the JSON of the gateway, a number without decimals is an integer, and one that is not finite is null. An answer that
ends before its value does was cut: it is an error, not a part of the rows.
