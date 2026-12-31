# What the provider of JPA supports

Tests of our own, written from the specification of Jakarta Persistence: each feature with its cases, run on a real
gateway and PostgreSQL. Nothing here comes from the TCK (`../tck/README.md` says why its result is not published), and
this is not a certification.

```bash
npm run test:support                       # from packages/client-java: installs the provider, and runs 3.1 and 3.2
PROVIDER=0.5.0 jpa/support/support.sh 3.2  # a version already published
ONLY=jpql jpa/support/support.sh 3.2       # only the features whose id starts so
```

- **A case says what it expects**: `yes` (it works) or `no` (with a part of the error it gives). The run fails when it does
  something else, also when what didn't work works now: then change its `no` to `yes`.
- **The result** is `support-3.1.json` and `support-3.2.json`: commit them. A feature is `yes`, `partial` or `no` by its cases.
- **The schema** is generated from the annotations of `Model.java`; `support.sh` corrects what the generation doesn't write
  yet, and the feature `schema-generation` says what it is.
- **The page of the wiki**, in its four languages: `jpa/support/wiki.py <the wiki> --provider 0.5.0 --gateway 9.52.1`. Its texts are
  in `wiki-texts.json`; a new case without its translation is an error.
