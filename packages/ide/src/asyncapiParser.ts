// What the viewer of AsyncAPI uses of @asyncapi/parser, without its validator (vite.config.ts, asyncApiViewer)
export { isAsyncAPIDocument, isOldAsyncAPIDocument, isStringifiedDocument, toAsyncAPIDocument } from 'asyncapi-models:document'
export { unstringify } from 'asyncapi-models:stringify'
export { SchemaV2 } from 'asyncapi-models:models/index'

/** Imported by the viewer and never used without its parser */
export class Parser {}
export class Document {}
