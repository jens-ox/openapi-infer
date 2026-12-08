export default {
  openapi: '3.1.0',
  paths: {
    '/api/tree/{id}': {
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          schema: {
            type: 'string'
          }
        }
      ],
      get: {
        operationId: 'get_tree',
        parameters: [
          {
            name: 'expand',
            in: 'query',
            schema: {
              type: 'boolean'
            }
          }
        ],
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Node'
                }
              }
            }
          }
        },
        tags: ['tree', 'read']
      },
      delete: {
        operationId: 'delete_tree',
        responses: {
          '204': {
            description: 'deleted'
          }
        },
        tags: ['tree']
      }
    },
    '/api/tree': {
      post: {
        operationId: 'post_tree',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/Node'
              }
            }
          }
        },
        responses: {
          '201': {
            description: 'ok',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Node'
                }
              }
            }
          }
        },
        tags: ['tree']
      }
    }
  },
  components: {
    schemas: {
      Node: {
        type: 'object',
        properties: {
          label: {
            type: 'string'
          },
          children: {
            type: 'array',
            items: {
              $ref: '#/components/schemas/Node'
            }
          }
        },
        required: ['label', 'children'],
        additionalProperties: false
      },
      A: {
        type: 'object',
        properties: {
          name: {
            type: 'string'
          },
          b: {
            $ref: '#/components/schemas/B'
          }
        },
        required: ['name'],
        additionalProperties: false
      },
      B: {
        type: 'object',
        properties: {
          value: {
            type: 'number'
          },
          a: {
            $ref: '#/components/schemas/A'
          }
        },
        required: ['value'],
        additionalProperties: false
      },
      Pair: {
        type: 'array',
        prefixItems: [
          {
            type: 'number'
          },
          {
            type: 'string'
          }
        ],
        minItems: 2,
        maxItems: 2
      },
      Color: {
        type: 'string',
        enum: ['r', 'g'],
        'x-enum-varnames': ['red', 'green']
      }
    }
  }
} as const
