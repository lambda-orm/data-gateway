# Third-party notices of this repository

The [license](LICENSE) of this repository does not apply to the material of others listed here, which stays under its own.

| What | Where |
| --- | --- |
| The image of the gateway: its crates, Oracle Instant Client, Debian | [`packages/data-gateway/THIRD_PARTY_NOTICES.md`](packages/data-gateway/THIRD_PARTY_NOTICES.md), [`THIRD_PARTY_LICENSES.txt`](packages/data-gateway/THIRD_PARTY_LICENSES.txt) |
| `@lambdaorm/ui` and the IDE: logos, icons | [`packages/ui/THIRD_PARTY_NOTICES.md`](packages/ui/THIRD_PARTY_NOTICES.md); their packages, in the `THIRD_PARTY_LICENSES.txt` of each build |
| `dgw`: its modules of Go | [`packages/cli/THIRD_PARTY_LICENSES.txt`](packages/cli/THIRD_PARTY_LICENSES.txt) |

The other clients have no code of others inside: they declare their dependencies, which each package manager installs with its license.

`scripts/licenses.py` writes the lists of the gateway and of `dgw`, and `scripts/licenses.py check` (in the CI) fails when they are out of date;
the builds of the UI and the IDE write theirs, and fail with a license that can't go in them.

## Not in what is published

- **TPC-H** (`lab/tpch`): the lab uses the schema and the data that the `tpch` extension of DuckDB generates. TPC and TPC-H are trademarks of the
  Transaction Processing Performance Council. The results are not audited TPC-H results nor comparable with them.
- **RNAcentral** (`lab/rnacentral`): the structure of the public database of [RNAcentral](https://rnacentral.org), whose data is under CC0 1.0. Not
  affiliated with it.
- **TCK of Jakarta Persistence** (`packages/client-java/jpa/tck`): not here; the script downloads it from the Eclipse Foundation, under the Eclipse
  Foundation TCK License 1.1. The providers of JPA make no claim of compatibility. Jakarta is a trademark of the Eclipse Foundation.
- **Contributor Covenant** 2.0 (`CODE_OF_CONDUCT.md`): CC BY 4.0.

## Northwind

The data of `packages/conformance/data.json` and `packages/data-gateway-node/config/northwind`, and the examples with it in the documentation, come
from the Northwind database of [Microsoft SQL Server Samples](https://github.com/microsoft/sql-server-samples), with its names and its format
changed.

```text
Microsoft SQL Server Sample Code

Copyright (c) Microsoft Corporation

All rights reserved.

MIT License.

Permission is hereby granted, free of charge, to any person obtaining a copy
 of this software and associated documentation files (the "Software"), to deal
 in the Software without restriction, including without limitation the rights
 to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 copies of the Software, and to permit persons to whom the Software is
 furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
 all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 THE SOFTWARE.
```
