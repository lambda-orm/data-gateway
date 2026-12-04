---
'@lambdaorm/ui': minor
---

λORM 7 (`@lambdaorm/base` 6): `parseSignature` reads `[namespace.]name(param:type, …):type` (`Signature.namespace`) and
`callNameOf(signature, name)` gives the name a query, a script or a function is called by. The tests of a function run
by that name (`functionTests`). A new kind of element, `script` (`AppElementKind`, `isTestedKind`): its form has its
signature and its body, and its tests with their `data`.

`AdminApiPort` has `renameProjectElement` and `removeProjectElement` (data-gateway ≥ 8.0): **Rename** and **Delete** in
the form of an element (`AppElementView`'s `onRenamed`, `onRemoved`). The body of a query, a script or a function fills
the height left in the window.
