import { NodeCodeBuilder } from '@lambdaorm/base'
import { CodeGeneratorPort } from '../../../application/ports/output/adminPorts'

/** The code of `lambdaorm build` (node), from @lambdaorm/base: the same text the CLI writes */
export class NodeCodeGenerator implements CodeGeneratorPort {
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	public files (language: 'node', domain: any, options: { model: boolean, repositories: boolean }) {
		return new NodeCodeBuilder('@lambdaorm/lib').files(domain, options)
	}
}
