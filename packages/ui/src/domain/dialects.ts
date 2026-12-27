/**
 * The engines a source can be of: the dialects of λORM tested against the engine itself (docs/DIALECTS.md of λORM) that
 * the gateway has the driver of. What each one is, its license, and what the wizard of a source can read of it.
 */

/** What an engine is; its text, in sourceWizardI18n */
export type DialectKind = 'relational' | 'analytical' | 'embedded' | 'document' | 'keyValue' | 'wideColumn' | 'search' | 'timeSeries' | 'telemetry' | 'api'

/** The type of a license: free to use, modify and share; its code seen, with limits; paid or closed; not a product */
export type LicenseType = 'open' | 'sourceAvailable' | 'commercial' | 'standard'

/** Where its entities come from: its tables, the document of the API, or nowhere (only its source is added) */
export type DialectReads = 'tables' | 'openapi' | 'nothing'

export interface DialectInfo {
	/** as λORM names it, in the source */
	dialect: string
	title: string
	kind: DialectKind
	license: string
	licenseType: LicenseType
	website: string
	reads: DialectReads
}

const of = (reads: DialectReads) => (dialect: string, title: string, kind: DialectKind, license: string, licenseType: LicenseType, website: string): DialectInfo =>
	({ dialect, title, kind, license, licenseType, website, reads })
const tables = of('tables')
const alone = of('nothing')

