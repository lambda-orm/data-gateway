export { connect, DataGatewayClient, Transaction, SchemaOperations, StageOperations, GeneralOperations, FileOperations, FileProperty, FileUploadRequest, FileUpload, FileUrl, SchemaState, queryText, lambdaText, cleanLambda, Query, QueryMetadata, Whoami, DomainSearch, DescribedEntities, ApprovalPending, isApprovalPending } from './client'
export { ConnectOptions, ConnectionTarget, parseConnection, activeTraceparent } from './connection'
export { GatewayError, GatewayErrorCode, GatewayErrorInfo, TransportName, errorCode } from './errors'
export { Operation } from './operations'
export { NotificationEvent, NotificationListener } from './transports/transport'
export { Repository, ReadRepository, WriteRepository, RepositoryOptions } from './repository'
export { AdminClient, AdminOptions, AdminTransport, AdminTool, createAdmin, SESSION_HEADER, Credential, basic, apiKey, bearer, ClientInfo, Login, NewWorkspace, Created, SchemaFile, Patch, CommandRequest, Preview, RunRequest, Job, BuildRequest, Built } from './admin'
// what the model of a domain uses (its entities and the clauses of their queries), and the options of a query
export { Queryable, OneToMany, ManyToOne, OneToOne, QueryOptions, ScriptOptions, QueryPlan, Metadata, MetadataModel, MetadataParameter, MetadataConstraint } from '@lambdaorm/base'
// the functions of λORM, typed, for the lambdas of the queries
export * from './functions'
