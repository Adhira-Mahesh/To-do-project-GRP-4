import { AiAssistantComponent } from './components/ai-assistant/ai-assistant';
import { Component, OnDestroy, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { AiPriorityComponent } from './ai-priority.component';
import { SmartTaskBar } from './components/smart-task-bar/smart-task-bar';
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
import { VoiceService, ReminderNotification } from './services/voice.service';
import { VoiceAssistantComponent } from './voice-assistant/voice-assistant';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterOutlet, RouterLink, VoiceAssistantComponent, AiPriorityComponent, SmartTaskBar, AiAssistantComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss',
    host: {
    '[class.dark-theme]': 'isDarkMode()'
  }
})
export class App implements OnInit, OnDestroy {

  // AUTHENTICATION
  loginEmail = '';
  loginPassword = '';

  authMode = signal<'login' | 'register'>('login');
  registerName = '';
  registerEmail = '';
  registerPassword = '';
  confirmPassword = '';

  isAuthenticating = signal(false);
  isCheckingSession = signal(true);
  authError = signal('');

  // APPLICATION NAVIGATION
  activeView = signal<'dashboard' | 'tasks' | 'admin' | 'ai'>('dashboard');
  isAdminLoginRoute = signal(false);
  isAdminLogin = signal(false);
  private routerSub?: Subscription;
  // TASK DATA AND UI STATE
  tasks = signal<Task[]>([]);
  isDarkMode = signal<boolean>(false);
  filterStatus = signal<'all' | TaskStatus>('all');
  filterPriority = signal<'all' | TaskPriority>('all');
  filterReadiness = signal<'all' | 'ready' | 'blocked'>('all');
  dueOnlyFilter = signal(false);
  dueTaskIds = signal<string[]>([]);
  selectedTask = signal<Task | null>(null);
  isTaskDetailsOpen = signal(false);
  isUpdatingSubtask = signal(false);
  selectedDependsOn = signal<string[]>([]);
  searchQuery = signal('');

  isModalOpen = signal(false);
  editingTaskId = signal<string | null>(null);
  isLoading = signal(false);
  isSaving = signal(false);
  errorMessage = signal('');
  isAiLoading = signal(false);
  aiError = signal('');
  aiBreakdown = signal<AiBreakdown | null>(null);
  selectedAiProvider = signal<AiProvider>('gemini');
  aiResultProvider = signal<AiProvider | null>(null);
  dueNotice = signal<DueNotice | null>(null);

  // VOICE AI & REMINDER NOTIFICATIONS STATE
  isVoiceAssistantOpen = signal(false);
  isNotificationOpen = signal(false);
  notifications = signal<ReminderNotification[]>([]);
  upcomingReminders = signal<Task[]>([]);
  unreadNotificationCount = signal(0);
  isModalVoiceListening = signal(false);
  modalVoiceError = signal('');
  taskModalDueTime = '';
  taskModalReminder = '';
  taskModalCreatedVia: 'manual' | 'voice' | 'ai' = 'manual';
  private notificationTimer?: ReturnType<typeof setInterval>;
  private modalRecognition: any = null;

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

