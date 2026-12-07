import { AiPriorityComponent } from './ai-priority.component';
import { SmartTaskBar } from './components/smart-task-bar/smart-task-bar';
import { AiAssistantComponent } from './components/ai-assistant/ai-assistant';
import { Component, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import {
  AdminService,
  AdminOverview,
  AdminUser,
  AdminTask
} from './services/admin.service';

import {
  TaskService,
  Task,
  TaskSubtask,
  TaskStatus,
  TaskPriority
} from './services/task.service';

import { AuthService } from './services/auth.service';

import {
  AiService,
  AiBreakdown,
  AiProvider
} from './services/ai.service';

export interface DueNotice {
  total: number;
  overdueCount: number;
  dueTodayCount: number;
  titles: string[];
  dueIds: string[];
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, AiPriorityComponent, SmartTaskBar, AiAssistantComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    '[class.dark-theme]': 'isDarkMode()'
  }
})
export class App implements OnInit {

  // AUTHENTICATION
  loginEmail = '';
  loginPassword = '';

  authMode = signal<'login' | 'register'>('login');
  isAdminLogin = signal(false);
  registerName = '';
  registerEmail = '';
  registerPassword = '';
  confirmPassword = '';

  isAuthenticating = signal(false);
  isCheckingSession = signal(true);
  authError = signal('');

  // APPLICATION NAVIGATION
  activeView = signal<'dashboard' | 'tasks' | 'admin' | 'ai'>('dashboard');

  // TASK DATA AND UI STATE
  tasks = signal<Task[]>([]);
  isDarkMode = signal<boolean>(false);
  filterStatus = signal<'all' | TaskStatus>('all');
  filterPriority = signal<'all' | TaskPriority>('all');
  filterReadiness = signal<'all' | 'ready' | 'blocked'>('all');
  dueOnlyFilter = signal(false);
  dueTaskIds = signal<string[]>([]);
  searchQuery = signal('');

  isModalOpen = signal(false);

  // TASK DETAILS POPUP
  selectedTask = signal<Task | null>(null);
  isTaskDetailsOpen = signal(false);
  isUpdatingSubtask = signal(false);

  editingTaskId = signal<string | null>(null);
  selectedDependsOn = signal<string[]>([]);
  isLoading = signal(false);
  isSaving = signal(false);
  errorMessage = signal('');

  // AI TASK BREAKDOWN
  isAiLoading = signal(false);
  aiError = signal('');
  aiBreakdown = signal<AiBreakdown | null>(null);

  // SELECTED AI PROVIDER
  selectedAiProvider = signal<AiProvider>('gemini');

  // PROVIDER THAT GENERATED THE CURRENT RESULT
  aiResultProvider = signal<AiProvider | null>(null);

  // DUE TASK NOTIFICATION
  dueNotice = signal<DueNotice | null>(null);

  // ADMIN DASHBOARD STATE
  adminOverview = signal<AdminOverview | null>(null);
  adminUsers = signal<AdminUser[]>([]);
  adminTasks = signal<AdminTask[]>([]);
  isAdminLoading = signal(false);
  adminError = signal('');

  // ADMIN USER-WISE TASK VIEW
  selectedAdminUserId = signal<string | null>(null);

  adminUserSummaries = computed(() =>
    this.adminUsers().map(user => {
      const userTasks = this.adminTasks().filter(
        task => task.user_id === user.id
      );

      return {
        ...user,
        totalTasks: userTasks.length,
        completedTasks: userTasks.filter(
          task => task.status === 'completed'
        ).length,
        pendingTasks: userTasks.filter(
          task => task.status === 'pending'
        ).length
      };
    })
  );

  selectedAdminUserTasks = computed(() => {
    const userId = this.selectedAdminUserId();

    if (!userId) return [];

    return this.adminTasks().filter(
      task => task.user_id === userId
    );
  });

  selectedAdminUser = computed(() =>
    this.adminUsers().find(
      user => user.id === this.selectedAdminUserId()
    ) ?? null
  );

  // TASK FORM
  taskForm: Task = this.createEmptyTask();

