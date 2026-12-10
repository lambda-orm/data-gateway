# λORM data-gateway on λORM in Rust (image flaviorita/data-gateway-rust): the same configuration, ports and transports
# as flaviorita/data-gateway, so the data-gateway-ide and the clients connect to either. The crates of λORM in Rust are
# not on crates.io yet (.cargo/config.toml takes them from a checkout of lambdaorm-rust): build it with
# scripts/docker-build.sh, which puts in its context the files of both (git ls-files, never their target folders).
FROM rust:1.99-bookworm AS build
WORKDIR /src
COPY lambdaorm-rust lambdaorm-rust/
COPY data-gateway-rust data-gateway/packages/data-gateway-rust/
WORKDIR /src/data-gateway/packages/data-gateway-rust
RUN cargo build --release --locked --bin data-gateway \
	&& cp target/release/data-gateway /usr/local/bin/data-gateway

FROM debian:bookworm-slim
# the Oracle sources need its client (the driver loads libclntsh at runtime), as in flaviorita/data-gateway
RUN apt-get update \
	&& apt-get install -y --no-install-recommends libaio1 unzip wget ca-certificates \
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
# The configuration is mounted, never baked in; no EXPOSE: the ports exist only in it.
ENV DATA_GATEWAY_CONFIG_PATH=/config/data-gateway.config.yaml
VOLUME ["/workspace", "/config"]
USER 1000
# the binary directly: SIGTERM reaches the gateway, which stops its transports and pools before exiting
CMD ["data-gateway"]
LABEL maintainer="flaviolrita@hotmail.com"
