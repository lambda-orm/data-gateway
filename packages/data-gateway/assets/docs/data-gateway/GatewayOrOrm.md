# Gateway or ORM

Two ways for a set of services to reach their data: each service with an ORM of its language (Prisma, Hibernate, EF
Core, SQLAlchemy, GORM…) and its own pool, or all of them through the Data Gateway. This page says what each one gives,
what changes when a read of several levels is consumed in streaming, and where the limits are. The products are
compared one by one in [Comparison](Comparison.md).

## What the gateway gives {#advantages}

- **One access to the data for every language.** With an ORM per service, each language has its mapping, its rules
  and its mistakes. With the gateway the domain, its relations and its queries are defined once, and every service
  uses the same query from Node.js, Go, Rust, C#, Java, Python or [`dgw`](../clients/cli/index.md), over REST,
  WebSocket or MCP.
- **The security in one place.** The services hold a key or a token of the gateway, not the credentials of the
  database. The views, their roles and the filters by row (`readExp`, `writeExp`) are checked by the gateway on every
  transport ([Security](Security.md)), so a new service cannot skip them by mistake. The metrics, traces and logs of
  every access come out of one component ([Operations](Operations.md)).
- **One pool instead of one per service.** Ten services with pools of 10 are 100 connections to the database; a
  gateway has one pool, sized once. It matters most with many replicas or with serverless functions.
- **Performance that doesn't depend on who writes the query.** One query per relation and never one per row, the
  reads of a level in parallel, each child of an include of one read once per query, streaming by batches
  ([Performance](../Performance.md)): every client gets them without doing anything. With an ORM per service, each
  team has to know how to avoid the N+1 of its ORM.
- **Consumers that would have no ORM.** A front end, a script, a pipeline or an AI agent over [MCP](Mcp.md) reads the
  data with its permissions, without a backend written by hand in between.
- **The same features for every service.** [Data changes](Changes.md), files, named queries and the synchronization
  of the schema are there for all of them at once.

## What the ORM in the service gives {#orm-advantages}

- **No network hop and no serialization.** An ORM gives objects in the memory of the service. Through the gateway each
  read travels as JSON: for a small query it is milliseconds, for a large one it counts (writing 520 MB of JSON takes
  about 4 s in the [TPC-H lab](../Performance.md#tpc-h)).
- **One component less.** The gateway needs replicas, deployment and monitoring; if it falls, every service is without
  data.
- **Transactions with logic in between.** An ORM opens a transaction, reads, decides in code, writes and commits.
  Through the gateway a transaction lives inside one request (a script, a batch of sentences).
- **The ecosystem.** Change tracking, lazy loading, mature migrations and the tools of each platform. The clients of
  the gateway generate the code of the domain and have typed queries, but the ecosystem of a mature ORM is larger.

## Delegating the work: reads of several levels in streaming {#streaming}

A read of several levels (customers with their nation and their orders, each order with its lines and their part)
consumed in streaming moves the heavy work to the gateway:

- **The reads:** one sentence per relation and level, in parallel on the connections of the pool.
- **The tree:** the children joined to their parents in memory; a part shared by thousands of lines is read once, also
  across batches.
- **The answer:** the rows decoded and written as JSON, batch by batch (NDJSON over REST, `query.stream` over
  WebSocket, the streams of the clients).

The service receives the rows already built, a batch at a time, and handles each batch when it arrives. It needs no ORM
and no pool, and its memory doesn't grow with the size of the result: it can be a small, cheap service.

Streaming also lowers the memory of the gateway. The same read of 50 000 customers in the TPC-H lab (SF1, PostgreSQL),
whole and in streaming:

| | Whole (JSON) | Streaming (NDJSON) |
| --- | ---: | ---: |
| First rows | 8.6 s | **0.24 s** |
| All the rows | 9.2 s | 7.2 s |
| Peak memory of the gateway | ~2.9 GB | **~0.6 GB** |

In streaming the gateway holds one batch with its includes, not the whole result.

### Scaling the gateway {#scaling}

The queries keep no state between requests: REST, WebSocket and stateless MCP need no session affinity
([Kubernetes](Operations.md#kubernetes)). The gateway scales with replicas behind a balancer, for example with an
autoscaler by CPU, while the services stay small all the time.

The work doesn't disappear, it moves. The saving comes from:

- **Concentration:** one tuned component, with its cache and its parallel reads, instead of N services doing it each
  in its own way.
- **Elasticity:** only the gateway grows at the peaks.
- **Sharing:** the pool and the cache of a read serve every consumer.

### The limits {#limits}

- **The database doesn't scale with the gateway.** More replicas don't make the database faster, and each replica has
  its own pool: 10 replicas with `max: 10` are 100 connections, and that sum must stay below what the database takes.
  The real limit is usually the database.
- **A stream holds a connection while it lasts.** On PostgreSQL a stream reads with a cursor, which keeps a connection
  until the last batch. A slow consumer keeps it longer, and many slow streams at once can use up the pool: size the
  pool with them in mind.
- **The bounded memory is PostgreSQL's.** On the other engines the read is brought whole before the first batch
  ([Memory bounded by design](../Performance.md#memory-bounded-by-design)); the service still receives batches.
- **The client is not free.** The service still receives and parses JSON. With NDJSON it parses a line per row and
  drops what it handled: light and bounded, but not zero. The network carries more than the binary protocol of the
  database.

## Which one, when {#which}

| Case | Better fit |
| --- | --- |
| Several services, in several languages, on the same data | Gateway |
| Rules of access by row or by role that must hold for everyone | Gateway |
| Front ends, scripts or AI agents that need data with permissions | Gateway |
| Many replicas or serverless functions that use up the connections of the database | Gateway |
| Reads of several levels consumed by small services | Gateway, in streaming |
| A monolith, or a service with complex transactional logic, in one language | ORM |
| Massive processes (ETL, exports of millions of rows) inside the same service | ORM, or the gateway in streaming |
| Very frequent queries where every millisecond counts | ORM |

They also combine: the service that owns a domain, with its transactional logic, uses its ORM; the reads of the other
services, the front ends, the reports, the integrations and the agents over MCP go through the gateway.
