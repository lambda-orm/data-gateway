import { defineConfig, normalizePath, Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, realpathSync } from 'fs'
import { fileURLToPath } from 'url'
import { thirdPartyLicenses } from '../../scripts/viteLicenses.mjs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const ui = JSON.parse(readFileSync(new URL('../ui/package.json', import.meta.url), 'utf8'))

/**
 * The viewer of AsyncAPI without what validates and parses a document: that compiles code (Ajv, `new Function`) as soon
 * as it loads, and the Content-Security-Policy of the IDE stops it. It stays with the models the viewer draws; what the
 * parser does to a document, src/asyncapi.ts does.
 */
const asyncApiViewer = (): Plugin => {
	// with slashes, as Vite gives the importers: on Windows these come with backslashes
	const real = (path: string) => normalizePath(realpathSync(path))
	const viewer = real(fileURLToPath(new URL('./node_modules/@asyncapi/react-component', import.meta.url)))
	const parser = real(`${viewer}/../parser`)
	const models = normalizePath(fileURLToPath(new URL('./src/asyncapiParser.ts', import.meta.url)))
	const from = (importer: string | undefined, dir: string) => !!importer?.split('?')[0].startsWith(`${dir}/`)
	return {
		name: 'asyncapi-viewer',
		enforce: 'pre',
		resolveId: (id, importer) => {
			if (id.startsWith('asyncapi-models:')) return `${parser}/esm/${id.slice('asyncapi-models:'.length)}.js`
			if (from(importer, viewer) && (id === '@asyncapi/parser' || id === '@asyncapi/parser/cjs/document' || (id === './parser' && importer!.includes('/helpers/')))) return models
			if (from(importer, parser) && id === '@stoplight/spectral-core') return models
			return undefined
		}
	}
}

// what the image and the desktop app carry with them: the licence of the IDE and those of what it has inside
const licenses = thirdPartyLicenses({
	what: 'data-gateway-ide',
	files: {
		'LICENSE.txt': fileURLToPath(new URL('../../LICENSE', import.meta.url)),
		'THIRD_PARTY_NOTICES.md': fileURLToPath(new URL('../ui/THIRD_PARTY_NOTICES.md', import.meta.url))
	}
})

// the data-gateway-ide (its own image, served by server/server.mjs): relative paths, so it works under any base path.
// npm run dev: its requests to /gw/ go to the backend (npm start, DATA_GATEWAY_IDE_TARGETS=* on port 8080)
export default defineConfig({
	root: __dirname,
	base: './',
	plugins: [asyncApiViewer(), react(), licenses.write],
	define: { __APP_VERSION__: JSON.stringify(pkg.version), __UI_VERSION__: JSON.stringify(ui.version) },
	build: {
		outDir: 'dist',
		emptyOutDir: true,
		chunkSizeWarningLimit: 8000
	},
	worker: { format: 'es', plugins: () => [licenses.collect] },
	server: { proxy: { '/gw/': { target: 'http://127.0.0.1:8080', ws: true } } }
})
