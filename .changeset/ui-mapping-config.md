---
'@lambdaorm/ui': minor
---

`MappingView`: its tabs are List (its entities; first, it opens with it), Config, the mapping as the lambdaORM.yaml has it, in YAML, and Diagram
(props `admin` and `writable`). Edit on List or Diagram calls `onEdit` (its form); on Config it edits the YAML in place
and saves it with `patchSchema` (the element read as `expected`); its name can't change there.
