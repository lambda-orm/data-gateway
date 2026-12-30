# The Spring lab

Can a usual Spring application use the provider of JPA of the Data Gateway in place of Hibernate? This lab answers with
one: **a shop** (a catalog, customers, orders) of Spring Boot 3.5 and Spring Data JPA, with a REST API, Bean Validation,
auditing and the service layer of a real application, run **unchanged** on two providers against the same Postgres:

- **gateway**: the provider of the Data Gateway (`data-gateway-jpa-spring-boot-3-starter`), no Hibernate nor JDBC: the
  schema of λORM generated from the entities (JPA first) and pushed by the administration of the gateway;
- **hibernate**: Spring Boot's default, Hibernate with JDBC (`spring-boot-starter-data-jpa`), its tables from the same
  entities (`ddl-auto: create-drop`).

Each scenario checks what it does against what it seeded (so the same checks hold on both) and takes its time; the
report puts both runs side by side. The TCK measures the specification; this lab measures what an application uses,
and what the TCK doesn't see: Spring's integration, the translation of errors, the concurrency, the times.

## Run it

How to start and stop it, and every access (the gateway, its user and key, Postgres), is in [DEPLOY.md](DEPLOY.md).

```bash
lab/spring-jpa/run.sh                                         # gateway (auto), gateway-script, gateway-interactive, hibernate, report
DATA_GATEWAY_IMAGE=flaviorita/data-gateway:<tag> lab/spring-jpa/run.sh gateway report
KEEP=1 lab/spring-jpa/run.sh                                  # keeps Postgres and the gateway up
```

