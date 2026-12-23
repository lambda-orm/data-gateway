/// <reference types="vite/client" />
/** the version of the IDE (package.json), given by vite.config.ts */
declare const __APP_VERSION__: string
/** the version of @lambdaorm/ui the app is built with */
declare const __UI_VERSION__: string
/** swagger-ui-react has no types of its own: what the IDE uses of it */
declare module 'swagger-ui-react' {
	import type { FC } from 'react'
	const SwaggerUI: FC<{ spec?: unknown, url?: string, tryItOutEnabled?: boolean, persistAuthorization?: boolean, filter?: boolean | string, requestInterceptor?: (request: any) => any }>
	export default SwaggerUI
}
declare module 'swagger-ui-react/swagger-ui.css'
declare module '@asyncapi/react-component/styles/default.min.css'
declare module '@asyncapi/react-component/lib/esm/without-parser'
declare module 'asyncapi-models:*'
