const dependencyRefSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string' },
    status: { type: 'string' },
    priority: { type: 'string' }
  },
  additionalProperties: true
};

const subtaskSchema = {
  type: 'object',
  required: ['title'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
    description: { type: ['string', 'null'], maxLength: 1000 },
    status: { type: 'string', enum: ['pending', 'completed'] },
    position: { type: 'integer', minimum: 0 },
    estimated_minutes: { type: ['integer', 'null'], minimum: 1 },
    completion_criteria: { type: ['string', 'null'], maxLength: 1000 },
    resources: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', maxLength: 255 },
          type: { type: 'string', maxLength: 50 },
          url: { type: 'string', maxLength: 2000 }
        },
        additionalProperties: false
      }
    }
  },
  additionalProperties: false
};

const taskProperties = {
  title: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  description: {
    type: ['string', 'null'],
    maxLength: 5000,
    description: 'Optional detailed description of the task'
  },
  status: {
    type: 'string',
    enum: ['pending', 'completed']
  },
  priority: {
    type: 'string',
    enum: ['low', 'medium', 'high']
  },
  due_date: { type: ['string', 'null'], format: 'date-time' },
  reminder_at: {
    type: ['string', 'null'],
    format: 'date-time',
    description: 'Optional reminder timestamp in ISO 8601 format'
  },
  created_via: {
    type: 'string',
    enum: ['manual', 'voice', 'ai']
  },
  user_id: {
    type: 'string',
    format: 'uuid',
    description: 'UUID of the task owner; administrators may assign tasks'
  },
  subtasks: {
    type: 'array',
    maxItems: 7,
    items: subtaskSchema
  },
  depends_on: {
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    uniqueItems: true
  }
};

const taskResponseSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    user_id: { type: 'string', format: 'uuid' },
    title: { type: 'string' },
    description: { type: ['string', 'null'] },
    status: { type: 'string' },
    priority: { type: 'string' },
    due_date: { type: ['string', 'null'] },
    reminder_at: { type: ['string', 'null'] },
    reminder_sent_at: { type: ['string', 'null'] },
    created_via: { type: 'string' },
    created_at: { type: 'string' },
    updated_at: { type: 'string' },
    subtasks: {
      type: 'array',
      items: subtaskSchema
    },
    dependencies: {
      type: 'array',
      items: dependencyRefSchema
    },
    dependents: {
      type: 'array',
      items: dependencyRefSchema
    },
    is_blocked: { type: 'boolean' },
    isBlocked: { type: 'boolean' }
  },
  additionalProperties: true
};

export const createTaskSchema = {
  description: 'Create a new task',
  tags: ['Tasks'],
  body: {
    type: 'object',
    required: ['title'],
    properties: taskProperties,
    additionalProperties: false
  },
  response: {
    201: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: taskResponseSchema
      },
      additionalProperties: true
    }
  }
};

export const getTasksSchema = {
  description: 'Get all tasks for the authenticated user',
  tags: ['Tasks'],
  querystring: {
    type: 'object',
    properties: {
      scope: { type: 'string', enum: ['personal'] },
      status: { type: 'string', enum: ['pending', 'completed'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      user_id: { type: 'string', format: 'uuid' },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      offset: { type: 'integer', minimum: 0, default: 0 }
    },
    additionalProperties: false
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        total: { type: 'integer' },
        count: { type: 'integer' },
        data: {
          type: 'array',
          items: taskResponseSchema
        }
      },
      additionalProperties: true
    }
  }
};

export const getTaskByIdSchema = {
  description: 'Get a single task by ID',
  tags: ['Tasks'],
  params: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    },
    additionalProperties: false
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        data: taskResponseSchema
      },
      additionalProperties: true
    }
  }
};

export const updateTaskSchema = {
  description: 'Update an existing task',
  tags: ['Tasks'],
  params: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    },
    additionalProperties: false
  },
  body: {
    type: 'object',
    minProperties: 1,
    properties: taskProperties,
    additionalProperties: false
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: taskResponseSchema
      },
      additionalProperties: true
    }
  }
};

export const addDependencySchema = {
  description: 'Add a prerequisite task dependency to a task',
  tags: ['Tasks'],
  params: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    },
    additionalProperties: false
  },
  body: {
    type: 'object',
    anyOf: [
      {
        required: ['dependsOnTaskId'],
        properties: {
          dependsOnTaskId: { type: 'string', format: 'uuid' }
        },
        additionalProperties: false
      },
      {
        required: ['dependsOnTaskIds'],
        properties: {
          dependsOnTaskIds: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', format: 'uuid' },
            uniqueItems: true
          }
        },
        additionalProperties: false
      },
      {
        required: ['depends_on'],
        properties: {
          depends_on: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', format: 'uuid' },
            uniqueItems: true
          }
        },
        additionalProperties: false
      }
    ]
  },
  response: {
    201: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: taskResponseSchema
      },
      additionalProperties: true
    }
  }
};

export const removeDependencySchema = {
  description: 'Remove a prerequisite task dependency from a task',
  tags: ['Tasks'],
  params: {
    type: 'object',
    required: ['id', 'dependsOnId'],
    properties: {
      id: { type: 'string', format: 'uuid' },
      dependsOnId: { type: 'string', format: 'uuid' }
    },
    additionalProperties: false
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: taskResponseSchema
      },
      additionalProperties: true
    }
  }
};

export const updateDependenciesSchema = {
  description: 'Replace prerequisite task dependencies for a task',
  tags: ['Tasks'],
  params: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    },
    additionalProperties: false
  },
  body: {
    type: 'object',
    required: ['depends_on'],
    properties: {
      depends_on: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        uniqueItems: true
      }
    },
    additionalProperties: false
  }
};

export const deleteTaskSchema = {
  description: 'Delete a task by ID',
  tags: ['Tasks'],
  params: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    },
    additionalProperties: false
  }
};
