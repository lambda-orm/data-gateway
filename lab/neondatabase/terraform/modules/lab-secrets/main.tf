# The credentials of the lab, the same in every target and in Docker (compose.yaml): FIXED on purpose. The lab is
# brought up for a test and down after it, only on this machine (127.0.0.1, *.localhost), so its credentials are
# public and stable (DEPLOY.md) instead of generated each time. A target that is not a lab (a real Azure, shared)
# passes its own values (random_password, a Key Vault) to these variables; never these defaults.
# Ansible reads them from the outputs of the target (terraform output -json) and makes the Secrets of Kubernetes.

variable "postgres_password" {
  description = "The password of the user neon of Postgres"
  type        = string
  default     = "neon-lab-postgres"
  sensitive   = true
}

# ASCII only: an HTTP header refuses anything else
variable "admin_key" {
  description = "The API key of the user admin of the gateway"
  type        = string
  default     = "neon-lab-admin-key"
  sensitive   = true
}

variable "reader_key" {
  description = "The API key of the user reader of the gateway"
  type        = string
  default     = "neon-lab-reader-key"
  sensitive   = true
}

variable "grafana_password" {
  description = "The password of the user admin of Grafana"
  type        = string
  default     = "neon-lab-grafana"
  sensitive   = true
}

output "postgres_password" {
  value     = var.postgres_password
  sensitive = true
}

output "admin_key" {
  value     = var.admin_key
  sensitive = true
}

output "reader_key" {
  value     = var.reader_key
  sensitive = true
}

output "grafana_password" {
  value     = var.grafana_password
  sensitive = true
}
