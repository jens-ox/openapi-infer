import { Client } from '../src/index.ts'
import spec from './recursive.openapi.ts'

const client = new Client(spec)
export const color = client.enums.Color.RED
export const getTree = client.tree.getTree
export default spec.components.schemas.Node.properties
