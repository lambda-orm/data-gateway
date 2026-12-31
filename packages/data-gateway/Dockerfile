# λORM data-gateway on λORM in Rust (image flaviorita/data-gateway): the same configuration, ports and transports as
# flaviorita/data-gateway-node, so the data-gateway-ide and the clients connect to either. The crates of λORM in Rust
# come from crates.io. Build it with scripts/docker-build.sh, which puts in its context the files of this package
# (git ls-files, never its target folder).
FROM rust:1.99-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked --bin data-gateway \
	&& cp target/release/data-gateway /usr/local/bin/data-gateway

FROM debian:bookworm-slim
# git: the repository of the configuration (docs/SETTINGS.md). And the Oracle sources need its client (the driver loads libclntsh at runtime), as in flaviorita/data-gateway-node
RUN apt-get update \
	&& apt-get install -y --no-install-recommends libaio1 unzip wget ca-certificates git \
	&& wget -q https://download.oracle.com/otn_software/linux/instantclient/1918000/instantclient-basic-linux.x64-19.18.0.0.0dbru.zip -O instantclient.zip \
	&& unzip -q instantclient.zip \
	&& rm instantclient.zip \
	&& mkdir -p /opt/oracle \
	&& mv instantclient_19_18 /opt/oracle \
	&& apt-get purge -y unzip wget \
	&& apt-get autoremove -y \
	&& apt-get clean \
	&& rm -rf /var/lib/apt/lists/*
ENV LD_LIBRARY_PATH=/opt/oracle/instantclient_19_18
COPY --from=build /usr/local/bin/data-gateway /usr/local/bin/data-gateway
# the license of the gateway, and those of what the image has of others (Oracle's, in its folder too: BASIC_LICENSE)
COPY LICENSE THIRD_PARTY_NOTICES.md THIRD_PARTY_LICENSES.txt /licenses/
RUN cp /opt/oracle/instantclient_19_18/BASIC_LICENSE /licenses/ORACLE_INSTANT_CLIENT_LICENSE.txt
# the volumes of who runs it: it writes there what it brings from the repository of its configuration (docs/SETTINGS.md)
RUN mkdir -p /config /workspace && chown 1000:1000 /config /workspace
# The configuration is mounted, never baked in; no EXPOSE: the ports exist only in it.
ENV DATA_GATEWAY_CONFIG_PATH=/config/data-gateway.config.yaml
VOLUME ["/workspace", "/config"]
USER 1000
# the binary directly: SIGTERM reaches the gateway, which stops its transports and pools before exiting
CMD ["data-gateway"]
LABEL maintainer="flaviolrita@hotmail.com" \
	org.opencontainers.image.source="https://github.com/lambda-orm/data-gateway" \
	org.opencontainers.image.licenses="Elastic-2.0 AND LicenseRef-Oracle-Free-Use-Terms"
