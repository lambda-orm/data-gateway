# Only for the lab: the gateway of this branch, with the client of Oracle of a published image (its driver needs it)
ARG PUBLISHED=flaviorita/data-gateway:9.52.2
FROM ${PUBLISHED} AS published
FROM lambdaorm-lab/data-gateway:tpch
COPY --from=published /opt/oracle /opt/oracle
COPY --from=published /usr/lib/x86_64-linux-gnu/libaio.so.1 /usr/lib/x86_64-linux-gnu/
ENV LD_LIBRARY_PATH=/opt/oracle/instantclient_19_18
