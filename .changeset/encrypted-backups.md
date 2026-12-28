---
"@lambdaorm/ui": minor
---

Encrypted and signed backups: the check **Encrypt** when starting one, a padlock in the encrypted ones, their private key when restoring or resuming them, and what their signature says. **Destination…** chooses whether the backups of a source are encrypted. The compression can be chosen (none, gzip, zstd), and each backup says its compression, its encryption and the reference of the keys that open it. **Save to file** can leave the files of a query in a storage of the gateway. It needs the gateway 9.48.0.
