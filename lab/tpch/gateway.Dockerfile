# Only for the lab: the binary of target/debug, built on this machine. The published image is packages/data-gateway/Dockerfile
FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/* \
	&& mkdir -p /config /workspace /backups && chown 1000:1000 /config /workspace /backups
COPY data-gateway /usr/local/bin/data-gateway
USER 1000
CMD ["data-gateway"]
