import React from 'react'
import { AdminApiPort, QueryApiPort } from '../application/ports'
import { AdminMessages } from '../domain/adminI18n'
import type { LayoutPort } from '../infrastructure/elkLayout'
import { ViewEditor, ViewEntity } from './ViewEditor'

/** An entity of a role of a view (docs/VIEWS_AUTHORIZATION.md §4, §6): what it reads and writes, of which rows and fields */
export type RoleEntity = Pick<ViewEntity, 'name' | 'read' | 'write' | 'readExp' | 'writeExp' | 'properties'>

export interface RoleEditorProps {
	/** the role as it is being edited: its entities change it */
	role: any
	onChange: (role: any) => void
	/** Edit: its entities, their fields and their expressions can be changed */
	editable: boolean
	/** the entities of the domain as the lambdaORM.yaml says them (their fields, inherited ones too) */
	domainEntities: any[]
	/** the entities the view lists (names and patterns): what is offered to add first */
	viewEntities: string[]
	/** its tab Information, the first one */
	information?: React.ReactNode
	api?: QueryApiPort
	admin: AdminApiPort
	schema: string
	m: AdminMessages
	theme?: 'light' | 'dark'
	locale?: string
	/** A query of what the diagram shows, in a tab of its own */
	onQueryText?: (schema: string, query: string) => void
	layout?: LayoutPort
}

/** The entities of a role of a view (the form of a role): ViewEditor with what a role holds */
export const RoleEditor: React.FC<RoleEditorProps> = ({ role, viewEntities, ...props }) =>
	<ViewEditor kind="role" element={role} offered={viewEntities} {...props} />
