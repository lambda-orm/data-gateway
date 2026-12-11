# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**916 of 2130 pass (43%)**; 1214 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 0 | 13 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 54 | 112 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 4 | 0 | 0 |
| `core.callback` | 0 | 66 | 0 |
| `core.criteriaapi` | 399 | 251 | 0 |
| `core.derivedid` | 0 | 12 | 0 |
| `core.entityManager` | 20 | 15 | 0 |
| `core.entityManager2` | 0 | 41 | 0 |
| `core.entityManagerFactory` | 7 | 3 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 111 | 45 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 16 | 1 | 0 |
| `core.inheritance` | 0 | 10 | 0 |
| `core.lock` | 3 | 15 | 0 |
| `core.metamodelapi` | 29 | 229 | 0 |
| `core.nestedembedding` | 1 | 2 | 0 |
| `core.override` | 0 | 26 | 0 |
| `core.persistenceUnitUtil` | 6 | 1 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 105 | 139 | 0 |
| `core.relationship` | 7 | 26 | 0 |
| `core.types` | 4 | 48 | 0 |
| `core.versioning` | 1 | 0 | 0 |
| `entitytest.persist` | 14 | 2 | 0 |
| `jpa22.generators` | 0 | 1 | 0 |
| `jpa22.query` | 2 | 0 | 0 |
| `jpa22.repeatable` | 1 | 12 | 0 |
| `jpa22.se` | 1 | 1 | 0 |
| `se.cache` | 5 | 6 | 0 |
| `se.descriptor` | 0 | 1 | 0 |
| `se.entityManager` | 32 | 69 | 0 |
| `se.entityManagerFactory` | 2 | 0 | 1 |
| `se.pluggability` | 15 | 0 | 0 |
| `se.resource_local` | 16 | 1 | 0 |
| `se.schemaGeneration` | 0 | 25 | 0 |

## The most frequent reasons of the failures

| Tests | Reason | One of them |
| ---: | --- | --- |
| 463 | the classes are not associated (below) | `ee.jakarta.tck.persistence.core.annotations.mapkeycolumn.Client#mapKeyColumnUpdatableFalseTest` |
| 75 | Setup failed: | `ee.jakarta.tck.persistence.core.entitytest.remove.oneXmany.Client#remove1XMTest1` |
| 13 | subqueries are not there yet: λORM has none (L1 of the analysis) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#subqueryFromEntityTypeTest` |
| 8 | EXTRACT is not there yet | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client9#testExtractMonthFromDate` |
| 5 | queryTest61 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest61` |
| 4 | persistBasicTest3 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest3` |
| 4 | the session is closed | `ee.jakarta.tck.persistence.se.entityManager.Client#queryMethodsAfterClose1Test` |
| 3 | test_subquery_ALL_EQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ALL_EQ` |
| 3 | test_subquery_ALL_GT failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ALL_GT` |
| 3 | test_subquery_ALL_LT failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ALL_LT` |
| 3 | test_subquery_ANY_EQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ANY_EQ` |
| 3 | test_subquery_ANY_GT failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ANY_GT` |
| 3 | test_subquery_ANY_LT failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ANY_LT` |
| 3 | test_groupBy_1 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_groupBy_1` |
| 3 | queryTest10 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest10` |
| 3 | queryTest32 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest32` |
| 3 | queryTest33 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest33` |
| 3 | queryTest34 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest34` |
| 3 | queryTest39 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest39` |
| 3 | queryTest60 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest60` |
| 3 | queryTest62 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest62` |
| 3 | queryTest63 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#queryTest63` |
| 3 | test_subquery_ALL_GTEQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ALL_GTEQ` |
| 3 | test_subquery_ALL_LTEQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ALL_LTEQ` |
| 3 | test_subquery_SOME_GTEQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_SOME_GTEQ` |
| 3 | test_subquery_SOME_LTEQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_SOME_LTEQ` |
| 3 | test_SQRTWhereClause failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_SQRTWhereClause` |
| 3 | test_subquery_between failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_between` |
| 3 | test_subquery_exists_02 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_exists_02` |
| 3 | test_subquery_join failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_join` |
| 3 | test_subquery_like failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_like` |
| 3 | test_subquery_ALL_NOTEQ failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_ALL_NOTEQ` |
| 3 | ERROR: function mod(unknown, unknown) is not unique SOURCE: default ENTITY: product_table QUERY: "SELECT p.id AS \"id\", p.name AS \"name\", p.price AS \"price\", p.quantity AS \"q | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#modIntExpTest` |
| 3 | test_locateHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_locateHavingClause` |
| 3 | test_fetchjoin_1x1 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_fetchjoin_1x1` |
| 3 | queryTest17 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest17` |
| 3 | queryTest45 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest45` |
| 3 | queryTest71 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest71` |
| 3 | test_groupBy failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_groupBy` |
| 3 | test_innerjoin_1x1 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_innerjoin_1x1` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
| 145 | <class>: only basic fields in the values of an @ElementCollection | `ee.jakarta.tck.persistence.core.annotations.orderby.Client3#propertyElementCollectionBasicType` |
| 65 | <class>: the id is generated (…), but uni1xmperson.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.collectionattribute.Client#getCollectionType` |
| 65 | <class>: the id is generated (…), but uni1xmproject.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.collectionattribute.Client#getCollectionType` |
| 63 | <class>: mAddress: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: mAddress_inherited: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: which property <name> coltab_address is the value? [street, city, state, zip] (…)) | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 52 | <class>: the id is generated (…), but bidirmx1person.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.managedtype.Client#getSetStringClassIllegalArgumentExceptionTest` |
| 52 | <class>: the id is generated (…), but bidirmx1project.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.managedtype.Client#getSetStringClassIllegalArgumentExceptionTest` |
| 51 | <class>: a relation <name> an embeddable is not supported | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: address.mZipcode: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressCity nor city (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressState nor state (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressStreet nor street (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 42 | <class>: product_table has no <name> entityName (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postLoadCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postLoadCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postPersistCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postPersistCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postRemoveCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postRemoveCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postUpdateCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postUpdateCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> prePersistCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> prePersistCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> preRemoveCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> preRemoveCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> preUpdateCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> preUpdateCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> testName (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 35 | <class>: @ElementCollection is a list relation <name> cust_table to the entity <name> its values | `ee.jakarta.tck.persistence.core.annotations.orderby.Client3#propertyElementCollectionBasicType` |
| 33 | <class>: lineitem_table has no <name> entityName (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postLoadCalled (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postLoadCalls (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postPersistCalled (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postPersistCalls (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postRemoveCalled (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postRemoveCalls (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postUpdateCalled (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> postUpdateCalls (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
| 33 | <class>: lineitem_table has no <name> prePersistCalled (…) | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveCascadeTest` |
