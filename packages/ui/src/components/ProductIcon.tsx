import React from 'react'
import { Blocks, BookOpen, Boxes, Building2, ChartColumn, Database, Factory, FlaskConical, Gamepad2, Globe, HeartPulse, Landmark, type LucideIcon, Mail, MapPinned, Network, Package, Satellite, Scale, ShieldCheck, ShoppingCart, Truck, Users, Workflow } from 'lucide-react'
import { KnownProduct } from '../domain/knownSchemas'

/** What a category is about, by the words of its name: the first that says it */
const GLYPHS: [RegExp, LucideIcon][] = [
	[/gaming/, Gamepad2],
	[/space/, Satellite],
	[/health/, HeartPulse],
	[/science|quality/, FlaskConical],
	[/geo|geopolitics/, MapPinned],
	[/identity|ldap|secret|security|pki|safety_feedback/, ShieldCheck],
	[/legal|public|compliance/, Scale],
	[/account|ledger|bank|collections|expenses|financ|treasury|revops|subscriptions|finops/, Landmark],
	[/ecommerce|hospitality/, ShoppingCart],
	[/logistics/, Truck],
	[/erp|assets/, Boxes],
	[/observability|analytics|^bi$/, ChartColumn],
	[/education|documents|publishing|media/, BookOpen],
	[/email|communication/, Mail],
	[/network|telecom|mesh|gateway|datacenter/, Network],
	[/energy|industry|iot|climate/, Factory],
	[/real_estate/, Building2],
	[/crm|hr_|calendar/, Users],
	[/devops|iac|automation|workflow|rules|streaming|migrations|mlops/, Workflow],
	[/lowcode|flags/, Blocks],
	[/data|storage|backups/, Database],
	[/web|backoffice/, Globe]
]

/** A color of the series for each category, always the same */
const toneOf = (category: string) => [...category].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 6 + 1

/**
 * The logo of a known product, on white (many are black); without one, the icon of its category. The SVG goes in an image,
 * where nothing in it runs.
 */
export const ProductIcon: React.FC<{ product: Pick<KnownProduct, 'icon' | 'category'>, size?: number }> = ({ product, size = 44 }) => {
	const box = { width: size, height: size }
	if (product.icon) {
		return <span className="lw-product-icon" style={box}><img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(product.icon)}`} alt="" /></span>
	}
	const Glyph = GLYPHS.find(([about]) => about.test(product.category))?.[1] ?? Package
	const tone = `var(--lw-series-${toneOf(product.category)})`
	return (
		<span className="lw-product-icon lw-product-generic" style={{ ...box, color: tone }}>
			<Glyph size={Math.round(size * 0.5)} strokeWidth={1.75} aria-hidden="true" focusable="false" />
		</span>
	)
}