  availableDependencyOptions = computed(() => {
    const currentId = this.editingTaskId();
    const allTasks = this.tasks();
    if (!currentId) return allTasks.filter(t => !!t.id);

    const downstreamMap = new Map<string, string[]>();
    for (const t of allTasks) {
      if (!t.id) continue;
      for (const dep of t.dependencies || []) {
        if (!downstreamMap.has(dep.id)) downstreamMap.set(dep.id, []);
        downstreamMap.get(dep.id)!.push(t.id);
      }
    }

    const excluded = new Set<string>([currentId]);
    const stack = [currentId];
    while (stack.length > 0) {
      const node = stack.pop()!;
      for (const childId of downstreamMap.get(node) || []) {
        if (!excluded.has(childId)) {
          excluded.add(childId);
          stack.push(childId);
        }
      }
    }
    return allTasks.filter(t => !!t.id && !excluded.has(t.id));
  });

  // USER DASHBOARD STATISTICS
  totalTasks = computed(() => this.tasks().length);

  pendingTasks = computed(
    () => this.tasks().filter(task => task.status === 'pending').length
  );

  completedTasks = computed(
    () => this.tasks().filter(task => task.status === 'completed').length
  );

  highPriorityTasks = computed(
    () => this.tasks().filter(task => task.priority === 'high').length
  );

  completionRate = computed(() => {
    const total = this.totalTasks();

    return total === 0
      ? 0
      : Math.round((this.completedTasks() / total) * 100);
  });

  // SEARCH AND FILTER TASKS
  filteredTasks = computed(() => {
    const status = this.filterStatus();
    const priority = this.filterPriority();
    const readiness = this.filterReadiness();
    const onlyDue = this.dueOnlyFilter();
    const dueIds = this.dueTaskIds();
    const query = this.searchQuery().trim().toLowerCase();

    return this.tasks().filter(task => {
      const matchesStatus =
        status === 'all' || task.status === status;

      const matchesPriority =
        priority === 'all' || task.priority === priority;

      const matchesDue =
        !onlyDue || (!!task.id && dueIds.includes(task.id));

      const matchesSearch =
        !query ||
        task.title.toLowerCase().includes(query) ||
        (task.description || '').toLowerCase().includes(query);

      const blocked = this.isTaskBlocked(task);
      const matchesReadiness = readiness === 'all' || (readiness === 'blocked' && blocked) || (readiness === 'ready' && !blocked && task.status === 'pending');
      return matchesStatus && matchesPriority && matchesReadiness && matchesDue && matchesSearch;
    });
  });

  constructor(
    public authService: AuthService,
    private taskService: TaskService,
    private adminService: AdminService,
    private aiService: AiService
  ) { }

  // INITIALIZE APPLICATION
  ngOnInit(): void {
    const savedTheme = localStorage.getItem('theme');
    this.isDarkMode.set(savedTheme === 'dark');

    if (!this.authService.getToken()) {
      this.isCheckingSession.set(false);
      return;
    }

    this.authService.getCurrentUser().subscribe({
      next: () => {
        this.isCheckingSession.set(false);
        this.loadTasks();
        this.checkDueTasks();
      },
      error: () => {
        this.authService.logout();
        this.isCheckingSession.set(false);
      }
    });
  }

  isTaskBlocked(task: Task): boolean {
    if (task.status === 'completed') return false;
    if (typeof task.is_blocked === 'boolean') return task.is_blocked;
    return (task.dependencies || []).some(dep => dep.status !== 'completed');
  }

  incompleteDependencies(task: Task) {
    return (task.dependencies || []).filter(dep => dep.status !== 'completed');
  }

  isDependencySelected(taskId: string): boolean {
    return this.selectedDependsOn().includes(taskId);
  }

  toggleDependencySelection(taskId: string): void {
    this.selectedDependsOn.update(current =>
      current.includes(taskId)
        ? current.filter(id => id !== taskId)
        : [...current, taskId]
    );
  }

