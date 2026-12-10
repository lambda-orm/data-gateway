---
"@lambdaorm/data-gateway-client-node": minor
---
The administration of a gateway (its management port), the same API as the package admin of the Go client: `createAdmin(url)`,
its sessions (`login` with `basic`, `apiKey` or `bearer`, `logout`, `current`, `sessions`, `revoke`, `me`), the workspaces
and their lambdaORM.yaml (`workspaces`, `createWorkspace`, `readSchema`, `writeSchema`, `patchSchema`, `references`,
`variables`…), the commands of λORM on a stage as jobs (`preview`, `run`, `jobs`, `waitJob`, and `command`: a command from
its preview to its result), `build` and `structure`. `GatewayError.details`; a 412 is `conflict`, a 428 `invalid`.
