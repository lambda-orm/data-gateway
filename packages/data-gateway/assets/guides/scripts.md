# Scripts (3xpr), for an agent

A script is a small program in 3xpr (a JavaScript-like expression language) the gateway runs **in one transaction**:
committed when it ends, rolled back when anything fails. Run one with `orm_execute_script` (it needs the permission
`script` and `scripts.enabled`); save one in the workbench with `workbench_save` (`kind: query`, `mode: script`); give
one a name in a project with `project_element_save` (`type: script`, `signature`, `body`, `tests`). The full pages:
`lambdaorm://docs/usage/Script` and `lambdaorm://docs/usage/ScriptExamples`.

```js
orm.execute("Orders.insert()", { id: orderId, status: "new" });
for (l in lines) {
  orm.execute("OrderLines.insert()", { orderId: orderId, product: l.product, quantity: l.qty });
}
lines.sum(p => p.qty * p.price)
```

- `orm.execute(query, data?, options?)`: a λORM query (`lambdaorm://guide/expressions`); its result is a value of the
  script. `options.stage` runs it on another stage of the role, still in the same transaction. The view, the context and
  the limits are always those of who runs the script.
- The variables of `data` are variables of the script; it works on a copy of them.
- Statements end with `;`. `if`, `for (x in list)`, `while`, `switch`, `try/catch`, `throw`, `return`; list functions
  (`filter`, `map`, `sum`, `count`, `first`, …) and the functions of the query language.
- Its value is the one of its last statement, or of `return`.
- A statement sees what the previous ones wrote (before the commit).
- To try a script that writes without keeping its changes: `transaction_begin`, `orm_execute_script` with
  `transaction`, then `transaction_rollback`.
- A named script is blocked until its tests pass (`project_function_test`).