  removePrerequisite(task: Task, prereqId: string, event: Event): void {
    event.stopPropagation();
    if (!task.id) return;
    const remainingIds = (task.dependencies || [])
      .map(d => d.id)
      .filter(id => id !== prereqId);

    this.taskService.updateDependencies(task.id, remainingIds).subscribe({
      next: () => this.loadTasks(),
      error: (err: any) => this.errorMessage.set(err?.error?.message || 'Failed to remove dependency.')
    });
  }

  removeDependent(blockerTask: Task, dependentId: string, event: Event): void {
    event.stopPropagation();
    if (!blockerTask.id) return;
    const childTask = this.tasks().find(t => t.id === dependentId);
    const remainingIds = (childTask?.dependencies || [])
      .map(d => d.id)
      .filter(id => id !== blockerTask.id);

    this.taskService.updateDependencies(dependentId, remainingIds).subscribe({
      next: () => this.loadTasks(),
      error: (err: any) => this.errorMessage.set(err?.error?.message || 'Failed to remove dependency.')
    });
  }

  // THEME
  toggleTheme(): void {
    const nextMode = !this.isDarkMode();

    this.isDarkMode.set(nextMode);
    localStorage.setItem('theme', nextMode ? 'dark' : 'light');
    document.body.classList.toggle('dark', nextMode);
  }

  // LOGIN
  login(): void {
    if (!this.loginEmail.trim() || !this.loginPassword) {
      this.authError.set('Please enter your email and password.');
      return;
    }

    this.authError.set('');
    this.isAuthenticating.set(true);

    this.authService.login(
      this.loginEmail.trim(),
      this.loginPassword
    ).subscribe({
      next: response => {
        this.isAuthenticating.set(false);
        this.loginPassword = '';

        const expectedRole = this.isAdminLogin() ? 'admin' : 'user';

        if (response.user.role !== expectedRole) {
          this.authService.logout();
          this.authError.set(
            this.isAdminLogin()
              ? 'Access denied. Admin account required.'
              : 'Please use Admin Login for an administrator account.'
          );
          return;
        }

        if (expectedRole === 'admin') {
          this.activeView.set('admin');
          this.loadAdminDashboard();
        } else {
          this.activeView.set('dashboard');
          this.loadTasks();
          this.checkDueTasks();
        }
      },
      error: error => {
        this.isAuthenticating.set(false);
        this.authError.set(
          error.error?.message || 'Login failed. Please try again.'
        );
      }
    });
  }

  // SWITCH BETWEEN USER AND ADMIN LOGIN
switchLoginType(isAdmin: boolean): void {
  this.isAdminLogin.set(isAdmin);
  this.authMode.set('login');
  this.authError.set('');
  this.loginPassword = '';
}

