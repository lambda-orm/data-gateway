# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**96 of 2130 pass (4%)**; 2034 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 0 | 13 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 7 | 159 | 0 |
| `core.basic` | 0 | 2 | 0 |
| `core.cache` | 0 | 4 | 0 |
| `core.callback` | 0 | 66 | 0 |
| `core.criteriaapi` | 0 | 650 | 0 |
| `core.derivedid` | 0 | 12 | 0 |
| `core.entityManager` | 0 | 35 | 0 |
| `core.entityManager2` | 0 | 41 | 0 |
| `core.entityManagerFactory` | 0 | 10 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 43 | 113 | 0 |
| `core.enums` | 0 | 53 | 0 |
| `core.exceptions` | 0 | 17 | 0 |
| `core.inheritance` | 0 | 10 | 0 |
| `core.lock` | 0 | 18 | 0 |
| `core.metamodelapi` | 13 | 245 | 0 |
| `core.nestedembedding` | 1 | 2 | 0 |
| `core.override` | 0 | 26 | 0 |
| `core.persistenceUnitUtil` | 0 | 7 | 0 |
| `core.persistenceUtil` | 0 | 1 | 0 |
| `core.query` | 0 | 244 | 0 |
| `core.relationship` | 5 | 28 | 0 |
| `core.types` | 1 | 51 | 0 |
| `core.versioning` | 0 | 1 | 0 |
| `entitytest.persist` | 5 | 11 | 0 |
| `jpa22.generators` | 0 | 1 | 0 |
| `jpa22.query` | 0 | 2 | 0 |
| `jpa22.repeatable` | 0 | 13 | 0 |
| `jpa22.se` | 0 | 2 | 0 |
| `se.cache` | 0 | 11 | 0 |
| `se.descriptor` | 0 | 1 | 0 |
| `se.entityManager` | 0 | 101 | 0 |
| `se.entityManagerFactory` | 1 | 1 | 1 |
| `se.pluggability` | 15 | 0 | 0 |
| `se.resource_local` | 0 | 17 | 0 |
| `se.schemaGeneration` | 0 | 25 | 0 |

## The most frequent reasons of the failures

