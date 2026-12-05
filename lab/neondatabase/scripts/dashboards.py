#!/usr/bin/env python3
"""The Grafana dashboards of the lab (ansible/files/dashboards/*.json), generated: one per component, with its
resources (CPU, memory, network, disk, restarts) and its own metrics. Ansible loads every JSON of that folder as a
ConfigMap that the sidecar of Grafana reads (folder neondatabase).
    python3 scripts/dashboards.py        then make deploy (or ansible/playbooks/monitoring.yaml)
"""
import json
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'ansible', 'files', 'dashboards')
DS = {'type': 'prometheus', 'uid': 'prometheus'}
NS = 'namespace="neondatabase"'


class Dashboard:
    def __init__(self, uid, title, description):
        self.uid, self.title, self.description = uid, title, description
        self.panels, self.y, self.x, self.h, self.id = [], 0, 0, 0, 0

    def _place(self, w, h):
        if self.x + w > 24:
            self.y, self.x, self.h = self.y + self.h, 0, 0
        pos = {'x': self.x, 'y': self.y, 'w': w, 'h': h}
        self.x, self.h = self.x + w, max(self.h, h)
        self.id += 1
        return pos

    def row(self, title):
        self.y, self.x, self.h = self.y + self.h, 0, 0
        self.id += 1
        self.panels.append({'type': 'row', 'title': title, 'id': self.id, 'collapsed': False,
                            'gridPos': {'x': 0, 'y': self.y, 'w': 24, 'h': 1}})
        self.y += 1

    def _panel(self, kind, title, targets, unit, w, h, description='', **defaults):
        p = {'type': kind, 'title': title, 'description': description, 'datasource': DS,
             'gridPos': self._place(w, h), 'id': self.id,
             'fieldConfig': {'defaults': {'unit': unit, **defaults}, 'overrides': []},
             'targets': [{'refId': chr(65 + i), 'expr': e, 'legendFormat': l, 'datasource': DS}
                         for i, (e, l) in enumerate(targets)]}
        if kind == 'stat':
            p['options'] = {'reduceOptions': {'calcs': ['lastNotNull']}, 'colorMode': 'value', 'graphMode': 'area'}
        if kind == 'timeseries':
            p['fieldConfig']['defaults']['custom'] = {'fillOpacity': 10, 'lineWidth': 1, 'showPoints': 'never'}
            p['options'] = {'legend': {'displayMode': 'list', 'placement': 'bottom'}, 'tooltip': {'mode': 'multi'}}
        self.panels.append(p)

    def stat(self, title, expr, unit='none', w=4, description='', thresholds=None):
        extra = {}
        if thresholds:
            extra['thresholds'] = {'mode': 'absolute', 'steps': thresholds}
        # a counter without series (no errors yet) is 0, not "No data"
        self._panel('stat', title, [(f'({expr}) or vector(0)', '')], unit, w, 4, description, **extra)

    def gauge(self, title, expr, w=4, description=''):
        self._panel('gauge', title, [(expr, '')], 'percentunit', w, 4, description, min=0, max=1,
                    thresholds={'mode': 'absolute', 'steps': [{'color': 'green', 'value': None},
                                                              {'color': 'orange', 'value': 0.7},
                                                              {'color': 'red', 'value': 0.9}]})

    def graph(self, title, targets, unit='short', w=12, description=''):
        self._panel('timeseries', title, targets, unit, w, 8, description)

    def json(self):
        return {'uid': self.uid, 'title': self.title, 'description': self.description,
                'tags': ['neondatabase', 'lab'], 'timezone': 'browser', 'refresh': '30s', 'schemaVersion': 39,
                'time': {'from': 'now-1h', 'to': 'now'}, 'templating': {'list': []}, 'panels': self.panels,
                'links': [{'type': 'dashboards', 'tags': ['neondatabase'], 'asDropdown': True,
                           'title': 'neondatabase', 'includeVars': False, 'keepTime': True}]}


