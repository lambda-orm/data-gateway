# Dashboards

The connections of the IDE seen as a whole: what each gateway serves, where its data comes from and who may do what. The
**Dashboards** button of the [bar](index.md#the-bar), next to the **+**, has the ones there are; each one opens in a tab.

They only read, with the credential of each connection: what it can't see is not in the diagram, or the panel says
which permission is missing.

## Overview {#overview}

A diagram in four columns: the **connections**, the **schemas** of each one, their **stages** and the **sources** of each
stage. A green dot says that it is connected, or that the schema is ready.

![The overview](images/ide-dashboard-overview.png)

A click on a box highlights its path and opens its summary in a panel on the right, whose links open each thing in its
own tab:

| Box | Its summary |
| --- | --- |
| a connection | its address, the version of the gateway and how long it has been running, the user and its roles, where its configuration is and its interfaces |
| a schema | its state, since when, its restarts, its entities, the view and the role you work with, its stages and its sources |
| a stage | the order of its sources: for each entity, the first one whose condition is true; and the entities without a source |
| a source | its engine, what it can do (transactions, locks, joins, sequences) and the stages where it is |

**Connection to the database: Check** asks the gateway whether the database answers, and in how many ms.

## Roles {#roles}

The **connections**, their **schemas**, the **views** of each one and the **roles** of each view, with the users that
have it.

![The roles](images/ide-dashboard-roles.png)

A role says in its panel:

- **What it can do:** the entities it reads and writes, with the rows and the properties it is limited to, what it takes
  from the role it extends, and what it uses from the context of the user.
- **In the gateway:** its permissions there (`script`, `stage.import`…), as in [Roles](Connections.md#roles).
- **Users:** the ones that have it. Seeing them needs `roles`.

A view says what it leaves out and which personal data it masks. **No user has it** marks a role that nobody uses, and
**Without a view**, one the gateway has for a schema whose view or role isn't there: it can't be used until it is added. What each role
does is read from the schema: without `config.read` only the names are seen.

See [views and roles](../schema/Views.md) and the [security of the gateway](../data-gateway/Security.md#roles).

## Moving around {#moving-around}

The buttons of the bar zoom in and out, fit the diagram to the window, show its map and read it again. The search box finds
a box by its name. **Export** saves the diagram as an image. The panel is made wider by its left border.
