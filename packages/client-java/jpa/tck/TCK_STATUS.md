# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**1454 of 2130 pass (68%)**; 676 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 10 | 3 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 63 | 103 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 4 | 0 | 0 |
| `core.callback` | 28 | 38 | 0 |
| `core.criteriaapi` | 491 | 159 | 0 |
| `core.derivedid` | 0 | 12 | 0 |
| `core.entityManager` | 20 | 15 | 0 |
| `core.entityManager2` | 36 | 5 | 0 |
| `core.entityManagerFactory` | 7 | 3 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 128 | 28 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 16 | 1 | 0 |
| `core.inheritance` | 2 | 8 | 0 |
| `core.lock` | 12 | 6 | 0 |
| `core.metamodelapi` | 258 | 0 | 0 |
| `core.nestedembedding` | 3 | 0 | 0 |
| `core.override` | 2 | 24 | 0 |
| `core.persistenceUnitUtil` | 6 | 1 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 119 | 125 | 0 |
| `core.relationship` | 19 | 14 | 0 |
| `core.types` | 23 | 29 | 0 |
| `core.versioning` | 1 | 0 | 0 |
| `entitytest.persist` | 14 | 2 | 0 |
| `jpa22.generators` | 1 | 0 | 0 |
| `jpa22.query` | 2 | 0 | 0 |
| `jpa22.repeatable` | 4 | 9 | 0 |
| `jpa22.se` | 1 | 1 | 0 |
| `se.cache` | 5 | 6 | 0 |
| `se.descriptor` | 0 | 1 | 0 |
| `se.entityManager` | 84 | 17 | 0 |
| `se.entityManagerFactory` | 2 | 0 | 1 |
| `se.pluggability` | 15 | 0 | 0 |
| `se.resource_local` | 17 | 0 | 0 |
| `se.schemaGeneration` | 0 | 25 | 0 |

## The most frequent reasons of the failures

| Tests | Reason | One of them |
| ---: | --- | --- |
| 22 | No Persistence provider to generate schema named JPATCK | `ee.jakarta.tck.persistence.se.schemaGeneration.annotations.index.Client#indexTest` |
| 11 | IllegalArgumentException: Product is not an entity of the persistence unit | `ee.jakarta.tck.persistence.core.callback.xml.Client#preRemoveCascadeTest` |
| 9 | the transaction was marked for rollback | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringTest` |
| 8 | DIDTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.joincolumn.Client#didTest` |
| 8 | EXTRACT is not there yet | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client9#testExtractMonthFromDate` |
| 6 | Setup failed: | `ee.jakarta.tck.persistence.se.cache.xml.all.Client#containsTest` |
| 5 | test1 failed | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 5 | DTDTest failed | `ee.jakarta.tck.persistence.core.derivedid.ex4a.Client#DIDTest` |
| 5 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC]  , actual: [ListenerC, ListenerB] | `ee.jakarta.tck.persistence.core.callback.listeneroverride.Client#prePersistMultiCascadeTest` |
| 5 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC]  , actual: [ListenerB, ListenerC] | `ee.jakarta.tck.persistence.core.callback.listener.Client#prePersistMultiCascadeTest` |
| 4 | the named queries: | `ee.jakarta.tck.persistence.core.override.entity.Client#testNoEntityAnnotation` |
| 4 | test2 failed | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test2` |
| 3 | test_groupBy_1 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_groupBy_1` |
| 3 | queryTest10 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest10` |
| 3 | queryTest32 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest32` |
| 3 | queryTest34 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest34` |
| 3 | queryTest60 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest60` |
| 3 | test_subquery_between failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_between` |
| 3 | test_subquery_exists_02 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_exists_02` |
| 3 | test_subquery_join failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_join` |
| 3 | test_subquery_like failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_like` |
| 3 | ERROR: function mod(unknown, unknown) is not unique SOURCE: default ENTITY: product_table QUERY: "SELECT p.id AS \"id\", p.name AS \"name\", p.price AS \"price\", p.quantity AS \"q | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#modIntExpTest` |
| 3 | test_locateHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_locateHavingClause` |
| 3 | test_fetchjoin_1x1 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_fetchjoin_1x1` |
| 3 | queryTest71 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest71` |
| 3 | test_groupBy failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_groupBy` |
| 3 | test_innerjoin_1x1 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_innerjoin_1x1` |
| 3 | test_subquery_in failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_subquery_in` |
| 3 | test_lengthHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_lengthHavingClause` |
| 3 | test_concatHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_concatHavingClause` |
| 3 | elementCollectionTest failed | `ee.jakarta.tck.persistence.core.annotations.mapkeyenumerated.Client#elementCollectionTest` |
| 3 | test_leftouterjoin_MxM failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#test_leftouterjoin_MxM` |
| 3 | getSingleResultTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultTest` |
| 3 | joinMapStringJoinTypeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringJoinTypeTest` |
| 3 | joinMapAttributeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapAttributeTest` |
| 3 | joinMapStringTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringTest` |
| 3 | joinMapAttributeJoinTypeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapAttributeJoinTypeTest` |
| 3 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC, Product]  , actual: [] | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveMultiTest` |
| 3 | queryTest38 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest38` |
| 3 | queryTest43 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest43` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
