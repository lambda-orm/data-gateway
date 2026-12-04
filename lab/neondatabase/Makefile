# The neondatabase lab (README.md). F1: the lab in Docker (compose.yaml); the targets of Kubernetes come in F3–F5.
SHELL := /bin/bash
COMPOSE := docker compose --env-file .secrets/local.env

.PHONY: local-up local-down local-logs local-test local-keys

# the password of Postgres and the API keys of the lab in Docker: generated once, in .secrets/ (not in git)
.secrets/local.env:
	@mkdir -p .secrets && chmod 700 .secrets
	@umask 077 && { \
	  echo "POSTGRES_PASSWORD=$$(openssl rand -hex 16)"; \
	  echo "LAB_ADMIN_KEY=$$(openssl rand -hex 24)"; \
	  echo "LAB_READER_KEY=$$(openssl rand -hex 24)"; \
	} > $@
	@echo "generated $@"

local-up: .secrets/local.env
	$(COMPOSE) up -d

local-down:
	$(COMPOSE) down -v

local-logs:
	$(COMPOSE) logs -f

local-test: .secrets/local.env
	set -a && . .secrets/local.env && set +a && node scripts/smoke.mjs http://127.0.0.1:19291

# the keys, to paste in the IDE (http://127.0.0.1:18080, connection http://data-gateway:9292)
local-keys: .secrets/local.env
	@grep _KEY .secrets/local.env