def resources(d, pod, containers, main):
    """the resources of a pod: `pod` a regex of its name, `containers` a regex of its containers, `main` its own"""
    c = f'{NS}, pod=~"{pod}", container=~"{containers}"'
    m = f'{NS}, pod=~"{pod}", container="{main}"'
    p = f'{NS}, pod=~"{pod}"'
    d.row('Recursos del pod')
    d.stat('Estado', f'sum(kube_pod_status_ready{{{p}, condition="true"}})', w=3,
           description='1: el pod está listo (readiness)',
           thresholds=[{'color': 'red', 'value': None}, {'color': 'green', 'value': 1}])
    d.stat('Encendido desde hace', f'time() - max(kube_pod_start_time{{{p}}})', 's', w=3)
    d.stat('Reinicios', f'sum(kube_pod_container_status_restarts_total{{{p}}})', w=3,
           thresholds=[{'color': 'green', 'value': None}, {'color': 'orange', 'value': 1}, {'color': 'red', 'value': 3}])
    d.stat('CPU', f'sum(rate(container_cpu_usage_seconds_total{{{c}}}[$__rate_interval]))', 'cores', w=3)
    d.stat('Memoria', f'sum(container_memory_working_set_bytes{{{c}}})', 'bytes', w=4)
    d.gauge('Memoria / límite', f'sum(container_memory_working_set_bytes{{{m}}}) / '
            f'sum(kube_pod_container_resource_limits{{{m}, resource="memory"}})', w=4,
            description=f'el contenedor {main} contra su límite: al 100 % Kubernetes lo mata (OOM)')
    d.stat('OOM', f'sum(container_oom_events_total{{{c}}})', w=4,
           thresholds=[{'color': 'green', 'value': None}, {'color': 'red', 'value': 1}])
    d.graph('CPU por contenedor', [
        (f'sum by (container) (rate(container_cpu_usage_seconds_total{{{c}}}[$__rate_interval]))', '{{container}}'),
        (f'sum(kube_pod_container_resource_requests{{{m}, resource="cpu"}})', f'request {main}')], 'cores', 8)
    d.graph('Memoria por contenedor', [
        (f'sum by (container) (container_memory_working_set_bytes{{{c}}})', '{{container}} (working set)'),
        (f'sum(kube_pod_container_resource_requests{{{m}, resource="memory"}})', f'request {main}'),
        (f'sum(kube_pod_container_resource_limits{{{m}, resource="memory"}})', f'límite {main}')], 'bytes', 8)
    d.graph('Red', [
        (f'sum(rate(container_network_receive_bytes_total{{{p}}}[$__rate_interval]))', 'recibido'),
        (f'sum(rate(container_network_transmit_bytes_total{{{p}}}[$__rate_interval]))', 'enviado')], 'Bps', 8)
    d.graph('Disco', [
        (f'sum(rate(container_fs_reads_bytes_total{{{c}}}[$__rate_interval]))', 'lectura'),
        (f'sum(rate(container_fs_writes_bytes_total{{{c}}}[$__rate_interval]))', 'escritura')], 'Bps', 12)
    d.graph('Reinicios por contenedor', [
        (f'sum by (container) (kube_pod_container_status_restarts_total{{{p}}})', '{{container}}')], 'none', 12)


