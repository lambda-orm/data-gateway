# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**426 of 2130 pass (20%)**; 1704 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 0 | 13 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 21 | 145 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 4 | 0 | 0 |
| `core.callback` | 0 | 66 | 0 |
| `core.criteriaapi` | 44 | 606 | 0 |
| `core.derivedid` | 0 | 12 | 0 |
| `core.entityManager` | 20 | 15 | 0 |
| `core.entityManager2` | 0 | 41 | 0 |
| `core.entityManagerFactory` | 7 | 3 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 76 | 80 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 15 | 2 | 0 |
| `core.inheritance` | 0 | 10 | 0 |
| `core.lock` | 3 | 15 | 0 |
| `core.metamodelapi` | 29 | 229 | 0 |
| `core.nestedembedding` | 1 | 2 | 0 |
| `core.override` | 0 | 26 | 0 |
| `core.persistenceUnitUtil` | 5 | 2 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 51 | 193 | 0 |
| `core.relationship` | 7 | 26 | 0 |
| `core.types` | 7 | 45 | 0 |
| `core.versioning` | 0 | 1 | 0 |
| `entitytest.persist` | 5 | 11 | 0 |
| `jpa22.generators` | 0 | 1 | 0 |
| `jpa22.query` | 0 | 2 | 0 |
| `jpa22.repeatable` | 1 | 12 | 0 |
| `jpa22.se` | 1 | 1 | 0 |
| `se.cache` | 5 | 6 | 0 |
| `se.descriptor` | 0 | 1 | 0 |
| `se.entityManager` | 32 | 69 | 0 |
| `se.entityManagerFactory` | 2 | 0 | 1 |
| `se.pluggability` | 15 | 0 | 0 |
| `se.resource_local` | 14 | 3 | 0 |
| `se.schemaGeneration` | 0 | 25 | 0 |

## The most frequent reasons of the failures

| Tests | Reason | One of them |
| ---: | --- | --- |
| 468 | setupCustomerData failed: | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client6#queryTest55` |
| 463 | the classes are not associated (below) | `ee.jakarta.tck.persistence.core.annotations.mapkeycolumn.Client#mapKeyColumnUpdatableFalseTest` |
| 101 | setupProductData failed: | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client5#subqueryFromEntityTypeTest` |
| 90 | setupAliasData failed: | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#likeExpExpCharTest` |
| 78 | Setup failed: | `ee.jakarta.tck.persistence.core.query.parameter.Client2#parameterCaseTest` |
| 44 | setupCustAliasProductData failed: | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client7#tupleGetTupleElementIllegalArgumentExceptionTest` |
| 28 | setupCriteriaEntityData failed: | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client9#testReplaceExprStr` |
| 16 | setupDepartmentEmployeeData failed: | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringJoinTypeTest` |
| 4 | persistBasicTest3 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest3` |
| 4 | the session is closed | `ee.jakarta.tck.persistence.se.entityManager.Client#queryMethodsAfterClose1Test` |
| 3 | persistBasicTest5 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest5` |
| 3 | executeUpdateTransactionRequiredExceptionTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#executeUpdateTransactionRequiredExceptionTest` |
| 3 | getSingleResultTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultTest` |
| 3 | joinMapIllegalArgumentExceptionTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Join.Client1#joinMapIllegalArgumentExceptionTest` |
| 2 | persist1XMTest3 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest3` |
| 2 | persist1XMTest4 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest4` |
| 2 | persist1XMTest5 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest5` |
| 2 | persist1XMTest6 failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest6` |
| 2 | persist1XMTest7IllegalStateException failed | `ee.jakarta.tck.persistence.entitytest.persist.oneXmanyFetchEager.Client#persist1XMTest7IllegalStateException` |
| 2 | the entity is new: there is nothing to read it from | `ee.jakarta.tck.persistence.core.override.callbacklistener.Client#postLoad` |
| 2 | annotationEntityTest1 failed | `ee.jakarta.tck.persistence.core.annotations.entity.Client#annotationEntityTest1` |
| 2 | Unexpected result count:N | `ee.jakarta.tck.persistence.jpa22.query.stream.Client#getResultStreamTest` |
| 2 | persistBasicTest4 failed | `ee.jakarta.tck.persistence.core.entitytest.biginteger.Client#persistBasicTest4` |
| 2 | DoubleOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#DoubleOperandResultTypeTests` |
| 2 | FloatOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#FloatOperandResultTypeTests` |
| 2 | LongOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#LongOperandResultTypeTests` |
| 2 | BigIntegerOperandResultTypeTests failed | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaQuery.Client5#BigIntegerOperandResultTypeTests` |
| 2 | the commit failed, nothing was written: ERROR: duplicate key value violates unique constraint "aejb_1x1_bi_btob_pkey" SOURCE: default ENTITY: aejb_1x1_bi_btob QUERY: "INSERT INTO a | `ee.jakarta.tck.persistence.core.entitytest.remove.basic.Client#removeBasicTest2` |
| 2 | transientTest failed | `ee.jakarta.tck.persistence.core.annotations.access.field.Client3#transientTest` |
| 2 | createStoredProcedureQueryStringTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringTest` |
| 2 | createStoredProcedureQueryStringClassArrayTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringClassArrayTest` |
| 2 | createStoredProcedureQueryStringStringArrayTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringStringArrayTest` |
| 2 | createNamedStoredProcedureQueryStringTest failed | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createNamedStoredProcedureQueryStringTest` |
| 2 | setParameterIntDateTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#setParameterIntDateTemporalTypeTest` |
| 2 | setParameterIntObjectIllegalArgumentExceptionTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#setParameterIntObjectIllegalArgumentExceptionTest` |
| 2 | getSingleResultNonUniqueResultExceptionTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultNonUniqueResultExceptionTest` |
| 2 | setParameterParameterDateTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#setParameterParameterDateTemporalTypeTest` |
| 2 | setParameterIntCalendarTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client2#setParameterIntCalendarTemporalTypeTest` |
| 2 | setParameterParameterCalendarTemporalTypeTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client2#setParameterParameterCalendarTemporalTypeTest` |
| 2 | test1 failed | `ee.jakarta.tck.persistence.core.inheritance.mappedsc.descriptors.Client#test1` |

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
