const dependencyRefSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string' },
    status: { type: 'string' },
    priority: { type: 'string' }
  }
};

const subtaskSchema = {
  type: 'object',
  required: ['title'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string', minLength: 1, maxLength: 255 },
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

export const createTaskSchema = {
  description: 'Create a new task',
  tags: ['Tasks'],
  body: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 255 },
      description: { type: ['string', 'null'], maxLength: 2000 },
      status: { type: 'string', enum: ['pending', 'completed'], default: 'pending' },
      priority: { type: 'string', enum: ['low', 'medium', 'high'], default: 'medium' },
      due_date: { type: ['string', 'null'], format: 'date-time' },
      user_id: { type: 'string', format: 'uuid' },
      depends_on: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        uniqueItems: true
      },
      subtasks: {
        type: 'array',
        maxItems: 7,
        items: subtaskSchema
      }
    },
    additionalProperties: false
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
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 255 },
      description: { type: ['string', 'null'], maxLength: 2000 },
      status: { type: 'string', enum: ['pending', 'completed'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      due_date: { type: ['string', 'null'], format: 'date-time' },
      user_id: { type: 'string', format: 'uuid' },
      depends_on: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
        uniqueItems: true
      },
      subtasks: {
        type: 'array',
        maxItems: 7,
        items: subtaskSchema
      }
    },
    additionalProperties: false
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
