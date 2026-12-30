import type { Plugin } from 'vite'

export declare const thirdPartyLicenses: (options: {
	/** what the build is, for the text */
	what: string
	/** others to add to the build: by their name in it, the file they come from */
	files?: Record<string, string>
}) => {
	/** a plugin of the build: writes THIRD_PARTY_LICENSES.txt */
	write: Plugin
	/** a plugin of its workers, whose modules it adds */
	collect: Plugin
}