export const DIALECTS: DialectInfo[] = [
	tables('PostgreSQL', 'PostgreSQL', 'relational', 'PostgreSQL', 'open', 'https://www.postgresql.org'),
	tables('MySQL', 'MySQL', 'relational', 'GPL-2.0', 'open', 'https://www.mysql.com'),
	tables('MariaDB', 'MariaDB', 'relational', 'GPL-2.0', 'open', 'https://mariadb.org'),
	tables('SqlServer', 'SQL Server', 'relational', 'Microsoft', 'commercial', 'https://www.microsoft.com/sql-server'),
	tables('Oracle', 'Oracle Database', 'relational', 'Oracle', 'commercial', 'https://www.oracle.com/database'),
	tables('SQLjs', 'SQLite', 'embedded', 'Public domain', 'open', 'https://www.sqlite.org'),
	tables('MongoDB', 'MongoDB', 'document', 'SSPL-1.0', 'sourceAvailable', 'https://www.mongodb.com'),
	of('openapi')('Http', 'REST API (OpenAPI)', 'api', 'OpenAPI', 'standard', 'https://www.openapis.org'),
	alone('Grpc', 'gRPC', 'api', 'Apache-2.0', 'open', 'https://grpc.io'),
	alone('Mcp', 'MCP', 'api', 'Model Context Protocol', 'standard', 'https://modelcontextprotocol.io'),
	tables('LibSQL', 'libSQL (Turso)', 'embedded', 'MIT', 'open', 'https://turso.tech/libsql'),
	tables('H2', 'H2', 'embedded', 'MPL-2.0 / EPL-1.0', 'open', 'https://www.h2database.com'),
	tables('CrateDB', 'CrateDB', 'analytical', 'Apache-2.0', 'open', 'https://cratedb.com'),
	// its repository was closed in 2024: the versions before are Apache-2.0
	tables('Greenplum', 'Greenplum', 'analytical', 'Broadcom', 'commercial', 'https://www.vmware.com/products/app-platform/tanzu-greenplum'),
	tables('TimescaleDB', 'TimescaleDB', 'timeSeries', 'Apache-2.0 / TSL', 'sourceAvailable', 'https://www.tigerdata.com'),
	tables('GreptimeDB', 'GreptimeDB', 'timeSeries', 'Apache-2.0', 'open', 'https://greptime.com'),
	tables('FerretDB', 'FerretDB', 'document', 'Apache-2.0', 'open', 'https://www.ferretdb.com'),
	alone('CouchDB', 'Apache CouchDB', 'document', 'Apache-2.0', 'open', 'https://couchdb.apache.org'),
	alone('Couchbase', 'Couchbase', 'document', 'BSL-1.1', 'sourceAvailable', 'https://www.couchbase.com'),
	alone('CosmosDBNoSQL', 'Azure Cosmos DB (NoSQL)', 'document', 'Microsoft', 'commercial', 'https://azure.microsoft.com/products/cosmos-db'),
	alone('DynamoDB', 'Amazon DynamoDB', 'keyValue', 'AWS', 'commercial', 'https://aws.amazon.com/dynamodb'),
	alone('Redis', 'Redis', 'keyValue', 'AGPL-3.0 / RSALv2 / SSPL-1.0', 'open', 'https://redis.io'),
	alone('Valkey', 'Valkey', 'keyValue', 'BSD-3-Clause', 'open', 'https://valkey.io'),
	alone('Etcd', 'etcd', 'keyValue', 'Apache-2.0', 'open', 'https://etcd.io'),
	alone('Cassandra', 'Apache Cassandra', 'wideColumn', 'Apache-2.0', 'open', 'https://cassandra.apache.org'),
	alone('ScyllaDB', 'ScyllaDB', 'wideColumn', 'ScyllaDB Source Available', 'sourceAvailable', 'https://www.scylladb.com'),
	alone('Elasticsearch', 'Elasticsearch', 'search', 'AGPL-3.0 / SSPL-1.0 / ELv2', 'open', 'https://www.elastic.co/elasticsearch'),
	alone('OpenSearch', 'OpenSearch', 'search', 'Apache-2.0', 'open', 'https://opensearch.org'),
	alone('Solr', 'Apache Solr', 'search', 'Apache-2.0', 'open', 'https://solr.apache.org'),
	alone('Quickwit', 'Quickwit', 'search', 'Apache-2.0', 'open', 'https://quickwit.io'),
	alone('InfluxDB', 'InfluxDB 3', 'timeSeries', 'MIT / Apache-2.0', 'open', 'https://www.influxdata.com'),
	alone('TDengine', 'TDengine', 'timeSeries', 'AGPL-3.0', 'open', 'https://tdengine.com'),
	alone('IoTDB', 'Apache IoTDB', 'timeSeries', 'Apache-2.0', 'open', 'https://iotdb.apache.org'),
	alone('Machbase', 'Machbase Neo', 'timeSeries', 'Machbase', 'commercial', 'https://machbase.com'),
	alone('GreptimeDBHttp', 'GreptimeDB (HTTP)', 'telemetry', 'Apache-2.0', 'open', 'https://greptime.com'),
	alone('Loki', 'Grafana Loki', 'telemetry', 'AGPL-3.0', 'open', 'https://grafana.com/oss/loki'),
	alone('Tempo', 'Grafana Tempo', 'telemetry', 'AGPL-3.0', 'open', 'https://grafana.com/oss/tempo'),
	alone('Prometheus', 'Prometheus', 'telemetry', 'Apache-2.0', 'open', 'https://prometheus.io'),
	alone('VictoriaMetrics', 'VictoriaMetrics', 'telemetry', 'Apache-2.0', 'open', 'https://victoriametrics.com'),
	alone('VictoriaLogs', 'VictoriaLogs', 'telemetry', 'Apache-2.0', 'open', 'https://docs.victoriametrics.com/victorialogs'),
	alone('VictoriaTraces', 'VictoriaTraces', 'telemetry', 'Apache-2.0', 'open', 'https://docs.victoriametrics.com/victoriatraces'),
	alone('OpenObserve', 'OpenObserve', 'telemetry', 'AGPL-3.0', 'open', 'https://openobserve.ai')
]

export const DIALECT_NAMES: string[] = DIALECTS.map(d => d.dialect)

export const dialectInfo = (dialect: string | undefined): DialectInfo | undefined => DIALECTS.find(d => d.dialect === dialect)

/** Only its source is added: it has no tables that can be read */
export const addsOnlySource = (dialect: string | undefined): boolean => dialectInfo(dialect)?.reads === 'nothing'

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Every word is somewhere in its name, its license or the texts shown of it (its kind…); without accents nor case */
export const searchDialects = (dialects: DialectInfo[], text: string, textsOf: (d: DialectInfo) => string[] = () => []): DialectInfo[] => {
	const words = plain(text).split(/\s+/).filter(Boolean)
	return dialects.filter(d => {
		const all = plain([d.dialect, d.title, d.license, ...textsOf(d)].join(' '))
		return words.every(w => all.includes(w))
	})
}
