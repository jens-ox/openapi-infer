export default {
  openapi: '3.1.0',
  paths: {
    '/messages/{id}': {
      parameters: [{ $ref: '#/components/parameters/IdAlias' }],
      get: {
        operationId: 'get_message',
        parameters: [{ $ref: '#/components/parameters/Labels' }, { $ref: '#/components/parameters/Tenant' }],
        responses: { '200': { $ref: '#/components/responses/MessageAlias' } }
      },
      post: {
        operationId: 'post_message',
        requestBody: { $ref: '#/components/requestBodies/MessageAlias' },
        responses: { '201': { $ref: '#/components/responses/Message' } }
      }
    },
    '/optional': {
      post: {
        operationId: 'optional_body',
        requestBody: { $ref: '#/components/requestBodies/OptionalMessage' },
        responses: { '204': { $ref: '#/components/responses/Empty' } }
      }
    },
    '/form': {
      post: {
        operationId: 'submit_form',
        requestBody: { $ref: '#/components/requestBodies/Form' },
        responses: { '200': { $ref: '#/components/responses/Text' } }
      }
    },
    '/upload': {
      post: {
        operationId: 'upload_file',
        requestBody: { $ref: '#/components/requestBodies/Upload' },
        responses: { '200': { $ref: '#/components/responses/Image' } }
      }
    },
    '/events': {
      get: {
        operationId: 'events',
        responses: { '200': { $ref: '#/components/responses/Events' } }
      }
    },
    '/maybe': {
      get: {
        operationId: 'maybe_message',
        responses: {
          '200': { $ref: '#/components/responses/Message' },
          '204': { $ref: '#/components/responses/Empty' }
        }
      }
    },
    '/override': {
      parameters: [{ $ref: '#/components/parameters/Limit' }],
      get: {
        operationId: 'optional_limit',
        parameters: [{ name: 'limit', in: 'query', schema: { enum: ['all', 'recent'] } }],
        responses: { '204': { $ref: '#/components/responses/Empty' } }
      }
    },
    '/override-required': {
      parameters: [{ name: 'limit', in: 'query', schema: { type: 'string' } }],
      get: {
        operationId: 'required_limit',
        parameters: [{ $ref: '#/components/parameters/Limit' }],
        responses: { '204': { $ref: '#/components/responses/Empty' } }
      }
    }
  },
  components: {
    parameters: {
      Id: { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      IdAlias: { $ref: '#/components/parameters/Id' },
      Labels: {
        name: 'labels',
        in: 'query',
        required: true,
        style: 'pipeDelimited',
        explode: false,
        schema: { type: 'array', items: { type: 'string' } }
      },
      Tenant: { name: 'X-Tenant', in: 'header', required: true, schema: { type: 'string' } },
      Limit: { name: 'limit', in: 'query', required: true, schema: { type: 'number' } }
    },
    requestBodies: {
      Message: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } }
      },
      MessageAlias: { $ref: '#/components/requestBodies/Message' },
      OptionalMessage: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } } },
      Form: {
        required: true,
        content: { 'application/x-www-form-urlencoded': { schema: { $ref: '#/components/schemas/Input' } } }
      },
      Upload: {
        required: true,
        content: { 'multipart/form-data': { schema: { $ref: '#/components/schemas/Upload' } } }
      }
    },
    responses: {
      Message: {
        description: 'Message',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Message' } } }
      },
      MessageAlias: { $ref: '#/components/responses/Message' },
      Empty: { description: 'No content' },
      Text: { description: 'Text', content: { 'text/plain': { schema: { type: 'string' } } } },
      Image: { description: 'Image', content: { 'image/png': { schema: { type: 'string', format: 'binary' } } } },
      Events: {
        description: 'Message events',
        content: {
          'text/event-stream': {
            itemSchema: {
              type: 'object',
              properties: { data: { contentSchema: { $ref: '#/components/schemas/Message' } } }
            }
          }
        }
      }
    },
    schemas: {
      Input: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      Message: {
        type: 'object',
        properties: { id: { type: 'string' }, text: { type: 'string' } },
        required: ['id', 'text']
      },
      Upload: {
        type: 'object',
        properties: { file: { type: 'string', format: 'binary' } },
        required: ['file']
      }
    }
  }
} as const
