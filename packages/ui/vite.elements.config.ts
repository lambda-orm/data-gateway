import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'
import { thirdPartyLicenses } from '../../scripts/viteLicenses.mjs'

/**
 * The styles that Monaco imports, in the page when the elements are loaded: a portal includes one file and no stylesheet,
 * and its bundler (which doesn't know them) has none to lose.
 */
const stylesInside = (): Plugin => ({
	name: 'styles-inside',
	enforce: 'post',
	generateBundle (_options, bundle) {
		let css = ''
		for (const [name, file] of Object.entries(bundle)) {
			if (file.type !== 'asset' || !name.endsWith('.css')) continue
			css += file.source
			delete bundle[name]
		}
		const entry = Object.values(bundle).find(file => file.type === 'chunk' && file.isEntry)
		if (!css || entry?.type !== 'chunk') throw new Error('the styles of Monaco or the entry were not found')
		entry.code += `\nif(typeof customElements!=='undefined'){const s=new CSSStyleSheet();s.replaceSync(${JSON.stringify(css)});document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]}\n`
	}
})

const licenses = thirdPartyLicenses({ what: '@lambdaorm/ui/elements' })

// @lambdaorm/ui/elements: a build of its own, with all it needs inside (the one of the library leaves React, Monaco and ELK
// to the application). Relative paths: it works from node_modules, from the portal's own files and from another origin.
export default defineConfig({
	base: './',
	plugins: [react(), stylesInside(), licenses.write],
	define: { 'process.env.NODE_ENV': '"production"' },
	worker: { format: 'es', plugins: () => [licenses.collect], rollupOptions: { output: { entryFileNames: '[name].js' } } },
	build: {
		outDir: 'build/lib/elements',
		emptyOutDir: true,
		target: 'es2022',
		cssCodeSplit: false,
		modulePreload: false,
		// the font of the icons of Monaco goes in its styles
		assetsInlineLimit: file => file.endsWith('.ttf') ? true : undefined,
		chunkSizeWarningLimit: 8000,
		rollupOptions: {
			input: resolve(__dirname, 'src/elements/index.ts'),
			preserveEntrySignatures: 'strict',
			output: { format: 'es', entryFileNames: 'index.js', chunkFileNames: 'chunks/[name]-[hash].js', assetFileNames: 'chunks/[name]-[hash][extname]' }
		}
	}
})
