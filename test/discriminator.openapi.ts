export default {
  paths: {},
  components: {
    schemas: {
      Leaf: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          value: { type: 'number' },
          note: { type: 'string', default: 'note' }
        },
        required: ['value'],
        additionalProperties: false
      },
      Branch: {
        type: 'object',
        properties: {
          kind: { type: 'string' },
          children: { type: 'array', items: { $ref: '#/components/schemas/Node' } }
        },
        required: ['children'],
        additionalProperties: false
      },
      Node: {
        oneOf: [{ $ref: '#/components/schemas/Leaf' }, { $ref: '#/components/schemas/Branch' }],
        discriminator: {
          propertyName: 'kind',
          mapping: {
            leaf: '#/components/schemas/Leaf',
            value: '#/components/schemas/Leaf',
            branch: '#/components/schemas/Branch'
          }
        }
      },
      ImplicitNode: {
        anyOf: [{ $ref: '#/components/schemas/Leaf' }, { $ref: '#/components/schemas/Branch' }],
        discriminator: { propertyName: 'kind' }
      },
      PartialMapping: {
        anyOf: [{ $ref: '#/components/schemas/Leaf' }, { $ref: '#/components/schemas/Branch' }],
        discriminator: { propertyName: 'kind', mapping: { leaf: '#/components/schemas/Leaf' } }
      },
      Container: {
        type: 'object',
        properties: {
          selection: {
            anyOf: [{ $ref: '#/components/schemas/Leaf' }, { $ref: '#/components/schemas/Branch' }],
            discriminator: { propertyName: 'kind' }
          }
        },
        required: ['selection']
      },
      Literal: {
        const: { discriminator: { propertyName: 'data' }, oneOf: [{}] }
      }
    }
  }
} as const
