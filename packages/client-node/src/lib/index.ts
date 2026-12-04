export { connect, DataGatewayClient, SchemaOperations, StageOperations, GeneralOperations, FileOperations, FileProperty, FileUploadRequest, FileUpload, FileUrl, SchemaState, queryText, Query, Whoami, DomainSearch, DescribedEntities, ApprovalPending, isApprovalPending } from './client'
export { ConnectOptions, ConnectionTarget, parseConnection } from './connection'
export { GatewayError, GatewayErrorCode, GatewayErrorInfo, TransportName, errorCode } from './errors'
export { Operation } from './operations'
export { NotificationEvent, NotificationListener } from './transports/transport'
export { Repository, ReadRepository, WriteRepository, RepositoryOptions } from './repository'
// what the model of a domain uses (its entities and the clauses of their queries), and the options of a query
export { Queryable, OneToMany, ManyToOne, OneToOne, QueryOptions, ScriptOptions, QueryPlan, Metadata, MetadataModel, MetadataParameter, MetadataConstraint } from '@lambdaorm/base'
