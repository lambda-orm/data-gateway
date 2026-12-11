# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**767 of 2130 pass (36%)**; 1363 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 0 | 13 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 54 | 112 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 4 | 0 | 0 |
| `core.callback` | 0 | 66 | 0 |
| `core.criteriaapi` | 267 | 383 | 0 |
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
| `core.query` | 88 | 156 | 0 |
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
| 293 | setupCustomerData failed: | `ee.jakarta.tck.persistence.core.query.language.Client1#test_fetchjoin_Mx1_1` |
| 75 | Setup failed: | `ee.jakarta.tck.persistence.core.entitytest.remove.oneXmany.Client#remove1XMTest1` |
| 11 | subqueries are not there yet: λORM has none (L1 of the analysis) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#subqueryFromEntityTypeTest` |
| 8 | EXTRACT is not there yet | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client9#testExtractMonthFromDate` |
| 4 | persistBasicTest3 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest3` |
| 4 | the session is closed | `ee.jakarta.tck.persistence.se.entityManager.Client#queryMethodsAfterClose1Test` |
| 3 | ERROR: function mod(unknown, unknown) is not unique SOURCE: default ENTITY: product_table QUERY: "SELECT p.id AS \"id\", p.name AS \"name\", p.price AS \"price\", p.quantity AS \"q | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#modIntExpTest` |
| 3 | test_locateHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_locateHavingClause` |
| 3 | test_fetchjoin_1x1 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_fetchjoin_1x1` |
| 3 | queryTest17 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest17` |
| 3 | queryTest45 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest45` |
| 3 | queryTest61 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest61` |
| 3 | queryTest71 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#queryTest71` |
| 3 | test_groupBy failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_groupBy` |
| 3 | test_innerjoin_1x1 failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_innerjoin_1x1` |
| 3 | test_subquery_in failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_subquery_in` |
| 3 | test_lengthHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_lengthHavingClause` |
| 3 | test_concatHavingClause failed | `ee.jakarta.tck.persistence.core.query.language.Client2#test_concatHavingClause` |
| 3 | queryTest20 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#queryTest20` |
| 3 | queryTest21 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#queryTest21` |
| 3 | test_leftouterjoin_MxM failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#test_leftouterjoin_MxM` |
| 3 | executeUpdateTransactionRequiredExceptionTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#executeUpdateTransactionRequiredExceptionTest` |
| 3 | getSingleResultTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultTest` |
| 3 | joinMapStringJoinTypeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringJoinTypeTest` |
| 3 | joinMapAttributeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapAttributeTest` |
| 3 | joinMapStringTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringTest` |
| 3 | joinMapAttributeJoinTypeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapAttributeJoinTypeTest` |
| 3 | queryTest38 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest38` |
| 3 | queryTest43 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest43` |
| 3 | queryTest28 failed | `ee.jakarta.tck.persistence.core.query.language.Client3#queryTest28` |
| 3 | queryTest52 failed | `ee.jakarta.tck.persistence.core.query.language.Client3#queryTest52` |
| 3 | joinMapIllegalArgumentExceptionTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Join.Client1#joinMapIllegalArgumentExceptionTest` |
| 2 | JPQL: SQRT is not there yet in λORM (L7 of the analysis): SELECT SQRT(generatedAlias0.quantity) FROM Product generatedAlias0 WHERE (generatedAlias0.quantity = :cbp0) | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#sqrt` |
| 2 | persist1XMTest7IllegalStateException failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest7IllegalStateException` |
| 2 | the entity is new: there is nothing to read it from | `ee.jakarta.tck.persistence.core.override.callbacklistener.Client#postLoad` |
| 2 | fetchStringJoinTypeTest failed | `ee.jakarta.tck.persistence.core.query.language.Client2#fetchStringJoinTypeTest` |
| 2 | annotationEntityTest1 failed | `ee.jakarta.tck.persistence.core.annotations.entity.Client#annotationEntityTest1` |
| 2 | queryTest49 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#queryTest49` |
| 2 | queryTest53 failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#queryTest53` |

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
