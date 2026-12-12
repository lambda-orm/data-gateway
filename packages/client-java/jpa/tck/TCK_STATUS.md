# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**1915 of 2130 pass (89%)**; 215 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 10 | 3 | 0 |
| `core.StoredProcedureQuery` | 35 | 5 | 0 |
| `core.annotations` | 137 | 29 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 2 | 2 | 0 |
| `core.callback` | 66 | 0 | 0 |
| `core.criteriaapi` | 586 | 64 | 0 |
| `core.derivedid` | 12 | 0 | 0 |
| `core.entityManager` | 25 | 10 | 0 |
| `core.entityManager2` | 36 | 5 | 0 |
| `core.entityManagerFactory` | 7 | 3 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 142 | 14 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 17 | 0 | 0 |
| `core.inheritance` | 6 | 4 | 0 |
| `core.lock` | 12 | 6 | 0 |
| `core.metamodelapi` | 258 | 0 | 0 |
| `core.nestedembedding` | 3 | 0 | 0 |
| `core.override` | 25 | 1 | 0 |
| `core.persistenceUnitUtil` | 6 | 1 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 220 | 24 | 0 |
| `core.relationship` | 33 | 0 | 0 |
| `core.types` | 43 | 9 | 0 |
| `core.versioning` | 1 | 0 | 0 |
| `entitytest.persist` | 14 | 2 | 0 |
| `jpa22.generators` | 1 | 0 | 0 |
| `jpa22.query` | 2 | 0 | 0 |
| `jpa22.repeatable` | 9 | 4 | 0 |
| `jpa22.se` | 0 | 2 | 0 |
| `se.cache` | 1 | 10 | 0 |
| `se.descriptor` | 1 | 0 | 0 |
| `se.entityManager` | 101 | 0 | 0 |
| `se.entityManagerFactory` | 2 | 0 | 1 |
| `se.pluggability` | 15 | 0 | 0 |
| `se.resource_local` | 17 | 0 | 0 |
| `se.schemaGeneration` | 9 | 16 | 0 |

## The most frequent reasons of the failures

| Tests | Reason | One of them |
| ---: | --- | --- |
| 14 | the schema generation: jakarta.persistence.schema-generation.create-script-source is SQL of the client, which the gateway doesn't run | `ee.jakarta.tck.persistence.se.schemaGeneration.annotations.index.Client#indexTest` |
| 6 | Setup failed: | `ee.jakarta.tck.persistence.se.cache.xml.all.Client#containsTest` |
| 4 | the transaction was marked for rollback | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringStringArrayTest` |
| 3 | queryTest32 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest32` |
| 3 | test_subquery_join failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_join` |
| 3 | queryTest17 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest17` |
| 3 | queryTest61 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest61` |
| 3 | queryTest71 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest71` |
| 3 | test_leftouterjoin_MxM failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#test_leftouterjoin_MxM` |
| 3 | getSingleResultTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultTest` |
| 3 | queryTest43 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest43` |
| 3 | ERROR: cannot cast type time without time zone to timestamp without time zone SOURCE: default ENTITY: criteria_test_table QUERY: "SELECT c.id AS \"id\", c.date_val AS \"date_val\", | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client9#testExtractMinuteFromTime` |
| 2 | persist1XMTest7IllegalStateException failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest7IllegalStateException` |
| 2 | mapKeyJoinColumn Failed | `ee.jakarta.tck.persistence.jpa22.repeatable.mapkeyjoincolumn.Client#mapKeyJoinColumnTest` |
| 2 | containsTest failed | `ee.jakarta.tck.persistence.se.cache.xml.enableselective.Client#containsTest` |
| 2 | subClassInheritsCacheableTrue failed | `ee.jakarta.tck.persistence.jpa22.se.repeatable.secondarytable.Client#subClassInheritsCacheableTrue` |
| 2 | subqueries are not there yet: λORM has none (L1 of the analysis) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaDelete.Client#subquery` |
| 2 | sequenceGeneratorOnEntityTest failed | `ee.jakarta.tck.persistence.core.types.generator.Client4#sequenceGeneratorOnPropertyTest` |
| 2 | ERROR: could not determine data type of parameter $N SOURCE: default ENTITY: spouse_table QUERY: "SELECT s.id AS \"id\", s.firstname AS \"firstname\", s.maidenname AS \"maidenname\ | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client2#parameterExpressionIsNullTest` |
| 2 | queryTest52 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client1#queryTest52` |
| 2 | queryTest10 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client2#queryTest10` |
| 2 | ERROR: syntax error at or near "=" SOURCE: default ENTITY: order_table QUERY: "SELECT o.id AS \"id\", o.totalprice AS \"totalprice\", o.fk4_for_customer_table AS \"fk4_for_customer | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client6#disjunction` |
| 2 | ERROR: operator does not exist: integer + text SOURCE: default ENTITY: alias_table QUERY: "SELECT a.id AS \"id\", a.alias AS \"alias\", a.fk1_for_customer_table AS \"fk1_for_custom | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client4#locateExpressionStringIntTest` |
| 2 | convertsTest failed | `ee.jakarta.tck.persistence.core.annotations.convert.Client#convertsTest` |
| 2 | the schema generation: jakarta.persistence.schema-generation.drop-script-source is SQL of the client, which the gateway doesn't run | `ee.jakarta.tck.persistence.se.schemaGeneration.scripts.Client#executeDropScriptReaderTest` |
| 1 | treatJoinClassTest failed | `ee.jakarta.tck.persistence.core.query.language.Client1#treatJoinClassTest` |
| 1 | sumAsDoubleTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#sumAsDoubleTest` |
| 1 | toFloat test failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#toFloat` |
| 1 | TREAT is not supported | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#treatPathClassTest` |
| 1 | a result of the query is a LocalDate, not a Date: SELECT CURRENT_DATE FROM Product generatedAlias0 WHERE (generatedAlias0.id = :cbp0) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#currentDate` |
| 1 | prodExpNumTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#prodExpNumTest` |
| 1 | toBigDecimal test failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#toBigDecimal` |
| 1 | the value N is not a int: Numeric value (N) out of range of int (-N - N) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#toBigInteger` |
| 1 | dateTimeTest: Schema verification failed | `ee.jakarta.tck.persistence.core.types.datetime.Client#dateTimeTest` |
| 1 | orderColumn test failed | `ee.jakarta.tck.persistence.core.annotations.ordercolumn.Client1#orderColumn` |
| 1 | persist1XMTest2 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest2` |
| 1 | nonEntityTest2 failed, reason: null | `ee.jakarta.tck.persistence.core.inheritance.nonentity.Client#nonEntityTest2` |
| 1 | nonEntityTest3 failed, reason: Did not get the Expected Exception | `ee.jakarta.tck.persistence.core.inheritance.nonentity.Client#nonEntityTest3` |
| 1 | JPQL: NAMEONLYINANNOTATION is not an entity of the persistence unit: SELECT m FROM NAMEONLYINANNOTATION m | `ee.jakarta.tck.persistence.core.override.entity.Client#testNameOnlyInAnnotation` |
| 1 | addNamedEntityGraphStringEntityGraphTest failed | `ee.jakarta.tck.persistence.core.EntityGraph.Client#addNamedEntityGraphStringEntityGraphTest` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