  // DUE TASK NOTIFICATION
  private checkDueTasks(): void {
  this.taskService.getDueTasks().subscribe({
    next: res => {
      if (!res.total) {
        this.dueNotice.set(null);
        this.dueTaskIds.set([]);
        return;
      }

      const ids = res.data.map(task => task.id);

      this.dueTaskIds.set(ids);

      this.dueNotice.set({
        total: res.total,
        overdueCount: res.overdueCount,
        dueTodayCount: res.dueTodayCount,
        titles: res.data.slice(0, 3).map(task => task.title),
        dueIds: ids
      });
    },
    error: () => {
      this.dueNotice.set(null);
      this.dueTaskIds.set([]);
    }
  });
}

dismissDueNotice(): void {
  this.dueNotice.set(null);
}

viewDueTasks(): void {
  const notice = this.dueNotice();

  if(notice?.dueIds?.length) {
    this.dueTaskIds.set(notice.dueIds);
    this.dueOnlyFilter.set(true);
  }

    this.filterStatus.set('pending');
  this.activeView.set('tasks');
  this.dismissDueNotice();
}

clearDueFilter(): void {
  this.dueOnlyFilter.set(false);
}

// SWITCH AUTHENTICATION MODE
switchAuthMode(mode: 'login' | 'register'): void {
  this.authMode.set(mode);
  this.authError.set('');
}

// REGISTER
register(): void {
  const name = this.registerName.trim();
  const email = this.registerEmail.trim();

  if(
      !name ||
  !email ||
  !this.registerPassword ||
  !this.confirmPassword
    ) {
  this.authError.set('Please complete all fields.');
  return;
}

if (this.registerPassword.length < 8) {
  this.authError.set('Password must be at least 8 characters.');
  return;
}

if (this.registerPassword !== this.confirmPassword) {
  this.authError.set('Passwords do not match.');
  return;
}

this.authError.set('');
this.isAuthenticating.set(true);

this.authService.register(
  name,
  email,
  this.registerPassword
).subscribe({
  next: () => {
    this.isAuthenticating.set(false);

    this.registerName = '';
    this.registerEmail = '';
    this.registerPassword = '';
    this.confirmPassword = '';

    this.activeView.set('dashboard');
    this.dueNotice.set(null);
    this.dueTaskIds.set([]);
    this.dueOnlyFilter.set(false);

    this.loadTasks();
  },
  error: error => {
    this.isAuthenticating.set(false);
    this.authError.set(
      error.error?.message || 'Registration failed. Please try again.'
    );
  }
});
  }

// LOGOUT
logout(): void {
  this.authService.logout();
  this.isAdminLogin.set(false);
  this.tasks.set([]);
  this.activeView.set('dashboard');
  this.dueOnlyFilter.set(false);
  this.dueTaskIds.set([]);

  this.adminOverview.set(null);
  this.adminUsers.set([]);
  this.adminTasks.set([]);
  this.adminError.set('');
  this.selectedAdminUserId.set(null);

  this.dueNotice.set(null);

  this.selectedTask.set(null);
  this.isTaskDetailsOpen.set(false);
  this.isModalOpen.set(false);

  this.errorMessage.set('');
  this.authError.set('');

  this.loginEmail = '';
  this.loginPassword = '';

  this.registerName = '';
  this.registerEmail = '';
  this.registerPassword = '';
  this.confirmPassword = '';

  this.authMode.set('login');

  this.aiBreakdown.set(null);
  this.aiResultProvider.set(null);
  this.aiError.set('');
  this.selectedAiProvider.set('gemini');
}

