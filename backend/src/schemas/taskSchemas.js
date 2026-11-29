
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

// Schema for POST /api/tasks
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
      subtasks: {
        type: 'array',
        maxItems: 7,
        items: subtaskSchema
      }
    },
    additionalProperties: false
  }
};

// Schema for GET /api/tasks
export const getTasksSchema = {
  description: 'Retrieve all tasks with optional filtering',
  tags: ['Tasks'],
  querystring: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['pending', 'completed'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      user_id: { type: 'string', format: 'uuid' },
      search: { type: 'string', maxLength: 100 },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
      offset: { type: 'integer', minimum: 0, default: 0 }
    },
    additionalProperties: false
  }
};

// Schema for GET /api/tasks/:id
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
  }
};

// Schema for PUT /api/tasks/:id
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
      subtasks: {
        type: 'array',
        maxItems: 7,
        items: subtaskSchema
      }
    },
    additionalProperties: false
  }
};

// Schema for DELETE /api/tasks/:id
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
