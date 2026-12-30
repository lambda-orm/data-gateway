# Third-party notices of the image flaviorita/data-gateway

The gateway is under the [Elastic License 2.0](https://github.com/lambda-orm/data-gateway/blob/main/LICENSE). What is listed here is not: the
Elastic License 2.0 does not apply to it nor restricts what its own licenses allow. In the image, these files are in `/licenses`.

## In the binary

The crates, with their licenses: `THIRD_PARTY_LICENSES.txt`. It has the notices of `lambdaorm-schemas` too: the origin of the logos of the known
products, which are trademarks of their owners and only identify each one.

## Oracle Instant Client

`/opt/oracle/instantclient_19_18` is the Basic package of Oracle Instant Client 19.18 for Linux x86-64, as Oracle distributes it, without changes.
Copyright (c) Oracle and/or its affiliates. It is not open source: it is redistributed under the **Oracle Free Use Terms and Conditions**, whose
text is `BASIC_LICENSE` in that folder. Who redistributes this image has to keep that file, not change nor reverse engineer those programs, not
charge for them, and comply with the export laws that apply. Oracle is a trademark of Oracle and/or its affiliates, which does not endorse this
image. Only the sources of Oracle use it.

## Debian

The base is Debian 12 (`debian:bookworm-slim`), with `git` (GPL-2.0), `libaio1` (LGPL-2.1-or-later), `ca-certificates` and what they need, as Debian
distributes them, without changes; the gateway runs `git` as another program and is not linked with it. The license of each package is in
`/usr/share/doc/<package>/copyright` and the texts in `/usr/share/common-licenses`; its source, by its version (`dpkg -l`), in
<https://snapshot.debian.org> and <https://sources.debian.org>.
