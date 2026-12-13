// The bridge of the page (sandboxed, CommonJS): only data, never ipcRenderer itself. viaProxy (packages/ide/src/proxy.ts)
// reads window.ideDesktop.proxyBase: the local proxy of this run, with its token.
const { contextBridge, ipcRenderer } = require('electron')

const config = ipcRenderer.sendSync('ide:config')
// checkForUpdates: as Help → Check for updates (the menu λORM → Update of the page)
contextBridge.exposeInMainWorld('ideDesktop', Object.freeze({
	proxyBase: config.proxyBase,
	version: config.version,
	platform: config.platform,
	checkForUpdates: () => ipcRenderer.invoke('ide:check-updates'),
	// the login of a connection with its identity provider (docs/OIDC_LOGIN.md §2): the loopback of this run, the browser
	// of the system, and the answer
	oidcStart: () => ipcRenderer.invoke('ide:oidc-start'),
	oidcOpen: (url) => ipcRenderer.invoke('ide:oidc-open', String(url)),
	oidcWait: () => ipcRenderer.invoke('ide:oidc-wait'),
	// "save to file…" of the workbench (desktopFiles of packages/ide): the native dialog, then the text to the file
	// opened, by its id; open gives undefined when the user cancels
	saveFile: Object.freeze({
		open: (name, gzip) => ipcRenderer.invoke('ide:save-open', String(name), !!gzip),
		// a save in several files: the native dialog chooses a folder once, then each file is opened in it by its name
		openFolder: () => ipcRenderer.invoke('ide:save-folder'),
		openIn: (folder, name, gzip) => ipcRenderer.invoke('ide:save-open-in', String(folder), String(name), !!gzip),
		write: (id, text) => ipcRenderer.invoke('ide:save-write', String(id), String(text)),
		close: (id) => ipcRenderer.invoke('ide:save-close', String(id)),
		abort: (id) => ipcRenderer.invoke('ide:save-abort', String(id))
	})
}))
