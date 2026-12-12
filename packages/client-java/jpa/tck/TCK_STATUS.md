# The TCK of Jakarta Persistence 3.2 on the provider 0.1.0

The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by
`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.

**1222 of 2130 pass (57%)**; 908 fail, 1 skipped, 3 excluded.

| Area | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `core.EntityGraph` | 10 | 3 | 0 |
| `core.StoredProcedureQuery` | 0 | 40 | 0 |
| `core.annotations` | 60 | 106 | 0 |
| `core.basic` | 2 | 0 | 0 |
| `core.cache` | 4 | 0 | 0 |
| `core.callback` | 28 | 38 | 0 |
| `core.criteriaapi` | 491 | 159 | 0 |
| `core.derivedid` | 0 | 12 | 0 |
| `core.entityManager` | 20 | 15 | 0 |
| `core.entityManager2` | 35 | 6 | 0 |
| `core.entityManagerFactory` | 7 | 3 | 0 |
| `core.entityManagerFactoryCloseExceptions` | 0 | 1 | 0 |
| `core.entityTransaction` | 5 | 0 | 0 |
| `core.entitytest` | 127 | 29 | 0 |
| `core.enums` | 53 | 0 | 0 |
| `core.exceptions` | 16 | 1 | 0 |
| `core.inheritance` | 2 | 8 | 0 |
| `core.lock` | 11 | 7 | 0 |
| `core.metamodelapi` | 47 | 211 | 0 |
| `core.nestedembedding` | 3 | 0 | 0 |
| `core.override` | 2 | 24 | 0 |
| `core.persistenceUnitUtil` | 6 | 1 | 0 |
| `core.persistenceUtil` | 1 | 0 | 0 |
| `core.query` | 119 | 125 | 0 |
| `core.relationship` | 16 | 17 | 0 |
| `core.types` | 11 | 41 | 0 |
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
| 314 | the classes are not associated (below) | `ee.jakarta.tck.persistence.core.annotations.mapkeycolumn.Client#mapKeyColumnUpdatableFalseTest` |
| 22 | No Persistence provider to generate schema named JPATCK | `ee.jakarta.tck.persistence.se.schemaGeneration.annotations.index.Client#indexTest` |
| 11 | IllegalArgumentException: Product is not an entity of the persistence unit | `ee.jakarta.tck.persistence.core.callback.xml.Client#preRemoveCascadeTest` |
| 9 | the transaction was marked for rollback | `ee.jakarta.tck.persistence.jpa22.repeatable.namedstoredprocedurequery.Client#createStoredProcedureQueryStringTest` |
| 8 | EXTRACT is not there yet | `ee.jakarta.tck.persistence.core.criteriaapi.CriteriaBuilder.Client9#testExtractMonthFromDate` |
| 6 | Setup failed: | `ee.jakarta.tck.persistence.se.cache.xml.all.Client#containsTest` |
| 5 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC]  , actual: [ListenerC, ListenerB] | `ee.jakarta.tck.persistence.core.callback.listeneroverride.Client#prePersistMultiCascadeTest` |
| 5 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC]  , actual: [ListenerB, ListenerC] | `ee.jakarta.tck.persistence.core.callback.listener.Client#prePersistMultiCascadeTest` |
| 4 | the named queries: | `ee.jakarta.tck.persistence.core.override.entity.Client#testNoEntityAnnotation` |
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
| 3 | test_leftouterjoin_MxM failed | `ee.jakarta.tck.persistence.core.criteriaapi.metamodelquery.Client3#test_leftouterjoin_MxM` |
| 3 | getSingleResultTest failed | `ee.jakarta.tck.persistence.core.StoredProcedureQuery.Client1#getSingleResultTest` |
| 3 | joinMapStringJoinTypeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringJoinTypeTest` |
| 3 | joinMapAttributeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapAttributeTest` |
| 3 | joinMapStringTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapStringTest` |
| 3 | joinMapAttributeJoinTypeTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Root.Client4#joinMapAttributeJoinTypeTest` |
| 3 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC, Product]  , actual: [] | `ee.jakarta.tck.persistence.core.callback.methodoverride.Client#preRemoveMultiTest` |
| 3 | queryTest38 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest38` |
| 3 | queryTest43 failed | `ee.jakarta.tck.persistence.core.criteriaapi.strquery.Client4#queryTest43` |
| 3 | queryTest52 failed | `ee.jakarta.tck.persistence.core.query.language.Client3#queryTest52` |
| 3 | joinMapIllegalArgumentExceptionTest failed | `ee.jakarta.tck.persistence.core.criteriaapi.Join.Client1#joinMapIllegalArgumentExceptionTest` |
| 3 | RuntimeException: Expecting result list: [ListenerA, ListenerB, ListenerC, Product]  , actual: [Product] | `ee.jakarta.tck.persistence.core.callback.method.Client#preRemoveMultiTest` |
| 2 | test_subquery_exists_01 failed | `ee.jakarta.tck.persistence.core.query.language.Client1#test_subquery_exists_01` |

## What blocks the association of the classes

A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can
have several):

