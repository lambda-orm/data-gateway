# Tests, versions and support {#support}

This page says what is tested in the Data Gateway, how its versions work, where to ask for help and what you keep if the
project stops. Read it before you put the gateway in production.

## What is tested {#tests}

- **The gateway**, on each change in its public repository: its own tests, one suite that runs the same cases with every
  client against the gateway, and the sign-in with an identity provider (Keycloak). The results are in
  [GitHub Actions](https://github.com/lambda-orm/data-gateway/actions).
- **The performance**, with the results that favour the gateway and those that don't:
  [Performance](../Performance.md#measurements).
- **What is missing** is written too: [Not available yet](Comparison.md#not-yet).

## Versions {#versions}

- Each version of the gateway is a tag of its Docker image. **Pin the tag in a deployment** (`latest` changes with each
  version).
- The [change log](CHANGELOG.md) says what each version brings, and marks as **Breaking** what asks you to change
  something. Read it before you upgrade, and try the new version outside production first.
- The fixes come in new versions, often several in a week: older versions don't receive them.

## Ask for help or report a problem {#issues}

Open an [issue](https://github.com/lambda-orm/data-gateway/issues) in the repository of the Data Gateway, for the
gateway, λORM, the IDE, `dgw` or a client. Look first whether there is one already. It helps to say:

- the version of the gateway, and of the client or the IDE;
- the database and its version;
- the query, the part of the schema it uses and the whole error, **without passwords, keys nor data of people**: the
  issues are public.

The Data Gateway is maintained by its author, with no guaranteed answer time.

## A security problem {#security}

**Don't open a public issue for a vulnerability**: it would tell everybody before there is a fix. Report it in private,
as the [security policy](https://github.com/lambda-orm/data-gateway/blob/main/SECURITY.md) of the repository says.

## If the project stops {#continuity}

- **Your data stays in your databases**, in your own tables: the gateway keeps no copy of it.
- **Your model is text**: the schema, the queries and the configuration are YAML files of yours.
- **What you have installed keeps working**: it needs no license key and no service of the author. Keep a copy of the
  image in your own registry.
- **The code is available**: the one of the gateway in its
  [repository](https://github.com/lambda-orm/data-gateway), and the one of λORM in its
  [crate](https://crates.io/crates/lambdaorm). You may change it and build your own version, within what its
  [license](../usage/License.md) allows.