It needs Docker, and the provider installed in the repository of `packages/client-java/scripts/mvn.sh` (`npm test` of
`client-java`, or `scripts/mvn.sh -f jpa/pom.xml install`). Maven runs in Docker. Postgres listens on 127.0.0.1:55462,
the gateway on 19591 (data) and 19592 (administration). The size of the lab is in
`src/main/resources/application.yaml` (`lab.*`). The runs: `gateway` (`lambdaorm.gateway.transactions` of the provider by
default, `auto`), `gateway-script` and `gateway-interactive` (by `LAB_TRANSACTIONS`) and `hibernate`; the exit code is
1 when a check of a run other than `gateway-script` fails (that one shows what `script` doesn't give).
The results: `results/<run>.json` and the report `results/RESULT_<time>.md`.

## The application

| Part | What it uses |
| --- | --- |
| `domain` | `Category`, `Customer` (an `@Embedded` address, an enum, `@Version`, `@CreatedDate`), `Product` (`@ManyToOne` LAZY, an `@ElementCollection` of tags, `@Version`, Bean Validation), `PurchaseOrder` (`@OneToMany` with cascade and orphanRemoval, `@OrderBy`), `OrderLine`; ids `IDENTITY` |
| `repo` | Spring Data: derived queries (by a relation, by an embedded value, `Top5`, `Between`, `countBy`, `existsBy`), `Page`, `Slice`, `Sort` by a relation, projections of interfaces (with aliases), `SELECT NEW` of a record, `@Query` of JPQL (`GROUP BY`, `HAVING`, `NOT EXISTS`, `JOIN FETCH`, a join of an element collection), `@EntityGraph`, `@Modifying`, `Stream`, Specifications, query by example, `@Lock`, a native query |
| `service` | `@Transactional`: an order takes the stock of its products (guarded by their versions) or rolls back (out of stock); a cancel gives it back; a retry on a conflict of versions |
| `web` | `@RestController`s of records (not entities), `@Valid`, a `@RestControllerAdvice` (404, 400, 409), open in view (the LAZY relations read while the response is made) |
| `lab` | the scenarios (`LabRunner`), their results (`Results`), the report (`Report`) |

## The scenarios

| Group | What |
| --- | --- |
| Seed | `saveAll` of the categories, the products with their tags (by 500), the customers |
| Repository | each kind of query of Spring Data above, its result checked |
| Transaction | an order and its total; out of stock: nothing stays; a cancel; `LazyInitializationException` outside of a transaction; `JOIN FETCH`; a stale copy rejected (optimistic lock); a bulk update; Bean Validation on persist; a duplicated unique key as `DataIntegrityViolationException` |
| Concurrency | threads placing orders on a few products at once, retried on conflicts: no stock lost nor oversold, the lines agree with the stock taken |
| Report | sales by category (`SELECT NEW`, `SUM`, `COUNT DISTINCT`), the best customers (`HAVING`), the customers without orders (`NOT EXISTS`) |
| Web | the API over HTTP: searches, 404, 400, 201, 409, a cancel; then the time per request of reads and of orders |
| Gap | what the provider is known not to do: a native query of SQL (its native queries are of λORM), `PESSIMISTIC_WRITE`; `GAP` when they fail |

## Results (2026-12-30: gateway 9.51.0, provider 0.5.0, Hibernate 6.6.53, 2000 products, 500 customers)

| | gateway (auto, the default) | gateway (script) | gateway (interactive) | Hibernate |
| --- | --- | --- | --- | --- |
| checks | 45 ok, 1 GAP | 36 ok, 8 FAIL, 2 GAP | 45 ok, 1 GAP | 46 ok |
| seed: 2000 products with tags | 3.4 s | 0.32 s | 3.5 s | 0.69 s |
| 8 threads × 25 orders on 5 products | 514 orders/s | — | 449 orders/s | 612 orders/s |
| GET a page of a search | 7.0 ms | 7.2 ms | 8.1 ms | 6.6 ms |
| GET an order with its lines | 3.8 ms | 4.7 ms | 4.9 ms | 3.3 ms |
| POST an order | 9.1 ms | 8.9 ms | 8.3 ms | 6.4 ms |

The checks are those of 2026-12-13 (below). Against Hibernate in the same run, `auto` reads at 1.1× (1.05× to 1.3× before)
and writes an order at 1.4× (1.7× before); a page of a search in `interactive`, from 18.3 to 8.1 ms. The seed of
`IDENTITY` entities stays the slow part: 4.9× (5.6× before), a round trip for each one. One run of each, on a machine
with other work: small differences are noise. The whole report: `results/RESULT_2026-12-30T11-56-53.md`.

## Findings (2026-12-13: gateway 9.6 `g16`, provider 0.1.0, Hibernate 6.6.53, 2000 products, 500 customers)

| | gateway (auto, the default) | gateway (script) | gateway (interactive) | Hibernate |
| --- | --- | --- | --- | --- |
| checks | 45 ok, 1 GAP | 36 ok, 8 FAIL, 2 GAP | 45 ok, 1 GAP | 46 ok |
| seed: 2000 products with tags | 5.1 s | 0.39 s | 5.4 s | 0.91 s |
| 8 threads × 25 orders on 5 products | 404 orders/s | — | 474 orders/s | 575 orders/s |
| GET a page of a search | 7.9 ms | 7.2 ms | 18.3 ms | 7.5 ms |
| GET an order with its lines | 4.7 ms | 5.5 ms | 6.0 ms | 3.5 ms |
| POST an order | 10.5 ms | 10.3 ms | 10.7 ms | 6.0 ms |

- **Spring Data on another provider validates `@Query` with the grammar of JPQL**, not with the one of HQL: it
  rejects at startup (`BadJpqlGrammarException`, the context doesn't start) what Hibernate takes: a parameter named
  `:min` (a function of JPQL), `ORDER BY sum(…)` (order by an alias of the `SELECT`), an alias on `JOIN FETCH` (an
  `@EntityGraph` instead). One query of HQL in an application is enough to stop it.
- **`auto` (the default of the provider) is what a Spring application expects**: a transaction is a script until it
  needs an interactive one; a `persist` of an `IDENTITY` entity is one (its id is there after the `save`, as on JDBC).
  With `script`, `return orders.save(order).getId()` inside `@Transactional` gives null (the 8 FAIL of that run: the
  order placed has no id to read, cancel or show); it is for applications that assign their ids (`UUID`) or don't
  read them in the transaction, and writes a `saveAll` in one round trip (0.39 s against 0.91 s of Hibernate).
- **Interactive transactions**: one per thread of the application at once, so `transactions.maxPerCredential` of the
  gateway (5 by default) must be at least its threads (`data-gateway.config.yaml`: 32); each `persist` of an
  `IDENTITY` entity is a round trip (the seed: 5.1 s against 0.91 s of Hibernate on JDBC). `PESSIMISTIC_WRITE` works
  in them. A gateway without them (`transactions.enabled: false`) makes `auto` a `script`, with a warning.
- **The provider fixed by the lab** (CHANGELOG of `client-java/jpa`): the script of a `saveAll` with element
  collections (longer than `scripts.maxLength`), a `JOIN` of an embedded value and of a collection of values, the
  stale copy of a `merge`, the translation of a duplicated key (`DuplicateKeyException`) and of the other constraints
  (`DataIntegrityViolationException`), a check per flush of the detached entities (343 s → 5 s), `auto` by default.
- **The gap that stays**: a native query of SQL (the gateway runs no SQL; a native query is of λORM).
- Times: the reads are about those of Hibernate to 1.4× (the HTTP of the gateway, the translation of each query), the
  writes 1.7×; the concurrency of versions works the same (no stock lost nor oversold).
