# The secrets of the lab, the same in every target: the password of Postgres, the API keys of the users of the gateway
# and the password of Grafana. Generated once and kept in the state of Terraform (k3s, floci: local and ignored by git;
# azure: remote); floci and azure also write them to their Key Vault (module keyvault). Ansible reads them from the
# outputs of the target (terraform output -json) and makes the Secrets of Kubernetes.
terraform {
  required_providers {
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

resource "random_password" "postgres" {
  length  = 32
  special = false
}

# hex-like keys: ASCII only, so that a header never refuses them
resource "random_password" "admin_key" {
  length  = 48
  special = false
}

resource "random_password" "reader_key" {
  length  = 48
  special = false
}

resource "random_password" "grafana" {
  length  = 24
  special = false
}

output "postgres_password" {
  value     = random_password.postgres.result
  sensitive = true
}

output "admin_key" {
  value     = random_password.admin_key.result
  sensitive = true
}

output "reader_key" {
  value     = random_password.reader_key.result
  sensitive = true
}

output "grafana_password" {
  value     = random_password.grafana.result
  sensitive = true
}
