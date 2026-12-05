variable "cluster_name" {
  description = "The name of the k3d cluster (its kubeconfig context is k3d-<name>)"
  type        = string
  default     = "neondatabase"
}

variable "http_port" {
  description = "The port of this machine where Traefik (the ingresses of the lab) answers"
  type        = number
  default     = 8081
}

variable "k3s_image" {
  description = "The image of k3s (rancher/k3s:<version>); empty: the default of k3d"
  type        = string
  default     = ""
}
