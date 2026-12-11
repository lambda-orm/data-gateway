# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**358 of 2130 pass (16%)**; 1772 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 0 | 13 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 17 | 149 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 4 | 0 | 0 |
| `core.callback` | 0 | 66 | 0 |
| `core.criteriaapi` | 5 | 645 | 0 |
| `core.derivedid` | 0 | 12 | 0 |
| `core.entityManager` | 20 | 15 | 0 |
| `core.entityManager2` | 0 | 41 | 0 |
| `core.entityManagerFactory` | 0 | 10 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 71 | 85 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 16 | 1 | 0 |
| `core.inheritance` | 0 | 10 | 0 |
| `core.lock` | 2 | 16 | 0 |
| `core.metamodelapi` | 24 | 234 | 0 |
| `core.nestedembedding` | 1 | 2 | 0 |
| `core.override` | 0 | 26 | 0 |
| `core.persistenceUnitUtil` | 5 | 2 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 51 | 193 | 0 |
| `core.relationship` | 6 | 27 | 0 |
| `core.types` | 4 | 48 | 0 |
| `core.versioning` | 0 | 1 | 0 |
| `entitytest.persist` | 5 | 11 | 0 |
| `jpa22.generators` | 0 | 1 | 0 |
| `jpa22.query` | 0 | 2 | 0 |
| `jpa22.repeatable` | 0 | 13 | 0 |
| `jpa22.se` | 1 | 1 | 0 |
| `se.cache` | 3 | 8 | 0 |
| `se.descriptor` | 0 | 1 | 0 |
| `se.entityManager` | 32 | 69 | 0 |
| `se.entityManagerFactory` | 1 | 1 | 1 |
| `se.pluggability` | 15 | 0 | 0 |
| `se.resource_local` | 14 | 3 | 0 |
| `se.schemaGeneration` | 0 | 25 | 0 |

## The most frequent reasons of the failures

