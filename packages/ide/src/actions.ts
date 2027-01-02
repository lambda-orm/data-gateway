/** What the actions of a role give: one by its name, * every one, and <group>.* those of a group (as the gateway reads them) */
export const givesAction = (given: readonly string[] | undefined, action: string): boolean =>
	(given ?? []).some(g => g === action || g === '*' || (g.endsWith('.*') && action.startsWith(g.slice(0, -1))))

/**
 * The actions of a role with one more or one less. Taking one away from a wildcard leaves the rest of what it gave, each
 * by its name; a wildcard nobody touches stays as it is written.
 */
export const withAction = (given: readonly string[], action: string, on: boolean, every: readonly string[]): string[] => {
	if (on) return givesAction(given, action) ? [...given] : [...given, action]
	const names = given.flatMap(g => g !== action && givesAction([g], action) ? every.filter(a => givesAction([g], a)) : [g])
	return [...new Set(names)].filter(a => a !== action)
}