  // CREATE EMPTY TASK
  private createEmptyTask(): Task {
  return {
    title: '',
    description: '',
    status: 'pending',
    priority: 'medium',
    due_date: null,
    user_id: undefined,
    subtasks: []
  };
}

// NAVIGATION
switchView(view: 'dashboard' | 'tasks' | 'admin' | 'ai'): void {
  if(
    view === 'admin' &&
  this.authService.currentUser()?.role !== 'admin'
    ) {
  this.activeView.set('dashboard');
  return;
}

this.activeView.set(view);

if (view === 'admin') {
  this.loadAdminDashboard();
}
  }

openTaskList(): void {
  this.activeView.set('tasks');
  this.filterStatus.set('all');
  this.dueOnlyFilter.set(false);
}

// VIEW A SPECIFIC USER'S TASKS
viewUserTasks(userId: string): void {
  this.selectedAdminUserId.set(userId);
}

clearSelectedUser(): void {
  this.selectedAdminUserId.set(null);
}

// LOAD PERSONAL TASKS
onSmartTasksChanged(): void {
  this.loadTasks();
  this.checkDueTasks();
}

loadTasks(): void {
  this.isLoading.set(true);
  this.errorMessage.set('');

  this.taskService.getTasks('personal').subscribe({
    next: data => {
      this.tasks.set(data);
      this.isLoading.set(false);

      // Refresh the open details view if its task was reloaded.
      this.selectedTask.update(current => {
        if (!current?.id) return current;

        return data.find(task => task.id === current.id) ?? current;
      });
    },
    error: error => {
      this.errorMessage.set(
        error.error?.message ||
        'Unable to load tasks. Please check the backend connection.'
      );

      this.isLoading.set(false);
    }
  });
}

// LOAD ADMIN DASHBOARD
loadAdminDashboard(): void {
  if(this.authService.currentUser()?.role !== 'admin') {
  this.activeView.set('dashboard');
  return;
}

this.isAdminLoading.set(true);
this.adminError.set('');

let completedRequests = 0;

const finishRequest = () => {
  completedRequests++;

  if (completedRequests === 3) {
    this.isAdminLoading.set(false);
  }
};

this.adminService.getOverview().subscribe({
  next: response => {
    this.adminOverview.set(response.data);
    finishRequest();
  },
  error: error => {
    this.adminError.set(
      error.error?.message || 'Unable to load admin statistics.'
    );
    finishRequest();
  }
});

this.adminService.getUsers().subscribe({
  next: response => {
    this.adminUsers.set(response.data);
    finishRequest();
  },
  error: error => {
    this.adminError.set(
      error.error?.message || 'Unable to load users.'
    );
    finishRequest();
  }
});

this.adminService.getTasks().subscribe({
  next: response => {
    this.adminTasks.set(response.data);
    finishRequest();
  },
  error: error => {
    this.adminError.set(
      error.error?.message || 'Unable to load all tasks.'
    );
    finishRequest();
  }
});
  }

// ACTIVATE / DEACTIVATE USER
toggleUserStatus(user: AdminUser): void {
  if(
    user.role === 'admin' ||
      user.id === this.authService.currentUser()?.id
    ) {
  return;
}

const newStatus = !user.is_active;

this.adminError.set('');

this.adminService.updateUserStatus(
  user.id,
  newStatus
).subscribe({
  next: response => {
    this.adminUsers.update(users =>
      users.map(item =>
        item.id === user.id ? response.data : item
      )
    );
  },
  error: error => {
    this.adminError.set(
      error.error?.message || 'Unable to update user status.'
    );
  }
});
  }

// OPEN CREATE TASK MODAL
openCreateModal(): void {
  this.resetForm();

  if(this.authService.currentUser()?.role === 'admin') {
  this.adminService.getUsers().subscribe({
    next: response => {
      this.adminUsers.set(response.data);
    },
    error: error => {
      this.errorMessage.set(
        error.error?.message || 'Unable to load users for task assignment.'
      );
    }
  });
}

this.isModalOpen.set(true);
  }

// CHANGE AI PROVIDER
setAiProvider(provider: AiProvider): void {
  this.selectedAiProvider.set(provider);
  this.aiBreakdown.set(null);
  this.aiResultProvider.set(null);
  this.aiError.set('');
}

// GENERATE AI TASK BREAKDOWN
breakDownTaskWithAi(): void {
  const title = this.taskForm.title.trim();

  if(!title) {
    this.aiError.set('Please enter a task title first.');
    return;
  }

    // Capture the provider used for this particular request.
    const provider = this.selectedAiProvider();

  this.isAiLoading.set(true);
  this.aiError.set('');
  this.aiBreakdown.set(null);
  this.aiResultProvider.set(null);

  this.aiService.breakdownTask(
    {
      title,
      description: this.taskForm.description?.trim() || ''
    },
    provider
  ).subscribe({
    next: result => {
      this.aiBreakdown.set(result);

      if (result.status === 'READY') {
        const subtasks: TaskSubtask[] = result.subtasks.map(
          (subtask, index) => ({
            title: subtask.title,
            description: subtask.description || null,
            status: 'pending',
            position: index,
            estimated_minutes: subtask.estimatedMinutes,
            completion_criteria: subtask.completionCriteria || null,
            resources: subtask.resources ?? []
          })
        );

        this.taskForm = {
          ...this.taskForm,
          subtasks
        };

        // Record the provider only for a successfully generated result.
        this.aiResultProvider.set(provider);
      }

      this.isAiLoading.set(false);
    },
    error: error => {
      this.isAiLoading.set(false);

      this.aiError.set(
        error.error?.message ||
        'Unable to generate task breakdown. Please try again.'
      );
    }
  });
}

// CREATE OR UPDATE TASK
onSubmit(): void {
  if(!this.taskForm.title.trim()) {
  this.errorMessage.set('Please enter a task title.');
  return;
}

this.errorMessage.set('');
this.isSaving.set(true);

const payload: Partial<Task> = {
  title: this.taskForm.title.trim(),
  description: this.taskForm.description?.trim() || null,
  status: this.taskForm.status,
  priority: this.taskForm.priority,
  due_date: this.taskForm.due_date
    ? `${this.taskForm.due_date.slice(0, 10)}T00:00:00.000Z`
    : null,
  subtasks: this.taskForm.subtasks ?? [],
      depends_on: this.selectedDependsOn(),
  ...(this.authService.currentUser()?.role === 'admin'
    ? {
      user_id:
        this.taskForm.user_id ||
        this.authService.currentUser()?.id
    }
    : {})
};

const editId = this.editingTaskId();

if (editId) {
  this.taskService.updateTask(editId, payload).subscribe({
    next: () => {
      this.loadTasks();
      this.checkDueTasks();

      if (this.authService.currentUser()?.role === 'admin') {
        this.loadAdminDashboard();
      }

      this.isSaving.set(false);
      this.closeModal();
    },
    error: error => {
      this.isSaving.set(false);
      this.errorMessage.set(
        error.error?.message || 'Unable to update task.'
      );
    }
  });
} else {
  this.taskService.createTask(payload).subscribe({
    next: () => {
      this.loadTasks();
      this.checkDueTasks();

      if (this.authService.currentUser()?.role === 'admin') {
        this.loadAdminDashboard();
      }

      this.isSaving.set(false);
      this.closeModal();
    },
    error: error => {
      this.isSaving.set(false);
      this.errorMessage.set(
        error.error?.message || 'Unable to create task.'
      );
    }
  });
}
  }

// OPEN TASK DETAILS
openTaskDetails(task: Task): void {
  this.selectedTask.set(task);
  this.isTaskDetailsOpen.set(true);
}




// CLOSE TASK DETAILS
closeTaskDetails(): void {
  this.isTaskDetailsOpen.set(false);
  this.selectedTask.set(null);
}

// EDIT TASK FROM DETAILS POPUP
editTaskFromDetails(): void {
  const task = this.selectedTask();

  if(!task) {
    return;
  }

    this.closeTaskDetails();
  this.editTask(task);
}


// COUNT COMPLETED SUBTASKS
getCompletedSubtaskCount(task: Task): number {
  return (task.subtasks ?? []).filter(
    subtask => subtask.status === 'completed'
  ).length;
}

// CALCULATE SUBTASK PROGRESS
getSubtaskProgress(task: Task): number {
  const subtasks = task.subtasks ?? [];

  if (subtasks.length === 0) return 0;

  return Math.round(
    (this.getCompletedSubtaskCount(task) / subtasks.length) * 100
  );
}

