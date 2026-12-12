# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**1839 of 2130 pass (86%)**; 291 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 10 | 3 | 0 |
| `core.StoredProcedureQuery` | 35 | 5 | 0 |
| `core.annotations` | 105 | 61 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 2 | 2 | 0 |
| `core.callback` | 66 | 0 | 0 |
| `core.criteriaapi` | 571 | 79 | 0 |
| `core.derivedid` | 12 | 0 | 0 |
| `core.entityManager` | 25 | 10 | 0 |
| `core.entityManager2` | 36 | 5 | 0 |
| `core.entityManagerFactory` | 7 | 3 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 142 | 14 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 17 | 0 | 0 |
| `core.inheritance` | 2 | 8 | 0 |
| `core.lock` | 12 | 6 | 0 |
| `core.metamodelapi` | 258 | 0 | 0 |
| `core.nestedembedding` | 3 | 0 | 0 |
| `core.override` | 21 | 5 | 0 |
| `core.persistenceUnitUtil` | 6 | 1 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 202 | 42 | 0 |
| `core.relationship` | 33 | 0 | 0 |
| `core.types` | 42 | 10 | 0 |
| `core.versioning` | 1 | 0 | 0 |
| `entitytest.persist` | 14 | 2 | 0 |
| `jpa22.generators` | 1 | 0 | 0 |
| `jpa22.query` | 2 | 0 | 0 |
| `jpa22.repeatable` | 7 | 6 | 0 |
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
| 4 | the named queries: | `ee.jakarta.tck.persistence.core.override.entity.Client#testNoEntityAnnotation` |
| 4 | test1 failed | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 4 | test2 failed | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test2` |
| 4 | the transaction was marked for rollback | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringStringArrayTest` |
| 3 | queryTest10 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest10` |
| 3 | queryTest32 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest32` |
| 3 | queryTest34 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest34` |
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
| 2 | annotationEntityTest1 failed | `ee.jakarta.tck.persistence.core.annotations.entity.Client#annotationEntityTest1` |
| 2 | FloatOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#FloatOperandResultTypeTests` |
| 2 | LongOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#LongOperandResultTypeTests` |
| 2 | BigIntegerOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#BigIntegerOperandResultTypeTests` |
| 2 | subClassInheritsCacheableTrue failed | `ee.jakarta.tck.persistence.jpa22.se.repeatable.secondarytable.Client#subClassInheritsCacheableTrue` |
| 2 | subqueries are not there yet: λORM has none (L1 of the analysis) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaDelete.Client#subquery` |
| 2 | sequenceGeneratorOnEntityTest failed | `ee.jakarta.tck.persistence.core.types.generator.Client4#sequenceGeneratorOnPropertyTest` |
| 2 | ERROR: could not determine data type of parameter $N SOURCE: default ENTITY: spouse_table QUERY: "SELECT s.id AS \"id\", s.firstname AS \"firstname\", s.maidenname AS \"maidenname\ | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client2#parameterExpressionIsNullTest` |
| 2 | queryTest70 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest70` |
| 2 | queryTest29 failed | `ee.jakarta.tck.persistence.core.query.language.Client3#queryTest29` |
| 2 | queryTest30 failed | `ee.jakarta.tck.persistence.core.query.language.Client3#queryTest30` |
| 2 | getVersionTest failed | `ee.jakarta.tck.persistence.core.query.language.Client3#test_selectVERSION` |
| 2 | elementCollectionBasicType failed | `ee.jakarta.tck.persistence.core.annotations.elementcollection.Client2#elementCollectionBasicType` |
| 2 | queryTest52 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client1#queryTest52` |
| 2 | ERROR: syntax error at or near "=" SOURCE: default ENTITY: order_table QUERY: "SELECT o.id AS \"id\", o.totalprice AS \"totalprice\", o.fk4_for_customer_table AS \"fk4_for_customer | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client6#disjunction` |
| 2 | ERROR: operator does not exist: integer + text SOURCE: default ENTITY: alias_table QUERY: "SELECT a.id AS \"id\", a.alias AS \"alias\", a.fk1_for_customer_table AS \"fk1_for_custom | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client4#locateExpressionStringIntTest` |
| 2 | convertsTest failed | `ee.jakarta.tck.persistence.core.annotations.convert.Client#convertsTest` |
| 2 | propertyDotNotationTest failed | `ee.jakarta.tck.persistence.core.annotations.orderby.Client2#fieldDotNotationTest` |
| 2 | the schema generation: jakarta.persistence.schema-generation.drop-script-source is SQL of the client, which the gateway doesn't run | `ee.jakarta.tck.persistence.se.schemaGeneration.scripts.Client#executeDropScriptReaderTest` |
| 1 | appropriateSuffixesTest failed | `ee.jakarta.tck.persistence.core.query.language.Client1#appropriateSuffixesTest` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
