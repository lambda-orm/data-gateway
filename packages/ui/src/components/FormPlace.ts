import { createContext, ReactNode } from 'react'

/** Where the form of an element is, inside a view with tabs (a source, a stage, a schema) */
export interface FormPlace {
	/** the header of the view: Help, Rename, Remove and Edit go there, at the level of its tabs (null: not there yet) */
	bar: HTMLElement | null
	/** where the form puts its own tabs, next to the title (a mapping); null: not there yet */
	tabs?: HTMLElement | null
	/** brings the tab of the form to the front: edited, renamed or removed from another one */
	show: () => void
	/** what of its form is shown: of a source, its information or its connection (the tab of its diagram shows none); of a stage, its information, its rules or its YAML */
	part?: 'information' | 'connection' | 'diagram' | 'rules' | 'config'
	/** in the information of a schema, after what it is: the view, the role and the stage it works with */
	works?: ReactNode
	/** Edit edits what the tab shows (the diagram of a source), not the form */
	edit?: () => void
}

/** None: the form has a bar of its own */
export const FormPlaceContext = createContext<FormPlace | undefined>(undefined)