    for (const task of allTasks) {
      if (!task.id) continue;

      for (const dependency of task.dependencies || []) {
        if (!downstreamMap.has(dependency.id)) {
          downstreamMap.set(dependency.id, []);
        }
        downstreamMap.get(dependency.id)!.push(task.id);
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

    return allTasks.filter(task => !!task.id && !excluded.has(task.id));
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
      const matchesReadiness =
        readiness === 'all' ||
        (readiness === 'blocked' && blocked) ||
        (readiness === 'ready' && !blocked && task.status === 'pending');

      return matchesStatus && matchesPriority &&
        matchesReadiness && matchesDue && matchesSearch;
    });
  });
  // SERVICES
  constructor(
    public authService: AuthService,
    private taskService: TaskService,
    private adminService: AdminService,
    private voiceService: VoiceService,
    private router: Router,
    private aiService: AiService
  ) { }

  private isAdminLoginUrl(url: string): boolean {
    return url.split('?')[0].split('#')[0] === '/admin/login';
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
      .map(dependency => dependency.id)
      .filter(id => id !== prereqId);

    this.taskService.updateDependencies(task.id, remainingIds).subscribe({
      next: () => this.loadTasks(),
      error: (err: any) => this.errorMessage.set(
        err?.error?.message || 'Failed to remove dependency.'
      )
    });
  }

  removeDependent(blockerTask: Task, dependentId: string, event: Event): void {
    event.stopPropagation();
    if (!blockerTask.id) return;

    const childTask = this.tasks().find(task => task.id === dependentId);
    const remainingIds = (childTask?.dependencies || [])
      .map(dependency => dependency.id)
      .filter(id => id !== blockerTask.id);

    this.taskService.updateDependencies(dependentId, remainingIds).subscribe({
      next: () => this.loadTasks(),
      error: (err: any) => this.errorMessage.set(
        err?.error?.message || 'Failed to remove dependency.'
      )
    });
  }
  // INITIALIZE APPLICATION
  ngOnInit(): void {
    const savedTheme = localStorage.getItem('theme');
    this.isDarkMode.set(savedTheme === 'dark');

    this.isAdminLoginRoute.set(this.isAdminLoginUrl(this.router.url));
    this.isAdminLogin.set(this.isAdminLoginRoute());
    this.routerSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(event => {
        const isAdminLogin = this.isAdminLoginUrl(event.urlAfterRedirects);
        this.isAdminLoginRoute.set(isAdminLogin);
        this.isAdminLogin.set(isAdminLogin);

        const user = this.authService.currentUser();
        if (!isAdminLogin && user) {
          const navState = (this.router.lastSuccessfulNavigation?.extras?.state ?? history.state) as { openAdmin?: boolean } | null;
          if (navState?.openAdmin && user.role === 'admin') {
            this.switchView('admin');
            this.loadTasks();
            this.loadNotifications();
          } else if (this.tasks().length === 0 && !this.isLoading()) {
            this.loadTasks();
            this.loadNotifications();
          }
        }
      });

    this.notificationTimer = setInterval(() => {
      if (this.authService.currentUser()) {
        this.loadNotifications();
      }
    }, 30000);

    if (!this.authService.getToken()) {
      this.isCheckingSession.set(false);
      return;
    }

    this.authService.getCurrentUser().subscribe({
      next: response => {
        this.isCheckingSession.set(false);
        this.loadNotifications();
        if (this.isAdminLoginRoute() && response.user.role === 'admin') {
          this.switchView('admin');
          this.loadTasks();
          this.router.navigate(['/']);
          return;
        }
        if (!this.isAdminLoginRoute()) {
          this.loadTasks();
        }
      },
      error: () => {
        this.authService.logout();
        this.isCheckingSession.set(false);
      }
    });
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    if (this.notificationTimer) {
      clearInterval(this.notificationTimer);
    }
    this.modalRecognition?.stop?.();
  }
  toggleTheme(): void {
    const nextMode = !this.isDarkMode();
    this.isDarkMode.set(nextMode);
    localStorage.setItem('theme', nextMode ? 'dark' : 'light');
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

        this.loadNotifications();
      },
      error: error => {
        this.isAuthenticating.set(false);
        this.authError.set(
          error.error?.message || 'Login failed. Please try again.'
        );
      }
    });
  }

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

    if (notice?.dueIds?.length) {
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

    if (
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
        this.loadTasks();
        this.loadNotifications();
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
    const wasAdminView = this.activeView() === 'admin';
    this.authService.logout();

    this.isAdminLogin.set(false);
    this.tasks.set([]);
    this.notifications.set([]);
    this.upcomingReminders.set([]);
    this.unreadNotificationCount.set(0);
    this.isNotificationOpen.set(false);
    this.isVoiceAssistantOpen.set(false);
    this.activeView.set('dashboard');

    this.dueOnlyFilter.set(false);
    this.dueTaskIds.set([]);
    this.dueNotice.set(null);

    this.selectedTask.set(null);
    this.isTaskDetailsOpen.set(false);
    this.isModalOpen.set(false);
    this.selectedDependsOn.set([]);
    this.isUpdatingSubtask.set(false);

    this.adminOverview.set(null);
    this.adminUsers.set([]);
    this.adminTasks.set([]);
    this.adminError.set('');
    this.selectedAdminUserId.set(null);

    this.aiBreakdown.set(null);
    this.aiResultProvider.set(null);
    this.aiError.set('');
    this.isAiLoading.set(false);
    this.selectedAiProvider.set('gemini');

    this.errorMessage.set('');
    this.authError.set('');

    this.loginEmail = '';
    this.loginPassword = '';
    this.registerName = '';
    this.registerEmail = '';
    this.registerPassword = '';
    this.confirmPassword = '';

    this.authMode.set('login');

    if (wasAdminView) {
      this.router.navigate(['/admin/login']);
    }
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
    if (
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

  // RETURN TO ALL USERS
  clearSelectedUser(): void {
    this.selectedAdminUserId.set(null);
  }
  // LOAD USER TASKS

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

        const selectedId = this.selectedTask()?.id;
        if (selectedId) {
          this.selectedTask.set(data.find(task => task.id === selectedId) ?? null);
        }

        this.isLoading.set(false);
        this.checkDueTasks();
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
    if (this.authService.currentUser()?.role !== 'admin'
    ) {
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

    // Load statistics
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

    // Load users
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

    // Load all tasks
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
    if (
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

    if (this.authService.currentUser()?.role === 'admin') {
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
    if (!this.taskForm.title.trim()) {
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
        ? `${this.taskForm.due_date.slice(0, 10)}T${this.taskModalDueTime || '00:00'}:00.000Z`
        : null,
      reminder_at: this.taskModalReminder
        ? new Date(this.taskModalReminder).toISOString()
        : null,
      created_via: this.taskModalCreatedVia,
      subtasks: this.taskForm.subtasks ?? [],
      depends_on: this.selectedDependsOn(),
      ...(this.authService.currentUser()?.role === 'admin'
        ? { user_id: this.taskForm.user_id || this.authService.currentUser()?.id }
        : {})
    };

    const editId = this.editingTaskId();

    if (editId) {
      this.taskService.updateTask(editId, payload).subscribe({
        next: updated => {
          this.loadTasks();
          this.loadNotifications();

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
        next: created => {
          this.loadTasks();
          this.loadNotifications();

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
    this.selectedDependsOn.set((task.dependencies || []).map(dependency => dependency.id));    this.editingTaskId.set(task.id ?? null);

    this.taskForm = {
      ...task,
      subtasks: (task.subtasks ?? []).map(subtask => ({ ...subtask, resources: subtask.resources ?? [] })),
      due_date: task.due_date
        ? task.due_date.slice(0, 10)
        : null
    };
    this.taskModalDueTime = task.due_date && !task.due_date.includes('T00:00:00')
      ? task.due_date.slice(11, 16)
      : '';
    this.taskModalReminder = task.reminder_at
      ? this.formatLocalDateTime(task.reminder_at)
      : '';
    this.taskModalCreatedVia = task.created_via || 'manual';
    this.modalVoiceError.set('');

    this.errorMessage.set('');
    this.isModalOpen.set(true);
  }

  // TOGGLE TASK STATUS
  toggleStatus(task: Task): void {
    if (!task.id) return;

    const updatedStatus: TaskStatus =
      task.status === 'pending' ? 'completed' : 'pending';

    const previousTask: Task = { ...task };
    const optimisticTask: Task = { ...task, status: updatedStatus };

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
  deleteTask(id?: string): void {
    if (!id) return;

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
    this.modalRecognition?.stop?.();
    this.isModalVoiceListening.set(false);
    this.isModalOpen.set(false);
    this.resetForm();
  }

  // RESET TASK FORM
  resetForm(): void {
    this.editingTaskId.set(null);
    this.taskForm = this.createEmptyTask();
    this.taskModalDueTime = '';
    this.taskModalReminder = '';
    this.taskModalCreatedVia = 'manual';
    this.modalVoiceError.set('');
    this.selectedDependsOn.set([]);
    this.isAiLoading.set(false);
    this.aiError.set('');
    this.aiBreakdown.set(null);
    this.aiResultProvider.set(null);
    this.selectedAiProvider.set('gemini');
    this.errorMessage.set('');
  }

  // VOICE ASSISTANT & REMINDER NOTIFICATIONS
  openVoiceAssistant(): void {
    this.isNotificationOpen.set(false);
    this.isVoiceAssistantOpen.set(true);
  }

  closeVoiceAssistant(): void {
    this.isVoiceAssistantOpen.set(false);
  }

  onReviewVoiceTaskInAddForm(draft: {
    title: string;
    description: string;
    dueDate: string;
    dueTime: string;
    priority: TaskPriority;
    status: TaskStatus;
    reminderAt: string;
  }): void {
    this.resetForm();

    this.taskForm = {
      ...this.taskForm,
      title: draft.title,
      description: draft.description,
      due_date: draft.dueDate || null,
      priority: draft.priority,
      status: draft.status
    };

    this.taskModalDueTime = draft.dueTime || '';
    this.taskModalReminder = draft.reminderAt || '';
    this.taskModalCreatedVia = 'voice';

    this.isVoiceAssistantOpen.set(false);
    this.isModalOpen.set(true);
  }

  onVoiceTasksChanged(): void {
    this.loadTasks();
    this.loadNotifications();
    if (this.authService.currentUser()?.role === 'admin') {
      this.loadAdminDashboard();
    }
  }

  onApplyVoiceFilter(filter: {
    status?: 'all' | TaskStatus;
    priority?: 'all' | TaskPriority;
    search?: string;
  }): void {
    this.activeView.set('tasks');
    this.filterStatus.set(filter.status || 'all');
    this.filterPriority.set(filter.priority || 'all');
    this.searchQuery.set(filter.search || '');
  }

  loadNotifications(): void {
    this.voiceService.getNotifications().subscribe({
      next: res => {
        this.notifications.set(res.data || []);
        this.upcomingReminders.set(res.upcomingReminders || []);
        this.unreadNotificationCount.set(res.unreadCount || 0);
      },
      error: () => {
        // Ignore background polling errors cleanly
      }
    });
  }

  toggleNotifications(): void {
    const next = !this.isNotificationOpen();
    this.isNotificationOpen.set(next);
    if (next) {
      this.loadNotifications();
    }
  }

  markNotificationRead(id: string): void {
    this.voiceService.markNotificationRead(id).subscribe({
      next: () => this.loadNotifications()
    });
  }

  markAllNotificationsRead(): void {
    this.voiceService.markAllNotificationsRead().subscribe({
      next: () => this.loadNotifications()
    });
  }

  speakTaskIntoModal(): void {
    if (this.isModalVoiceListening()) {
      this.modalRecognition?.stop?.();
      this.isModalVoiceListening.set(false);
      return;
    }

    const RecognitionCtor =
      typeof window !== 'undefined' &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (!RecognitionCtor) {
      this.modalVoiceError.set(
        'Browser live speech is unavailable here. Use the "Voice AI" button in the top bar instead.'
      );
      return;
    }

    this.modalVoiceError.set('');
    const recognition = new RecognitionCtor();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.continuous = false;

    let captured = '';
    recognition.onresult = (event: any) => {
      captured = event.results?.[0]?.[0]?.transcript || '';
    };

    recognition.onerror = (event: any) => {
      this.isModalVoiceListening.set(false);
      this.modalVoiceError.set(`Microphone error: ${event.error}`);
    };

    recognition.onend = () => {
      this.isModalVoiceListening.set(false);
      if (!captured.trim()) return;

      this.voiceService.interpretCommand(captured.trim(), 'en').subscribe({
        next: result => {
          if (result.task.title) this.taskForm.title = result.task.title;
          if (result.task.description) this.taskForm.description = result.task.description;
          if (result.task.priority) this.taskForm.priority = result.task.priority;
          if (result.task.status) this.taskForm.status = result.task.status;
          if (result.task.dueDate) this.taskForm.due_date = result.task.dueDate;
          if (result.task.dueTime) this.taskModalDueTime = result.task.dueTime;
          if (result.task.reminderAt) {
            this.taskModalReminder = this.formatLocalDateTime(result.task.reminderAt);
          }
          this.taskModalCreatedVia = 'voice';
        },
        error: err => {
          this.modalVoiceError.set(err.error?.message || 'Could not extract task from speech.');
        }
      });
    };

    this.modalRecognition = recognition;
    this.isModalVoiceListening.set(true);
    recognition.start();
  }

  private formatLocalDateTime(isoString: string): string {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }
}
