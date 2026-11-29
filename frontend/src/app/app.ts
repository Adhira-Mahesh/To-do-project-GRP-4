
import { Component, OnDestroy, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { Subscription, filter } from 'rxjs';

import {
  AdminService,
  AdminOverview,
  AdminUser,
  AdminTask
} from './services/admin.service';

import {
  TaskService,
  Task,
  TaskStatus,
  TaskPriority
} from './services/task.service';

import { AuthService } from './services/auth.service';
import { VoiceService, ReminderNotification } from './services/voice.service';
import { VoiceAssistantComponent } from './voice-assistant/voice-assistant';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterOutlet, RouterLink, VoiceAssistantComponent],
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
  activeView = signal<'dashboard' | 'tasks' | 'admin'>('dashboard');
  isAdminLoginRoute = signal(false);
  private routerSub?: Subscription;

  // TASK DATA AND UI STATE
  tasks = signal<Task[]>([]);
  isDarkMode = signal<boolean>(false);
  filterStatus = signal<'all' | TaskStatus>('all');
  filterPriority = signal<'all' | TaskPriority>('all');
  searchQuery = signal('');

  isModalOpen = signal(false);
  editingTaskId = signal<string | null>(null);
  isLoading = signal(false);
  isSaving = signal(false);
  errorMessage = signal('');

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
    const query = this.searchQuery().trim().toLowerCase();

    return this.tasks().filter(task => {
      const matchesStatus =
        status === 'all' || task.status === status;

      const matchesPriority =
        priority === 'all' || task.priority === priority;

      const matchesSearch =
        !query ||
        task.title.toLowerCase().includes(query) ||
        (task.description || '').toLowerCase().includes(query);

      return matchesStatus && matchesPriority && matchesSearch;
    });
  });

  // SERVICES
  constructor(
    public authService: AuthService,
    private taskService: TaskService,
    private adminService: AdminService,
    private voiceService: VoiceService,
    private router: Router
  ) { }

  private isAdminLoginUrl(url: string): boolean {
    return url.split('?')[0].split('#')[0] === '/admin/login';
  }

  // INITIALIZE APPLICATION
  ngOnInit(): void {
    const savedTheme = localStorage.getItem('theme');
    this.isDarkMode.set(savedTheme === 'dark');

    this.isAdminLoginRoute.set(this.isAdminLoginUrl(this.router.url));
    this.routerSub = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(event => {
        const isAdminLogin = this.isAdminLoginUrl(event.urlAfterRedirects);
        this.isAdminLoginRoute.set(isAdminLogin);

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
      next: () => {
        this.isAuthenticating.set(false);
        this.loginPassword = '';
        this.activeView.set('dashboard');
        this.loadTasks();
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

    this.tasks.set([]);
    this.notifications.set([]);
    this.upcomingReminders.set([]);
    this.unreadNotificationCount.set(0);
    this.isNotificationOpen.set(false);
    this.isVoiceAssistantOpen.set(false);
    this.activeView.set('dashboard');

    this.adminOverview.set(null);
    this.adminUsers.set([]);
    this.adminTasks.set([]);
    this.adminError.set('');
    this.selectedAdminUserId.set(null);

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
      user_id: undefined
    };
  }

  // NAVIGATION
  switchView(view: 'dashboard' | 'tasks' | 'admin'): void {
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
  loadTasks(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');

    this.taskService.getTasks('personal').subscribe({
      next: data => {
        this.tasks.set(data);
        this.isLoading.set(false);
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
    if (this.authService.currentUser()?.role !== 'admin') {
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

  // EDIT TASK
  editTask(task: Task): void {
    this.editingTaskId.set(task.id ?? null);

    this.taskForm = {
      ...task,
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

    this.taskService.updateTask(task.id, {
      status: updatedStatus
    }).subscribe({
      next: updated => {
        this.tasks.update(list =>
          list.map(item => item.id === task.id ? updated : item)
        );
      },
      error: error => {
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

        this.adminTasks.update(list =>
          list.filter(task => task.id !== id)
        );

        if (this.authService.currentUser()?.role === 'admin') {
          this.loadAdminDashboard();
        }

        if (this.editingTaskId() === id) {
          this.closeModal();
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
