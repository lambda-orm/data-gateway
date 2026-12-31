# The labs of the IDE

Four labs that start together and are seen in one IDE, http://127.0.0.1:18398: [vault](vault/README.md), [tpch](tpch/DEPLOY.md),
[neondatabase](neondatabase/DEPLOY.md) and [northwind](northwind/README.md).

```sh
./lab.sh up                # starts all; what isn't built or created yet, it makes
./lab.sh down              # stops all; what they have stays
./lab.sh status
./lab.sh save --images     # a whole copy, in ~/lambdaorm-labs/<date>
./lab.sh restore <folder>  # puts it where there is none of this
```

After restarting the machine, `up`: it also opens the vault.

## What a copy has

The volumes (the databases, the vault, and the configuration and the schemas of each gateway, with what was made in the IDE) and
`~/.config/data-gateway-lab` (the keys of the vault, and its token for each gateway). With `--images`, also the images and the IDE already built, to start
without building nor downloading. The labs stop while the volumes are copied, and start again if any was running.

**It has credentials**: only its user reads it, and it never goes to a repository.

It doesn't have the connections of the IDE: they are in the browser.

## Where it can be deployed

| From | What it needs |
| --- | --- |
| This machine | this folder: `up` |
| Another one with Linux and Docker, with a copy | this repository, and the folder of `save --images`: `restore`, then `up`. The same architecture (amd64) |
| Another one, from nothing | this repository, Rust and Node: `up` builds the gateway and the IDE, creates northwind and downloads the data of neondatabase. The data of TPC-H and what goes in its vault are made as [tpch](tpch/DEPLOY.md) says |

`restore` doesn't replace anything: it ends if one of the volumes is already there. `LAB_PREFIX=try- LAB_VAULT_DIR=<folder>` puts the copy in other
volumes, to look at it next to the labs.
