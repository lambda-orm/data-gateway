---
"@lambdaorm/ui": minor
---

The connection of a source like DBeaver's (`ConnectionEditor`, in the form of a source of `SchemaForms`): a form by
dialect (host, port with the default of the dialect, database, user, password and the options each adapter of λORM
reads; the url of MongoDB built; the file of SQLite; the url, proto and service of Http and Grpc), a variable of the
`.env` (`${NAME}`, its value set from a form of its own) or its JSON as it is, with what the form doesn't know kept in
extra. A password written in the form is noticed, and the connection kept in a variable of the `.env` with one click.
**Test** asks the gateway to open it: the source as the schema serves it (`checkSources`) or the connection being
edited (`testConnection`, data-gateway ≥ 9.7), with its time or why it failed.
