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
COMPOSE := docker compose
# the credentials of the lab: fixed and public (DEPLOY.md, terraform/modules/lab-secrets)
LAB_KEYS := LAB_ADMIN_KEY=neon-lab-admin-key LAB_READER_KEY=neon-lab-reader-key
PORT_FORWARD := 29291
# the ports of compose.yaml on 127.0.0.1: make local-up LAB_WS_PORT=… when one is taken
export LAB_HTTP_PORT ?= 19691
export LAB_MCP_PORT ?= 19693
export LAB_WS_PORT ?= 19694
export LAB_MCP_WS_PORT ?= 19695
export LAB_IDE_PORT ?= 19698

.PHONY: local-up local-down branch-up branch-stop local-logs local-test local-keys \
	tools infra deploy deploy-lab seed status test keys urls k9s destroy

# ---------------------------------------------------------------------------------------------------- Docker (F1)
local-up:
	$(COMPOSE) up -d

local-down:
	$(COMPOSE) down -v

local-logs:
	$(COMPOSE) logs -f

local-test:
	$(LAB_KEYS) node scripts/smoke.mjs http://127.0.0.1:$(LAB_HTTP_PORT)

# the gateway of this branch, in the IDE of the lab TPC-H (../tpch/vault.sh build makes its image): 127.0.0.1:19692
BRANCH = docker compose -f compose.yaml -f compose.branch.yaml
branch-up:
	$(BRANCH) up -d --wait postgres
	$(BRANCH) run --rm --no-deps seed-download
	$(BRANCH) run --rm --no-deps seed
	$(BRANCH) up -d --no-deps --wait data-gateway

# what it has stays (branch-up starts it again)
branch-stop:
	$(BRANCH) stop data-gateway postgres

# the keys, to paste in the IDE (http://127.0.0.1:$(LAB_IDE_PORT), connection data-gateway:9292)
local-keys:
	@echo $(LAB_KEYS) | tr ' ' '\n'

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

# the URLs of the target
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