| Tests | Problem | One of them |
| ---: | --- | --- |
| 137 | <class>: coltab_address has no <name> zipcodePlusFour nor plusFour (…) | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: mAddress: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: mAddress_inherited: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 63 | <class>: which property <name> coltab_address is the value? [street, city, state, zip] (…)) | `ee.jakarta.tck.persistence.core.metamodelapi.identifiabletype.Client#getDeclaredMapString` |
| 51 | <class>: a relation <name> an embeddable is not supported | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: address.mZipcode: @ElementCollection needs a List, a Set or a Collection | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressCity nor city (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressState nor state (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 51 | <class>: coltab has no <name> addressStreet nor street (…) | `ee.jakarta.tck.persistence.core.metamodelapi.embeddabletype.Client#getDeclaredMapString` |
| 35 | <class>: @ElementCollection is a list relation <name> cust_table to the entity <name> its values | `ee.jakarta.tck.persistence.core.annotations.orderby.Client3#propertyElementCollectionBasicType` |
| 26 | <class>: employee has no <name> firstName (…) | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 26 | <class>: employee has no <name> lastName (…) | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 23 | <class>: employee has no <name> version (…) | `ee.jakarta.tck.persistence.core.metamodelapi.mappedsuperclasstype.Client#getIdClassAttributes` |
| 16 | <class>: employee has no <name> hireDate (…) | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 13 | <class>: lastNameEmployees: a Map by a column of keys of its own (…) is not supported: @MapKey (…) | `ee.jakarta.tck.persistence.core.annotations.mapkeycolumn.Client#mapKeyColumnUpdatableFalseTest` |
| 13 | <class> has no @Id | `ee.jakarta.tck.persistence.core.derivedid.ex4a.Client#DIDTest` |
| 10 | <class>: department has no <name> lastNameEmployees | `ee.jakarta.tck.persistence.core.annotations.mapkeycolumn.Client#mapKeyColumnUpdatableFalseTest` |
| 9 | <class>: person has no <name> annualReviews | `ee.jakarta.tck.persistence.core.relationship.annotations.Client#annotationMappingPersistTest1` |
| 8 | <class>: @OrderBy(…): no <name> zipcode.zip | `ee.jakarta.tck.persistence.core.annotations.orderby.Client3#propertyElementCollectionBasicType` |
| 6 | <class>: parttimeemployee has no <name> firstName (…) | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 6 | <class>: parttimeemployee has no <name> hireDate (…) | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 6 | <class>: parttimeemployee has no <name> lastName (…) | `ee.jakarta.tck.persistence.jpa22.repeatable.attroverride.Client#test1` |
| 6 | <class>: @ElementCollection is a list relation <name> a_basic to the entity <name> its values | `ee.jakarta.tck.persistence.core.annotations.temporal.Client#basicFieldTest` |
| 5 | <class>: course_2 has no <name> students (…) | `ee.jakarta.tck.persistence.core.override.manytomany.Client#testNoManyToManyAnnotation` |
| 5 | <class>: student_2 has no <name> courses (…) | `ee.jakarta.tck.persistence.core.override.manytomany.Client#testNoManyToManyAnnotation` |
| 4 | <class>: emp: @MapsId is not supported yet: map the key of the relation <name> a field | `ee.jakarta.tck.persistence.core.annotations.mapsid.Client#persistMX1Test1` |
| 4 | <class>: cubicle has no <name> equipment | `ee.jakarta.tck.persistence.core.override.joincolumn.Client#testOverrideJoinColumns` |
| 4 | <class>: customer1 has no <name> orders | `ee.jakarta.tck.persistence.core.override.joincolumn.Client#testOverrideJoinColumns` |
| 4 | <class>: hardware has no <name> cubicle | `ee.jakarta.tck.persistence.core.override.joincolumn.Client#testOverrideJoinColumns` |
| 4 | <class>: theatrecompany1 has no <name> locations (…) | `ee.jakarta.tck.persistence.core.override.joincolumn.Client#testOverrideJoinColumns` |
| 4 | <class>: theatrelocation1 has no <name> company (…) | `ee.jakarta.tck.persistence.core.override.joincolumn.Client#testOverrideJoinColumns` |
| 4 | <class>: department_2 has no <name> employees (…) | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | <class>: employee_2 has no <name> department (…) | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | <class>: store has no <name> customers (…) | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | Consumer.orders: @ManyToMany(…): RetailOrder has no @ManyToMany customers of Consumer that owns the link (…) | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | Customers.store: <class> is not an entity <name> the persistence unit | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | TheatreCompany.locations: @ManyToMany: the domain has no <name> of links between theatrecompany and theatrelocation | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | TheatreLocation.companies: @ManyToMany: the domain has no <name> of links between theatrelocation and theatrecompany | `ee.jakarta.tck.persistence.core.override.mapkey.Client#testOverrideMapKey` |
| 4 | <class>: complaint has no <name> applicant (…) | `ee.jakarta.tck.persistence.core.override.embeddable.Client#testMetadataCompleteness` |
| 3 | <class>: @OrderColumn of a @ManyToMany is not supported (…) | `ee.jakarta.tck.persistence.core.annotations.ordercolumn.Client1#orderColumn` |