def postgres():
    d = Dashboard('neondatabase-postgres', 'neondatabase / Postgres',
                  'Postgres del lab: los recursos de su pod y la base neon (postgres_exporter)')
    db = f'{NS}, datname="neon"'
    resources(d, 'postgres-0', 'postgres|metrics', 'postgres')
    d.row('Volumen (PVC data-postgres-0)')
    d.gauge('Volumen usado', f'sum(kubelet_volume_stats_used_bytes{{{NS}, persistentvolumeclaim="data-postgres-0"}}) / '
            f'sum(kubelet_volume_stats_capacity_bytes{{{NS}, persistentvolumeclaim="data-postgres-0"}})', w=6)
    d.stat('Usado', f'sum(kubelet_volume_stats_used_bytes{{{NS}, persistentvolumeclaim="data-postgres-0"}})', 'bytes', 6)
    d.stat('Capacidad', f'sum(kubelet_volume_stats_capacity_bytes{{{NS}, persistentvolumeclaim="data-postgres-0"}})',
           'bytes', 6)
    d.stat('Tamaño de la base neon', f'pg_database_size_bytes{{{db}}}', 'bytes', 6)
    d.row('Base de datos')
    d.stat('Arriba', f'pg_up{{{NS}}}', w=4, thresholds=[{'color': 'red', 'value': None}, {'color': 'green', 'value': 1}])
    d.stat('Conexiones', f'sum(pg_stat_database_numbackends{{{db}}})', w=4)
    d.gauge('Conexiones / máximo', f'sum(pg_stat_database_numbackends{{{NS}}}) / max(pg_settings_max_connections{{{NS}}})',
            w=4)
    d.gauge('Cache hit', f'sum(rate(pg_stat_database_blks_hit{{{db}}}[$__rate_interval])) / '
            f'(sum(rate(pg_stat_database_blks_hit{{{db}}}[$__rate_interval])) + '
            f'sum(rate(pg_stat_database_blks_read{{{db}}}[$__rate_interval])))', w=4,
            description='los bloques leídos de memoria contra los leídos de disco')
    d.stat('Deadlocks', f'pg_stat_database_deadlocks{{{db}}}', w=4)
    d.stat('Locks', f'sum(pg_locks_count{{{db}}})', w=4)
    d.graph('Conexiones por estado', [(f'sum by (state) (pg_stat_activity_count{{{db}}}) > 0', '{{state}}')], 'none', 8)
    d.graph('Transacciones / s', [
        (f'sum(rate(pg_stat_database_xact_commit{{{db}}}[$__rate_interval]))', 'commit'),
        (f'sum(rate(pg_stat_database_xact_rollback{{{db}}}[$__rate_interval]))', 'rollback')], 'ops', 8)
    d.graph('Filas / s', [
        (f'sum(rate(pg_stat_database_tup_returned{{{db}}}[$__rate_interval]))', 'devueltas'),
        (f'sum(rate(pg_stat_database_tup_fetched{{{db}}}[$__rate_interval]))', 'leídas'),
        (f'sum(rate(pg_stat_database_tup_inserted{{{db}}}[$__rate_interval]))', 'insertadas'),
        (f'sum(rate(pg_stat_database_tup_updated{{{db}}}[$__rate_interval]))', 'actualizadas'),
        (f'sum(rate(pg_stat_database_tup_deleted{{{db}}}[$__rate_interval]))', 'borradas')], 'short', 8)
    d.graph('Bloques / s (memoria, disco)', [
        (f'sum(rate(pg_stat_database_blks_hit{{{db}}}[$__rate_interval]))', 'memoria (hit)'),
        (f'sum(rate(pg_stat_database_blks_read{{{db}}}[$__rate_interval]))', 'disco (read)')], 'short', 12)
    d.graph('Archivos temporales / s', [
        (f'sum(rate(pg_stat_database_temp_bytes{{{db}}}[$__rate_interval]))', 'bytes temporales')], 'Bps', 12,
        'consultas que no entran en work_mem y ordenan en disco')
    return d


def data_gateway():
    d = Dashboard('neondatabase-data-gateway', 'neondatabase / Data Gateway',
                  'La gateway del lab: los recursos de su pod, sus requests, λORM, el pool de la base y Node.js')
    g = f'{NS}, job="data-gateway"'
    resources(d, 'data-gateway-[a-z0-9]+-[a-z0-9]{5}', 'data-gateway', 'data-gateway')
    d.row('Requests')
    d.stat('Requests / s', f'sum(rate(data_gateway_requests_total{{{g}}}[$__rate_interval]))', 'reqps', 4)
    d.stat('Errores / s (4xx, 5xx)', f'sum(rate(data_gateway_requests_total{{{g}, status=~"[45].."}}[$__rate_interval]))',
           'reqps', 4)
    d.stat('403 / s', f'sum(rate(data_gateway_forbidden_total{{{g}}}[$__rate_interval]))', 'reqps', 4)
    d.stat('Duración p95', f'histogram_quantile(0.95, sum by (le) '
           f'(rate(data_gateway_request_duration_seconds_bucket{{{g}}}[$__rate_interval])))', 's', 4)
    d.stat('Sesiones del IDE', f'sum(data_gateway_management_sessions{{{g}}})', w=4)
    d.stat('Schemas listos', f'sum(data_gateway_schema_status{{{g}}})', w=4,
           thresholds=[{'color': 'red', 'value': None}, {'color': 'green', 'value': 1}])
    d.graph('Requests / s por transporte y método', [
        (f'sum by (transport, method) (rate(data_gateway_requests_total{{{g}}}[$__rate_interval]))',
         '{{transport}} {{method}}')], 'reqps', 8)
    d.graph('Requests / s por estado', [
        (f'sum by (status) (rate(data_gateway_requests_total{{{g}}}[$__rate_interval]))', '{{status}}')], 'reqps', 8)
    d.graph('Requests / s por usuario', [
        (f'sum by (credential) (rate(data_gateway_requests_total{{{g}}}[$__rate_interval]))', '{{credential}}')],
        'reqps', 8)
    d.graph('Duración p50 / p95 / p99', [
        (f'histogram_quantile({q}, sum by (le) (rate(data_gateway_request_duration_seconds_bucket{{{g}}}'
         f'[$__rate_interval])))', f'p{int(q * 100)}') for q in (0.5, 0.95, 0.99)], 's', 12)
    d.graph('Conexiones abiertas (WebSocket, MCP)', [
        (f'sum by (transport) (data_gateway_connections{{{g}}})', '{{transport}}')], 'none', 12)
    d.row('λORM y la base')
    d.graph('Consultas de λORM p50 / p95', [
        (f'histogram_quantile(0.5, sum by (le) (rate(lambdaorm_query_duration_seconds_bucket{{{g}}}[$__rate_interval])))',
         'ejecutar p50'),
        (f'histogram_quantile(0.95, sum by (le) (rate(lambdaorm_query_duration_seconds_bucket{{{g}}}[$__rate_interval])))',
         'ejecutar p95'),
        (f'histogram_quantile(0.95, sum by (le) (rate(lambdaorm_query_compile_duration_seconds_bucket{{{g}}}'
         f'[$__rate_interval])))', 'compilar p95')], 's', 8)
    d.graph('Operaciones en la base p95', [
        (f'histogram_quantile(0.95, sum by (le) (rate(db_client_operation_duration_seconds_bucket{{{g}}}'
         f'[$__rate_interval])))', 'operación p95')], 's', 8)
    d.graph('Filas devueltas / s', [
        (f'sum(rate(db_client_response_returned_rows_sum{{{g}}}[$__rate_interval]))', 'filas')], 'short', 8)
    d.graph('Pool de conexiones', [
        (f'sum by (state) (db_client_connection_count{{{g}}})', '{{state}}')], 'none', 12)
    d.graph('Espera por una conexión p95', [
        (f'histogram_quantile(0.95, sum by (le) (rate(db_client_connection_wait_time_seconds_bucket{{{g}}}'
         f'[$__rate_interval])))', 'espera p95')], 's', 12)
    d.row('Node.js (por worker: edge = transportes, schema:employees = el schema)')
    d.graph('Memoria residente', [(f'node_process_resident_memory_bytes{{{g}}}', '{{worker}}')], 'bytes', 8)
    d.graph('Heap usado', [(f'node_nodejs_heap_size_used_bytes{{{g}}}', '{{worker}}')], 'bytes', 8)
    d.graph('Event loop lag p99', [(f'node_nodejs_eventloop_lag_p99_seconds{{{g}}}', '{{worker}}')], 's', 8)
    d.graph('CPU por worker', [(f'rate(node_process_cpu_seconds_total{{{g}}}[$__rate_interval])', '{{worker}}')],
            'cores', 12)
    d.graph('Pausas del GC / s', [
        (f'sum by (worker) (rate(node_nodejs_gc_duration_seconds_sum{{{g}}}[$__rate_interval]))', '{{worker}}')],
        's', 12)
    return d


