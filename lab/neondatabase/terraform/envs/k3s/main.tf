# The target k3s (README.md): a k3d cluster (k3s in Docker) on this machine, and the secrets of the lab. No provider
# for k3d: the cluster is the k3d CLI run by terraform_data (created on apply, deleted on destroy), so Terraform has the
# same role as in floci and azure (the infrastructure and the secrets) without a third-party provider.
#   terraform -chdir=terraform/envs/k3s init && terraform -chdir=terraform/envs/k3s apply     (make infra TARGET=k3s)
# Its outputs are the contract with Ansible, the same in the three targets: kubeconfig_path and the secrets.
terraform {
  required_version = ">= 1.6"
  required_providers {
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

locals {
  kubeconfig_path = abspath("${path.module}/../../../.secrets/k3s.kubeconfig")
}

# the cluster: one server, Traefik on the port var.http_port of this machine (the ingresses of the lab:
# *.neondatabase.localhost), its kubeconfig in .secrets/ (the default kubeconfig is not touched)
resource "terraform_data" "cluster" {
  input = {
    name       = var.cluster_name
    http_port  = var.http_port
    image      = var.k3s_image
    kubeconfig = local.kubeconfig_path
  }

  provisioner "local-exec" {
    command     = <<-EOT
      set -e
      k3d cluster list '${self.input.name}' >/dev/null 2>&1 || k3d cluster create '${self.input.name}' \
        -p '${self.input.http_port}:80@loadbalancer' ${self.input.image != "" ? "--image '${self.input.image}'" : ""} \
        --kubeconfig-update-default=false --kubeconfig-switch-context=false --wait
      mkdir -p "$(dirname '${self.input.kubeconfig}')"
      (umask 077 && k3d kubeconfig get '${self.input.name}' > '${self.input.kubeconfig}')
    EOT
    interpreter = ["bash", "-c"]
  }

  provisioner "local-exec" {
    when        = destroy
    command     = "k3d cluster delete '${self.input.name}' && rm -f '${self.input.kubeconfig}'"
    interpreter = ["bash", "-c"]
  }
}

module "secrets" {
  source = "../../modules/lab-secrets"
}
