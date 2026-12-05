# The contract with Ansible (ansible/playbooks), the same in the three targets
output "target" {
  value = "k3s"
}

output "kubeconfig_path" {
  value = terraform_data.cluster.output.kubeconfig
}

output "ingress_base_url" {
  description = "Where the ingresses answer: http://<name>.neondatabase.localhost:<port>"
  value       = "http://%s.neondatabase.localhost:${var.http_port}"
}

output "postgres_password" {
  value     = module.secrets.postgres_password
  sensitive = true
}

output "admin_key" {
  value     = module.secrets.admin_key
  sensitive = true
}

output "reader_key" {
  value     = module.secrets.reader_key
  sensitive = true
}

output "grafana_password" {
  value     = module.secrets.grafana_password
  sensitive = true
}