def data_gateway_ide():
    d = Dashboard('neondatabase-data-gateway-ide', 'neondatabase / Data Gateway IDE',
                  'El IDE del lab: su servidor (la página y el proxy a la gateway) no publica métricas propias; sus '
                  'recursos son los del pod, y su uso se ve en las sesiones y requests de management de la gateway')
    resources(d, 'data-gateway-ide-.*', 'data-gateway-ide', 'data-gateway-ide')
    g = f'{NS}, job="data-gateway"'
    d.row('Uso, visto desde la gateway (transporte management)')
    d.stat('Sesiones abiertas', f'sum(data_gateway_management_sessions{{{g}}})', w=6)
    d.stat('Requests / s', f'sum(rate(data_gateway_requests_total{{{g}, transport="management"}}[$__rate_interval]))',
           'reqps', 6)
    d.stat('Errores / s', f'sum(rate(data_gateway_requests_total{{{g}, transport="management", status=~"[45].."}}'
           f'[$__rate_interval]))', 'reqps', 6)
    d.stat('Duración p95', f'histogram_quantile(0.95, sum by (le) (rate(data_gateway_request_duration_seconds_bucket'
           f'{{{g}, transport="management"}}[$__rate_interval])))', 's', 6)
    d.graph('Requests / s del IDE por método', [
        (f'sum by (method) (rate(data_gateway_requests_total{{{g}, transport="management"}}[$__rate_interval]))',
         '{{method}}')], 'reqps', 12)
    d.graph('Requests / s del IDE por usuario', [
        (f'sum by (credential) (rate(data_gateway_requests_total{{{g}, transport="management"}}[$__rate_interval]))',
         '{{credential}}')], 'reqps', 12)
    return d


if __name__ == '__main__':
    for dashboard in (postgres(), data_gateway(), data_gateway_ide()):
        path = os.path.join(OUT, f'{dashboard.uid}.json')
        with open(path, 'w') as f:
            json.dump(dashboard.json(), f, indent=1, ensure_ascii=False)
        print(f'{path}: {len(dashboard.panels)} panels')