  // UPDATE TASK IN ALL VISIBLE STATE
  private updateTaskInView(updatedTask: Task): void {
  this.tasks.update(tasks =>
    tasks.map(item =>
      item.id === updatedTask.id ? updatedTask : item
    )
  );

  this.selectedTask.update(current =>
    current?.id === updatedTask.id ? updatedTask : current
  );
}

// TOGGLE SUBTASK STATUS
// Updates the UI immediately and persists the change.
toggleSubtask(task: Task, subtask: TaskSubtask): void {
  if(!task.id || this.isUpdatingSubtask()) return;

  const currentSubtasks = task.subtasks ?? [];

  const subtaskIndex = currentSubtasks.findIndex(item =>
    subtask.id
      ? item.id === subtask.id
      : item.position === subtask.position
  );

  if(subtaskIndex === -1) return;

const previousTask: Task = {
  ...task,
  subtasks: currentSubtasks.map(item => ({ ...item }))
};

const updatedSubtasks = currentSubtasks.map((item, index) =>
  index === subtaskIndex
    ? {
      ...item,
      status: item.status === 'completed'
        ? 'pending' as const
        : 'completed' as const
    }
    : { ...item }
);

const allCompleted =
  updatedSubtasks.length > 0 &&
  updatedSubtasks.every(item => item.status === 'completed');

const updatedStatus: TaskStatus =
  allCompleted ? 'completed' : 'pending';

const optimisticTask: Task = {
  ...task,
  subtasks: updatedSubtasks,
  status: updatedStatus
};

// Update dashboard, task list and details immediately.
this.updateTaskInView(optimisticTask);

this.isUpdatingSubtask.set(true);
this.errorMessage.set('');

this.taskService.updateTask(task.id, {
  subtasks: updatedSubtasks,
  status: updatedStatus
}).subscribe({
  next: updatedTask => {
    // Preserve locally updated subtasks if the API
    // response does not include the subtasks property.
    const savedTask: Task = {
      ...optimisticTask,
      ...updatedTask,
      subtasks: updatedTask.subtasks ?? updatedSubtasks
    };

    this.updateTaskInView(savedTask);

    this.isUpdatingSubtask.set(false);
    this.checkDueTasks();
  },
  error: error => {
    // Restore the previous state if saving fails.
    this.updateTaskInView(previousTask);

    this.isUpdatingSubtask.set(false);

    this.errorMessage.set(
      error.error?.message ||
      'Unable to save subtask status. Please try again.'
    );
  }
});
  }

// EDIT TASK
editTask(task: Task): void {
  this.isAiLoading.set(false);
  this.aiError.set('');
  this.aiBreakdown.set(null);
  this.aiResultProvider.set(null);

  this.selectedAiProvider.set('gemini');
  this.editingTaskId.set(task.id ?? null);
    this.selectedDependsOn.set((task.dependencies || []).map(d => d.id));

  this.taskForm = {
    ...task,
    subtasks: (task.subtasks ?? []).map(subtask => ({
      ...subtask,
      resources: subtask.resources ?? []
    })),
    due_date: task.due_date
      ? task.due_date.slice(0, 10)
      : null
  };

  this.errorMessage.set('');
  this.isModalOpen.set(true);
}

// TOGGLE TASK STATUS
toggleStatus(task: Task): void {
  if(!task.id) return;

  const updatedStatus: TaskStatus =
  task.status === 'pending' ? 'completed' : 'pending';

  const previousTask: Task = { ...task };

  const optimisticTask: Task = {
    ...task,
    status: updatedStatus
  };

  this.updateTaskInView(optimisticTask);

  this.taskService.updateTask(task.id, {
    status: updatedStatus
  }).subscribe({
    next: updated => {
      const savedTask: Task = {
        ...optimisticTask,
        ...updated,
        subtasks: updated.subtasks ?? optimisticTask.subtasks ?? []
      };

      this.updateTaskInView(savedTask);
      this.checkDueTasks();
    },
    error: error => {
      this.updateTaskInView(previousTask);

      this.errorMessage.set(
        error.error?.message || 'Unable to update task status.'
      );
    }
  });
}

// DELETE TASK
deleteTask(id ?: string): void {
  if(!id) return;

  this.taskService.deleteTask(id).subscribe({
    next: () => {
      this.loadTasks();
      this.checkDueTasks();

      this.adminTasks.update(list =>
        list.filter(task => task.id !== id)
      );

      if (this.authService.currentUser()?.role === 'admin') {
        this.loadAdminDashboard();
      }

      if (this.editingTaskId() === id) {
        this.closeModal();
      }

      if (this.selectedTask()?.id === id) {
        this.closeTaskDetails();
      }
    },
    error: error => {
      this.errorMessage.set(
        error.error?.message || 'Unable to delete task.'
      );
    }
  });
}

// CLOSE MODAL
closeModal(): void {
  this.isModalOpen.set(false);
  this.resetForm();
}

// RESET TASK FORM
resetForm(): void {
  this.editingTaskId.set(null);
  this.taskForm = this.createEmptyTask();
  this.errorMessage.set('');

  this.isAiLoading.set(false);
  this.aiError.set('');
  this.aiBreakdown.set(null);
  this.aiResultProvider.set(null);

  this.selectedAiProvider.set('gemini');
}
}