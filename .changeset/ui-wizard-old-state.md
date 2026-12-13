---
"@lambdaorm/ui": patch
---

A wizard tab restored from a session of the IDE before (one filter and one order, of the root) failed with "Cannot
read properties of undefined": the wizard reads its state through `wizardOf` now, as the queries do.