| Tests | Reason | One of them |
| ---: | --- | --- |
| 1379 | the classes are not associated (below) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 79 | Setup failed: | `ee.jakarta.tck.persistence.core.query.parameter.Client2#parameterNamedParameterTwiceTest` |
| 4 | persistBasicTest3 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest3` |
| 4 | the session is closed | `ee.jakarta.tck.persistence.se.entityManager.Client#queryMethodsAfterClose1Test` |
| 3 | persistBasicTest5 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest5` |
| 2 | persist1XMTest3 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest3` |
| 2 | persist1XMTest4 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest4` |
| 2 | persist1XMTest5 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest5` |
| 2 | persist1XMTest6 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest6` |
| 2 | persist1XMTest7IllegalStateException failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest7IllegalStateException` |
| 2 | the entity is new: there is nothing to read it from | `ee.jakarta.tck.persistence.core.override.callbacklistener.Client#postLoad` |
| 2 | annotationEntityTest1 failed | `ee.jakarta.tck.persistence.core.annotations.entity.Client#annotationEntityTest1` |
| 2 | Unexpected result count:N | `ee.jakarta.tck.persistence.jpa22.query.stream.Client#getResultStreamTest` |
| 2 | persistBasicTest4 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest4` |
| 2 | the commit failed, nothing was written: ERROR: duplicate key value violates unique constraint "aejb_1x1_bi_btob_pkey" SOURCE: default ENTITY: aejb_1x1_bi_btob QUERY: "INSERT INTO a | `ee.jakarta.tck.persistence.core.entitytest.remove.basic.Client#removeBasicTest2` |
| 2 | createStoredProcedureQueryStringTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringTest` |
| 2 | createStoredProcedureQueryStringClassArrayTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringClassArrayTest` |
| 2 | createStoredProcedureQueryStringStringArrayTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringStringArrayTest` |
| 2 | createNamedStoredProcedureQueryStringTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createNamedStoredProcedureQueryStringTest` |
| 2 | executeUpdateTransactionRequiredExceptionTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#executeUpdateTransactionRequiredExceptionTest` |
| 2 | setParameterIntDateTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#setParameterIntDateTemporalTypeTest` |
| 2 | setParameterIntObjectIllegalArgumentExceptionTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#setParameterIntObjectIllegalArgumentExceptionTest` |
| 2 | getSingleResultTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultTest` |
| 2 | findTest1 failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namednativequery.Client#findTest` |
| 2 | setParameterIntCalendarTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client2#setParameterIntCalendarTemporalTypeTest` |
| 2 | setParameterParameterCalendarTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client2#setParameterParameterCalendarTemporalTypeTest` |
| 2 | shortClassPropertyTest failed | `ee.jakarta.tck.persistence.core.annotations.version.Client3#longClassPropertyTest` |
| 2 | shortPropertyTest failed | `ee.jakarta.tck.persistence.core.annotations.version.Client3#longPropertyTest` |
| 2 | shortFieldTest failed | `ee.jakarta.tck.persistence.core.annotations.version.Client3#longFieldTest` |
| 2 | shortClassFieldTest failed | `ee.jakarta.tck.persistence.core.annotations.version.Client3#longClassFieldTest` |
| 1 | ! Jakarta Persistence Java N date and time types test setup failed | `ee.jakarta.tck.persistence.core.types.datetime.Client#dateTimeTest` |
| 1 | persist1XMTest2 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest2` |
| 1 | persist1XMTest10 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest10` |
| 1 | persist1XMTest11 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest11` |
| 1 | persist1XMTest12 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest12` |
| 1 | persist1XMTest13 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest13` |
| 1 | persist1XMTest15 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest15` |
| 1 | EM1XMTest failed | `ee.jakarta.tck.persistence.core.annotations.embeddable.Client#EM1XMTest` |
| 1 | Exception thrown while testing preAndPostRemovejava.Exception: Test failed while testing preremove and postremove methods | `ee.jakarta.tck.persistence.core.override.callbacklistener.Client#preAndPostRemove` |
| 1 | Exception thrown while testing preAndPostPersistjava.Exception: Test failed while testing prepersist and postpersist methods | `ee.jakarta.tck.persistence.core.override.callbacklistener.Client#preAndPostPersist` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
| 1073 | <class> is not an entity (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 894 | <class>: lastNameEmployees: @OneToMany needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 891 | <class>: department has no <name> lastNameEmployees | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: customer_table has no <name> spouse | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: firstName: a property <name> a field of its name (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: lastName: a property <name> a field of its name (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: maidenName: a property <name> a field of its name (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: order_table has no <name> creditCard | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: product_table has no <name> wareHouse (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: socialSecurityNumber: a property <name> a field of its name (…) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: the domain has no <name> HardwareProduct (…) is the name of the entity <name> λORM) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | <class>: the domain has no <name> SoftwareProduct (…) is the name of the entity <name> λORM) | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | Customer.aliases: @ManyToMany: several entities of links between customer_table and alias_table (…): @JoinTable(…) names one | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | Customer.aliasesNoop: @ManyToMany: several entities of links between customer_table and alias_table (…): @JoinTable(…) names one | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 803 | LineItem.product: <class> is not an entity <name> the persistence unit | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 145 | <class>: only basic fields in the values of an @ElementCollection | `ee.jakarta.tck.persistence.core.annotations.orderby.Client3#propertyElementCollectionBasicType` |
| 65 | <class>: the id is generated (…), but uni1xmperson.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.collectionattribute.Client#getCollectionType` |
| 65 | <class>: the id is generated (…), but uni1xmproject.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.collectionattribute.Client#getCollectionType` |
| 63 | <class>: mAddress: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: mAddress: the class of the values is not known (…) | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: mAddress_inherited: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: mAddress_inherited: the class of the values is not known (…) | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: which property <name> coltab_address is the value? [street, city, state, zip] (…)) | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 55 | <class>: entityName: a property <name> a field of its name (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 52 | <class>: the id is generated (…), but bidirmx1person.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.managedtype.Client#getSetStringClassIllegalArgumentExceptionTest` |
| 52 | <class>: the id is generated (…), but bidirmx1project.id is not autoIncrement in the domain | `ee.jakarta.tck.persistence.core.metamodelapi.managedtype.Client#getSetStringClassIllegalArgumentExceptionTest` |
| 51 | <class>: a relation <name> an embeddable is not supported | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: address.mZipcode: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: address.mZipcode: the class of the values is not known (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressCity nor city (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressState nor state (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressStreet nor street (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 42 | <class>: product_table has no <name> postLoadCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postLoadCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postPersistCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postPersistCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postRemoveCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postRemoveCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postUpdateCalled (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
| 42 | <class>: product_table has no <name> postUpdateCalls (…) | `ee.jakarta.tck.persistence.core.callback.inheritance.Client#prePersistTest2` |
