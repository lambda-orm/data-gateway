# Views and roles {#views-and-roles}

Not everyone should see the same data. A seller needs the customers of their country, an AI agent needs to know who a
customer is but not their tax number, and a report only needs totals. In the Data Gateway this is defined with **views**
and **roles**: once, in one place, and it holds for whoever asks and from wherever they ask.

- **The view says what exists**: which entities and properties, and which ones are masked.
- **The role says what can be done with it**: what is read, what is written and in which rows.
- **The context says who is asking**: their country, their company. The roles use it to choose the rows.

![The domain is narrowed by the view, then by the role, and the context says whose rows they are](images/views-roles-layers.svg)

Each step can only take away. A role never gives something its view doesn't have.

## An example {#example}

A shop has three entities: `Customers`, `Orders` and `Salaries`. Three users need its data:

- **Ana**, a seller of Argentina: works with the customers and the orders of her country.
- **support-bot**, an AI agent: answers questions about any customer, without seeing their personal data.
- **monthly-report**, a service: adds up the sales, and doesn't need to know who bought.

![What each of the three users reaches of Customers, Orders and Salaries](images/views-roles-callers.svg)

Nobody reaches `Salaries`: no view lists it, so for the three of them **it doesn't exist**.

## What happens to the data {#data}

Ana and the agent read the same table, and each one receives something else:

![The same table of customers: the agent receives the email masked and no taxId; Ana receives only the rows of her country](images/views-roles-table.svg)

The data in the database don't change, and there are no copies to maintain.

## How it is written {#yaml}

The views and their roles are in the schema:

```yaml
# lambdaORM.yaml
infrastructure:
  views:
    - name: sales
      entities:                                      # what exists in this view: no Salaries
        - { name: Customers }
        - { name: Orders }
      roles:
        - name: seller
          entities:                                  # what this role can do, and in which rows
            - { name: Customers, readExp: 'country == context.country' }
            - { name: Orders, write: true, readExp: 'country == context.country' }

    - name: support
      pii: mask                                      # masks what the domain marks with pii
      entities:
        - name: Customers
          properties:
            - { name: "*" }
            - { name: taxId, exclude: true }         # it doesn’t exist in this view
        - { name: Orders }
      roles:
        - name: agent
          entities:
            - { name: "*", read: true }              # it only reads

    - name: reports
      entities:
        - name: Orders
          properties:                                # only these: not who bought
            - { name: id, exclude: true }            # a key is seen unless it is excluded
            - { name: country }
            - { name: total }
            - { name: status }
      roles:
        - name: reader
          entities:
            - { name: Orders, read: true }
```

`pii: mask` masks the properties the domain marks as personal data. **What isn't marked isn't masked**:

```yaml
domain:
  entities:
    - name: Customers
      properties:
        - { name: email, pii: email }                # it is personal data
        - { name: phone, pii: phone }
```

And the gateway says which role each user has:

```yaml
# data-gateway.config.yaml
authorization:
  users:
    ana:
      roles: [ shop.sales.seller ]                   # schema.view.role
      context: { country: AR }                       # the country of her rows
      keys: [ { name: ana, value: $ANA_KEY } ]
    support-bot:
      roles: [ shop.support.agent ]
      keys: [ { name: bot, value: $SUPPORT_BOT_KEY } ]
    monthly-report:
      roles: [ shop.reports.reader ]
      keys: [ { name: report, value: $REPORT_KEY } ]
```

## What each one receives {#answers}

The three send **the same query**, each with their key:

```typescript
Customers.map(p => [p.name, p.email])
```

**Ana** receives two customers, those of Argentina:

```json
[
  { "name": "Elena Paz",  "email": "elena.paz@mail.com" },
  { "name": "Bruno Sosa", "email": "bruno@mail.com" }
]
```

**support-bot** receives the three, with the email masked:

```json
[
  { "name": "Elena Paz",  "email": "e********@mail.com" },
  { "name": "Bruno Sosa", "email": "b****@mail.com" },
  { "name": "Carla Lima", "email": "c****@mail.com" }
]
```

**monthly-report** receives an error, because in its view there are no customers:

```text
ViewError: the entity Customers is not in the view reports.reader
```

## Why it can't be skipped {#why-it-holds}

The limits aren't checked at the end, over the answer. They are part of the query the database receives:

![Ana's key gives her user, her role and her country, and the query of the database already carries the filter of her role](images/views-roles-request.svg)

These are attempts to go further, with the answer of the gateway:

| Attempt | Answer |
| --- | --- |
| The agent asks for `taxId` | An error: for it, that property doesn't exist |
| Anyone asks for `Salaries` | `ViewError`: the entity is not in the view |
| The agent writes an order | `ForbiddenError`: it doesn't have the `write` permission |
| Ana changes, or creates, an order of Brazil | `AuthorizationError`: that row is out of her role |
| Ana sends another country in the context of her query | It is ignored: the context is the one of her user |
| The agent asks for the view `default.owner` | It doesn't get it: it still sees its own view |
| The agent looks for a customer by their real email | Nothing: it can only filter by what it sees, the masked email |

It is the same over REST, WebSocket and MCP.

## In the view or in the role? {#view-or-role}

Both can take away entities and properties, filter rows and mask. A simple rule:

| If the limit… | Put it in | Example |
| --- | --- | --- |
| holds for everyone who uses the view | the **view** | nobody in support sees `taxId` |
| changes from one to another | a **role** | the agent only reads; a supervisor also writes |
| depends on who is asking | a **role**, with the context | each seller, the rows of their country |

If two groups see different things, make two views. If they see the same and can do different things, make one view with two
roles.

## For an AI agent {#ai-agents}

Everything an agent reads also goes to the provider of its model. Before giving it a key:

1. **Make a view for it**, with only the entities and properties of its task.
2. **Take out the personal and sensitive data it doesn't need** (`exclude: true`).
3. **Mask what it only needs to recognise**: mark it with `pii` in the domain, and write `pii: mask` in the view.
4. **Give it a role that only reads**, unless its task is to write.
5. **Try it with its key**: ask for something it must not see, and check that it can't.

!!! warning "Three things that are easy to miss"
    - **The role `default.owner` has no limits**: it reads and writes the whole domain. It isn't for an agent.
    - **Free text isn't masked by itself**: a note or a comment can contain names and phone numbers. If the agent doesn't
      need it, take it out.
    - **A key is seen even if you don't list it, and `pii` doesn't mask it.** If it is personal data, such as an identity
      number, exclude it by its name (`exclude: true`), and also the keys that point to it (`customerId`). λORM still
      uses them inside to bring the relations, but doesn't return them. From the gateway 9.50.0.

## To go on {#more}

- [Views](../schema/Views.md) and [Roles](../schema/Roles.md): all their options.
- [Context and row filters](../schema/Context.md): who gives the context and where it is used.
- [Roles and users of the agents](../ai/Roles.md): the ones the gateway already brings.
- [Security with AI](../ai/Security.md): what goes to the model, and instructions hidden in the data.
- [Administration](../ide/Administration.md#views-and-roles): how to edit them in the IDE, without writing YAML.
