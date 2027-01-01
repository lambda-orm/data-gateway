// electron-builder for the desktop IDE (docs/DATA_GATEWAY_IDE_DESKTOP_PLAN.md §4): the version is the IDE's, the app
// (packages/ide/dist) and its proxy (packages/ide/server/server.mjs) go as resources, the artifacts have fixed names
// (the IDE page of the wiki classifies them by name), and the releases are those of this repository (ide-v<version>).
const ide = require('../ide/package.json')

module.exports = {
	appId: 'io.github.lambda-orm.data-gateway-ide',
	productName: 'Data Gateway IDE',
	artifactName: 'data-gateway-ide-${version}-${os}-${arch}.${ext}',
	extraMetadata: { version: ide.version },
	directories: { output: 'release', buildResources: 'build' },
	files: ['src/**/*', 'package.json'],
	extraResources: [
		// without what is compressed for its server: the app reads its files from the disk
		{ from: '../ide/dist', to: 'ide', filter: ['**/*', '!**/*.br', '!**/*.gz'] },
		{ from: '../ide/server/server.mjs', to: 'server/server.mjs' },
		{ from: '../ide/server/performance.mjs', to: 'server/performance.mjs' },
		{ from: '../ide/server/tracing.mjs', to: 'server/tracing.mjs' }
	],
	linux: {
		target: ['AppImage', 'deb'],
		category: 'Development',
		executableName: 'data-gateway-ide',
		maintainer: 'lambda-orm (https://github.com/lambda-orm/data-gateway)',
		synopsis: 'The IDE of the λORM Data Gateway',
		// a size each (scripts/icons/make-icons.py): the λ alone up to 48 px, λORM above
		icon: 'build/icons'
	},
	win: { target: ['nsis'], icon: 'build/icon.ico' },
	nsis: { oneClick: true, perMachine: false },
	// on Linux and Windows electron-builder leaves the licenses of Electron and Chromium next to the executable; not in the .app
	mac: {
		target: ['dmg', 'zip'],
		category: 'public.app-category.developer-tools',
		icon: 'build/icon.png',
		extraResources: [
			{ from: 'node_modules/electron/dist/LICENSE', to: 'licenses/LICENSE.electron.txt' },
			{ from: 'node_modules/electron/dist/LICENSES.chromium.html', to: 'licenses/LICENSES.chromium.html' }
		]
	},
	// the updater reads latest*.yml of the latest release of this repository (always the IDE's: §4.5)
	publish: { provider: 'github', owner: 'lambda-orm', repo: 'data-gateway', releaseType: 'release' }
}
