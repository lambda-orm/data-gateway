# The vault of the labs

One HashiCorp Vault for every lab: a secret for each one (`secret/tpch`, `secret/rnacentral`…) with the variables of its gateway, and a token for each one
that only reads its own. What it has is on disk (a Docker volume) and stays when it stops. It is only for this machine: it has no TLS, and its key is
beside it.

```sh
./vault.py up           # starts and opens it; the first time, creates it. Also after restarting the machine
./vault.py load tpch    # loads ~/.config/data-gateway-lab/tpch.vault.yaml in secret/tpch
./vault.py status       # the names of the variables of each lab
./vault.py down         # stops it
```

- The variables are written in `~/.config/data-gateway-lab/<lab>.vault.yaml` (`NAME: value`), or in the page of the vault, http://127.0.0.1:18201.
- `load` also writes `<lab>.vault.env`, the only thing the gateway is given: where the vault is, and its token.
- `vault.keys.json`, in the same folder, opens the vault and has the token of the administrator. Without it what the vault has is lost: keep a copy.

A lab uses it with `gateway.yaml` over its compose, in a gateway that has the section `vault` ([SETTINGS.md](../../docs/SETTINGS.md#vault)):

```sh
LAB=tpch docker compose -f compose.yaml -f ../vault/gateway.yaml up -d
```

When its gateway is on the network of the host (`network_mode: host`: tpch, rnacentral), with `gateway-host.yaml`.
