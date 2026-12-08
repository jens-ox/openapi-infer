// A self-contained specification for HTTP, streaming, enum, and model inference tests.
export default {
  openapi: '3.1.0',
  info: { title: 'Example API', version: '1.0.0' },
  paths: {
    '/api/health': {
      get: {
        operationId: 'get_health',
        responses: {
          '200': { description: 'Healthy', content: { 'application/json': { schema: { type: 'string' } } } }
        }
      }
    },
    '/api/projects/{project_id}/messages': {
      parameters: [{ name: 'project_id', in: 'path', required: true, schema: { type: 'string' } }],
      get: {
        operationId: 'get_messages',
        tags: ['web'],
        parameters: [{ name: 'source', in: 'query', schema: { enum: ['web', null] } }],
        responses: {
          '200': {
            description: 'Messages',
            content: {
              'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Message' } } }
            }
          }
        }
      },
      post: {
        operationId: 'post_message',
        tags: ['web'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  { $ref: '#/components/schemas/TextMessageInput' },
                  { $ref: '#/components/schemas/DataMessageInput' }
                ],
                discriminator: {
                  propertyName: 'kind',
                  mapping: {
                    text: '#/components/schemas/TextMessageInput',
                    data: '#/components/schemas/DataMessageInput'
                  }
                }
              }
            }
          }
        },
        responses: {
          '200': {
            description: 'Messages',
            content: {
              'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Message' } } }
            }
          }
        }
      }
    },
    '/api/folders/{folder_id}/files': {
      post: {
        operationId: 'upload_file',
        tags: ['web'],
        parameters: [
          { name: 'folder_id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'project_id', in: 'query', required: true, schema: { type: 'string' } }
        ],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: { file: { type: 'string', format: 'binary' } },
                required: ['file']
              }
            }
          }
        },
        responses: {
          '200': {
            description: 'Uploaded file',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { file_id: { type: 'string' } }, required: ['file_id'] }
              }
            }
          }
        }
      }
    },
    '/api/projects/{project_id}/files/{file_id}/preview': {
      get: {
        operationId: 'get_file_preview',
        tags: ['web'],
        parameters: [
          { name: 'project_id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'file_id', in: 'path', required: true, schema: { type: 'string' } }
        ],
        responses: {
          '200': {
            description: 'Image',
            content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } }
          }
        }
      }
    },
    '/api/jobs/events': {
      get: {
        operationId: 'job_events',
        tags: ['jobs'],
        parameters: [{ name: 'job_id', in: 'query', required: true, schema: { type: 'string' } }],
        responses: {
          '200': {
            description: 'Events',
            content: {
              'text/event-stream': {
                itemSchema: {
                  type: 'object',
                  properties: {
                    data: {
                      contentSchema: {
                        anyOf: [
                          { $ref: '#/components/schemas/LogEvent' },
                          { $ref: '#/components/schemas/StatusEvent' }
                        ],
                        discriminator: {
                          propertyName: 'event_type',
                          mapping: {
                            log: '#/components/schemas/LogEvent',
                            status: '#/components/schemas/StatusEvent'
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/job-admin/reset': {
      post: {
        operationId: 'job_admin_reset_job',
        tags: ['job-admin'],
        responses: { '204': { description: 'Reset' } }
      }
    }
  },
  components: {
    schemas: {
      Message: {
        type: 'object',
        properties: { id: { type: 'string' }, content: { type: 'string' } },
        required: ['id', 'content']
      },
      TextMessageInput: {
        type: 'object',
        properties: {
          kind: { const: 'text', default: 'text' },
          message_id: { type: 'string' },
          content: { type: 'string' }
        },
        required: ['message_id', 'content']
      },
      DataMessageInput: {
        type: 'object',
        properties: {
          kind: { const: 'data', default: 'data' },
          message_id: { type: 'string' },
          value: { $ref: '#/components/schemas/JsonValue' }
        },
        required: ['message_id', 'value']
      },
      JsonValue: {
        anyOf: [
          { type: 'string' },
          { type: 'number' },
          { type: 'boolean' },
          { type: 'null' },
          {
            type: 'object',
            properties: { list: { type: 'array', items: { $ref: '#/components/schemas/JsonValue' } } },
            required: ['list'],
            additionalProperties: false
          }
        ]
      },
      DocumentNode: {
        oneOf: [{ $ref: '#/components/schemas/SectionNode' }, { $ref: '#/components/schemas/TextNode' }],
        discriminator: {
          propertyName: 'kind',
          mapping: { section: '#/components/schemas/SectionNode', text: '#/components/schemas/TextNode' }
        }
      },
      SectionNode: {
        type: 'object',
        properties: {
          kind: { const: 'section', default: 'section' },
          path: { type: 'string' },
          children: { type: 'array', items: { $ref: '#/components/schemas/DocumentNode' } }
        },
        required: ['path', 'children']
      },
      TextNode: {
        type: 'object',
        properties: { kind: { const: 'text' }, path: { type: 'string' }, label: { type: 'string' } },
        required: ['kind', 'path', 'label']
      },
      Language: { type: 'string', enum: ['de-DE', 'en-US'] },
      Category: { type: 'string', enum: ['café'], 'x-enum-varnames': ['coffee'] },
      MetadataResponse: {
        type: 'object',
        properties: { labels: { type: 'object', additionalProperties: { type: 'string' } } }
      },
      LogEvent: {
        type: 'object',
        properties: {
          event_type: { const: 'log' },
          entries: {
            type: 'array',
            items: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
          }
        },
        required: ['event_type', 'entries']
      },
      StatusEvent: {
        type: 'object',
        properties: { event_type: { const: 'status' }, status: { type: 'string' } },
        required: ['event_type', 'status']
      }
    }
  }
} as const
