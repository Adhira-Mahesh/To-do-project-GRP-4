const dependencyRefSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string' },
    status: { type: 'string' },
    priority: { type: 'string' }
  }
};

const taskDataProperties = {
  id: { type: 'string', format: 'uuid' },
  user_id: { type: 'string', format: 'uuid' },
  title: { type: 'string' },
  description: { type: ['string', 'null'] },
  status: { type: 'string' },
  priority: { type: 'string' },
  due_date: { type: ['string', 'null'] },
  created_at: { type: 'string' },
  updated_at: { type: 'string' },
  user_name: { type: ['string', 'null'] },
  user_email: { type: ['string', 'null'] },
  dependencies: { type: 'array', items: dependencyRefSchema },
  dependents: { type: 'array', items: dependencyRefSchema },
  is_blocked: { type: 'boolean' }
};

export const createTaskSchema = {
  description: 'Create a new task',
  tags: ['Tasks'],
  body: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 255 },
      description: { type: ['string', 'null'], maxLength: 5000 },
      status: { type: 'string', enum: ['pending', 'completed'], default: 'pending' },
      priority: { type: 'string', enum: ['low', 'medium', 'high'], default: 'medium' },
      due_date: { type: ['string', 'null'], format: 'date-time' },
      user_id: { type: 'string', format: 'uuid' },
      depends_on: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        uniqueItems: true
      }
    },
    additionalProperties: false
  },
  response: {
    201: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: { type: 'object', properties: taskDataProperties }
      }
    }
  }
};

export const getTasksSchema = {
  description: 'Retrieve all tasks with optional filtering',
  tags: ['Tasks'],
  querystring: {
    type: 'object',
    properties: {
      scope: { type: 'string', enum: ['personal'] },
      status: { type: 'string', enum: ['pending', 'completed'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      user_id: { type: 'string', format: 'uuid' },
      search: { type: 'string', maxLength: 100 },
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
          items: { type: 'object', properties: taskDataProperties }
        }
      }
    }
  }
};

export const getTaskByIdSchema = {
  description: 'Retrieve a single task by ID',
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
        data: { type: 'object', properties: taskDataProperties }
      }
    }
  }
};

export const updateTaskSchema = {
  description: 'Update an existing task by ID',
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
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 255 },
      description: { type: ['string', 'null'], maxLength: 5000 },
      status: { type: 'string', enum: ['pending', 'completed'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      due_date: { type: ['string', 'null'], format: 'date-time' },
      user_id: { type: 'string', format: 'uuid' },
      depends_on: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        uniqueItems: true
      }
    },
    additionalProperties: false
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: { type: 'object', properties: taskDataProperties }
      }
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
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: { type: 'object', properties: taskDataProperties }
      }
    }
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
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        data: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            user_id: { type: 'string', format: 'uuid' },
            title: { type: 'string' },
            description: { type: ['string', 'null'] },
            status: { type: 'string' },
            priority: { type: 'string' }
          }
        }
      }
    }
  }
};
