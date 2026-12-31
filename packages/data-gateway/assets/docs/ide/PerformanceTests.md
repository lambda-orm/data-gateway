# Performance tests

A performance test runs queries and scripts that already exist, many at once, and says how long they take, how many go
through per second and whether they keep the limits you set. Use it to know how much a schema holds before it goes to
production, or whether a change made it slower.

The **+** of the [bar](index.md#the-bar) → **New performance test**, or the **+** of a folder of the
[workbench](Projects.md), asks its name, its description and its folder.

## Its steps {#steps}

**Tree** and **Config** are the same test, as a form and as YAML: what changes in one changes in the other.

![The tree of a test](images/ide-performance-tree.png)

- **Call:** a query or a script of a [project](Application.md), or one saved in the workbench (`saved: Reports/Sales`), with its data. A
  list of data is taken in turn, one for each call.
- **Sleep:** `2s`, or a range (`100ms..500ms`).
- **Group:** other steps, one after another, all at once, or in turns (each turn, the next one). It has how many run **at once** (`10`, or
  a ramp: `1, 5, 10`), and how many **times** or for how long (**duration**).

Without a stage or a view, a test uses the ones by default. **Time a call may take** is of each call.

```yaml
limits: { p95: 200ms, errors: 1% }        # also p50, p99 and perSecond (the least)
steps:
- run: customersOf                        # a query or a script of a project, by its name
  data: { country: Germany }
  times: 20
  warmup: true                            # it runs, but it is not measured
- name: noon
  mode: cycle                             # or sequence (the default), parallel
  concurrency: [1, 5, 10]                 # a ramp, or a number
  duration: 4s                            # of each level; or times, shared by all
  steps:
  - run: customersOf
    data: [{ country: Germany }, { country: France }]   # taken in turn
  - mode: parallel
    steps:
    - run: catalog.cheaperThan
      data: { top: 20 }
    - run: customersOf
      data: { country: Spain }
```

![The YAML of a test](images/ide-performance-config.png)

What is wrong is said over the editor, with its step, and **Run** waits until it is right.

## Running it {#running}

**Run** starts it. One that writes, or may, asks first, with the names of what writes: nothing is undone at the end.

The **Diagram** shows it live: the steps that are running are green, with how many calls each one has (▶ 3), its p95 and its count.
Over it, the time it has been running, the calls, how many per second and the errors. **Stop** ends it, and what was measured
stays. At the end the diagram stays there, with **Passed** or **Failed**.

![A test, running](images/ide-performance-live.png)

A group with a ramp goes up level by level until one that doesn't keep the limits: *held 10 at once*.

## Results {#results}

Each run leaves its report: the limits, one by one, each step at each level (calls, errors, per second, mean, p50,
p95, p99) and how it went along the time. **Compare with** puts another run beside it, and says when the test wasn't the same.

![The results](images/ide-performance-results.png)

The tests and their last 50 reports are kept in the workbench of the schema, for everyone who uses it (gateway ≥ 9.41.0); before, in the browser.

## What it measures {#what-it-measures}

- The calls are made by the server of the IDE, with your session: the times are those from it to the `management` of the
  gateway, not from your browser. Run it near the gateway.
- The limits of the gateway count too: those of the [role](../data-gateway/Security.md#roles) and of the sessions.
- Scripts need `scripts.enabled` in the gateway.
- `DATA_GATEWAY_IDE_PERF_MAX_CONCURRENCY` (500) is the most calls at once that the server of the IDE makes; with `0`, it runs no test.