| Tests | Reason | One of them |
| ---: | --- | --- |
| 1872 | the classes are not associated (below) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 75 | Setup failed: | `ee.jakarta.tck.persistence.core.entitytest.remove.oneXmany.Client#remove1XMTest1` |
| 4 | persistBasicTest3 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest3` |
| 3 | persistBasicTest5 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest5` |
| 2 | persist1XMTest3 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest3` |
| 2 | persist1XMTest4 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest4` |
| 2 | persist1XMTest5 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest5` |
| 2 | persist1XMTest6 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest6` |
| 2 | persist1XMTest7IllegalStateException failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest7IllegalStateException` |
| 2 | persistBasicTest4 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest4` |
| 1 | ! Jakarta Persistence Java N date and time types test setup failed | `ee.jakarta.tck.persistence.core.types.datetime.Client#dateTimeTest` |
| 1 | persist1XMTest2 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest2` |
| 1 | persist1XMTest10 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest10` |
| 1 | persist1XMTest11 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest11` |
| 1 | persist1XMTest12 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest12` |
| 1 | persist1XMTest13 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest13` |
| 1 | persist1XMTest15 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest15` |
| 1 | EM1XMTest failed | `ee.jakarta.tck.persistence.core.annotations.embeddable.Client#EM1XMTest` |
| 1 | detachBasicTest2 failed | `ee.jakarta.tck.persistence.core.entitytest.detach.basic.Client#detachBasicTest2` |
| 1 | detachMX1Test1 failed | `ee.jakarta.tck.persistence.core.entitytest.detach.manyXone.Client#detachMX1Test1` |
| 1 | getMetamodelIllegalStateExceptionTest failed | `ee.jakarta.tck.persistence.se.entityManagerFactory.Client1#getMetamodelIllegalStateExceptionTest` |
| 1 | NE1XMTest2 failed | `ee.jakarta.tck.persistence.core.nestedembedding.Client#NE1XMTest2` |
| 1 | NE1XMTest3 failed | `ee.jakarta.tck.persistence.core.nestedembedding.Client#NE1XMTest3` |
| 1 | getCriteriaBuilderTest failed | `ee.jakarta.tck.persistence.core.entityManagerFactory.Client2#getCriteriaBuilderTest` |
| 1 | getMetamodelTest failed | `ee.jakarta.tck.persistence.core.entityManagerFactory.Client2#getMetamodelTest` |
| 1 | getPersistenceUnitUtil failed | `ee.jakarta.tck.persistence.core.entityManagerFactory.Client2#getPersistenceUnitUtil` |
| 1 | removeBasicTest1 failed | `ee.jakarta.tck.persistence.core.entitytest.remove.basic.Client#removeBasicTest1` |
| 1 | removeBasicTest3 failed | `ee.jakarta.tck.persistence.core.entitytest.remove.basic.Client#removeBasicTest3` |
| 1 | removeMergeBasicTest failed, reason: Entity with id N was found: A@….  It means the previous commit unexpectedly succeeded. | `ee.jakarta.tck.persistence.core.entitytest.remove.basic.Client#removeMergeBasicTest` |
| 1 | cascadeAll1XMTest2 failed | `ee.jakarta.tck.persistence.core.entitytest.cascadeall.oneXmany.Client#cascadeAll1XMTest2` |
| 1 | lobTest failed | `ee.jakarta.tck.persistence.core.annotations.lob.Client#lobTest` |
| 1 | getParameterIntIllegalArgumentException2Test failed | `ee.jakarta.tck.persistence.core.query.apitests.Client2#getParameterIntIllegalArgumentException2Test` |
| 1 | getDeclaredList2 Test  failed | `ee.jakarta.tck.persistence.core.metamodelapi.listattribute.Client#getDeclaredList2` |
| 1 | getDeclaredList Test  failed | `ee.jakarta.tck.persistence.core.metamodelapi.listattribute.Client#getDeclaredList` |
| 1 | getList Test  failed | `ee.jakarta.tck.persistence.core.metamodelapi.listattribute.Client#getList` |
| 1 | getCollectionType Test failed | `ee.jakarta.tck.persistence.core.metamodelapi.listattribute.Client#getCollectionType` |
| 1 | getList2 Test  failed | `ee.jakarta.tck.persistence.core.metamodelapi.listattribute.Client#getList2` |
| 1 | persistMX1Test10 failed | `ee.jakarta.tck.persistence.core.entitytest.persist.manyXone.Client#persistMX1Test10` |
| 1 | persistMX1Test1 failed | `ee.jakarta.tck.persistence.core.entitytest.persist.manyXone.Client#persistMX1Test1` |
| 1 | persistMX1Test2 failed | `ee.jakarta.tck.persistence.core.entitytest.persist.manyXone.Client#persistMX1Test2` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
| 1432 | <class> has no @Id | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 1073 | <class> is not an entity (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 983 | <class>: employee has no <name> department (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 891 | <class>: department has no <name> lastNameEmployees (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 836 | <class>: lineitem_table has no <name> order (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 836 | <class>: lineitem_table has no <name> product (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 836 | <class>: order_table has no <name> lineItemsCollection (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 836 | <class>: order_table has no <name> sampleLineItem (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 836 | <class>: product_table has no <name> partNumber (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 806 | <class>: the domain has no <name> HardwareProduct (…) is the name of the entity <name> λORM) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 806 | <class>: the domain has no <name> SoftwareProduct (…) is the name of the entity <name> λORM) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: address has no <name> phones (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: alias_table has no <name> customerNoop (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: alias_table has no <name> customers (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: alias_table has no <name> customersNoop (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: creditcard_table has no <name> customer (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: creditcard_table has no <name> number (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: creditcard_table has no <name> order (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> aliases (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> aliasesNoop (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> creditCards (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> home (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> orders (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> orders2 (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> orders3 (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> spouse (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> work (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: info_table has no <name> city (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: info_table has no <name> spouse (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: info_table has no <name> state (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: info_table has no <name> street (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: info_table has no <name> zip (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: order_table has no <name> creditCard (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: order_table has no <name> customer (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: order_table has no <name> lineItemsList (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: order_table has no <name> lineItemsSet (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: phone_table has no <name> address (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: phone_table has no <name> number (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: product_table has no <name> shelfLifeInceptionDate nor inceptionDate (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: product_table has no <name> shelfLifeSoldDate nor soldDate (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
