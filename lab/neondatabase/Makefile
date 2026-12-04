# The neondatabase lab (README.md). In Docker (compose.yaml, F1) and in Kubernetes: Terraform creates the cluster and
# the secrets (terraform/envs/<target>), Ansible makes the Secrets and deploys with Helm Prometheus + Grafana and the
# lab (ansible/playbooks/site.yaml). TARGET=k3s (k3d on this machine) today; floci and azure come next.
SHELL := /bin/bash
TARGET ?= k3s
NS := neondatabase
TF := terraform -chdir=terraform/envs/$(TARGET)
ANSIBLE := ANSIBLE_CONFIG=ansible/ansible.cfg ansible-playbook -i ansible/inventories/$(TARGET)
KUBECONFIG_FILE := $(CURDIR)/.secrets/$(TARGET).kubeconfig
KUBECTL := kubectl --kubeconfig $(KUBECONFIG_FILE) -n $(NS)
COMPOSE := docker compose --env-file .secrets/local.env
PORT_FORWARD := 29291

.PHONY: local-up local-down local-logs local-test local-keys \
	tools infra deploy deploy-lab seed status test keys urls k9s destroy

# ---------------------------------------------------------------------------------------------------- Docker (F1)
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

# the keys, to paste in the IDE (http://127.0.0.1:18080, connection data-gateway:9292)
local-keys: .secrets/local.env
	@grep _KEY .secrets/local.env

# ------------------------------------------------------------------------------------------------------ Kubernetes
# the collections of Ansible (once)
tools:
	ansible-galaxy collection install -r ansible/requirements.yaml

# the infrastructure and the secrets of the target
infra:
	$(TF) init -input=false -upgrade=false
	$(TF) apply -input=false -auto-approve

# the Secrets, Prometheus + Grafana, and the lab
deploy:
	$(ANSIBLE) ansible/playbooks/site.yaml

# only the lab (after a change of a chart, of the configuration or of the schema)
deploy-lab:
	$(ANSIBLE) ansible/playbooks/deploy.yaml

# the load of employees again (it does nothing if already there): the release postgres again runs its Job
seed:
	helm --kubeconfig $(KUBECONFIG_FILE) -n $(NS) upgrade postgres helm/postgres --reuse-values --wait --timeout 15m

status:
	@helm --kubeconfig $(KUBECONFIG_FILE) list -A
	@$(KUBECTL) get pods,svc,ingress
	@$(KUBECTL) top pods 2>/dev/null || true

# the smoke test, through a port-forward of the REST API
test:
	@$(KUBECTL) port-forward svc/data-gateway $(PORT_FORWARD):9291 >/dev/null & pf=$$!; \
	  trap "kill $$pf" EXIT; sleep 2; \
	  LAB_ADMIN_KEY=$$($(TF) output -raw admin_key) LAB_READER_KEY=$$($(TF) output -raw reader_key) \
	  node scripts/smoke.mjs http://127.0.0.1:$(PORT_FORWARD)

# the URLs and the credentials of the target (they are secrets: on this terminal only)
urls:
	@base=$$($(TF) output -raw ingress_base_url); \
	  printf 'IDE      %s  (connection: data-gateway:9292, header X-Api-Key)\n' "$$(printf "$$base" ide)"; \
	  printf 'REST API %s/employees/execute\n' "$$(printf "$$base" api)"; \
	  printf 'Grafana  %s  (admin)\n' "$$(printf "$$base" grafana)"; \
	  printf 'kubectl / k9s: KUBECONFIG=%s\n' "$(KUBECONFIG_FILE)"

keys:
	@echo "admin key:        $$($(TF) output -raw admin_key)"
	@echo "reader key:       $$($(TF) output -raw reader_key)"
	@echo "grafana password: $$($(TF) output -raw grafana_password)"

k9s:
	KUBECONFIG=$(KUBECONFIG_FILE) k9s -n $(NS)

# everything of the target: the cluster (and in floci and azure, every resource of Terraform)
destroy:
	$(TF) destroy -input=false -auto-approve
