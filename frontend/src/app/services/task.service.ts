import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type TaskStatus = 'pending' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskCreatedVia = 'manual' | 'voice' | 'ai';

export interface TaskDependencyRef {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
}

export interface TaskResource {
  title: string;
  type: string;
  url: string;
}

export interface TaskSubtask {
  id?: string;
  task_id?: string;
  title: string;
  description?: string | null;
  status: 'pending' | 'completed';
  position: number;
  estimated_minutes?: number | null;
  completion_criteria?: string | null;
  resources: TaskResource[];
  created_at?: string;
  updated_at?: string;
}

export interface Task {
  id?: string;
  user_id?: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  reminder_at?: string | null;
  reminder_sent_at?: string | null;
  created_via?: TaskCreatedVia;
  subtasks?: TaskSubtask[];
  created_at?: string;
  updated_at?: string;
  user_name?: string | null;
  user_email?: string | null;
  dependencies?: TaskDependencyRef[];
  dependents?: TaskDependencyRef[];
  depends_on?: string[];
  is_blocked?: boolean;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  total?: number;
  count?: number;
  data: T;
}

export interface DueTaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string;
  is_overdue: boolean;
}

export interface DueTasksResponse {
  success: boolean;
  total: number;
  overdueCount: number;
  dueTodayCount: number;
  data: DueTaskItem[];
}

@Injectable({
  providedIn: 'root'
})
export class TaskService {
  private apiUrl = 'http://localhost:5000/api/tasks';

  constructor(private http: HttpClient) {}

  getTasks(scope?: 'personal'): Observable<Task[]> {
    let params = new HttpParams();

    if (scope === 'personal') {
      params = params.set('scope', 'personal');
    }

    return this.http
      .get<ApiResponse<Task[]>>(this.apiUrl, { params })
      .pipe(map(response => response.data ?? []));
  }

  getDueTasks(): Observable<DueTasksResponse> {
    return this.http.get<DueTasksResponse>(`${this.apiUrl}/due`);
  }

  createTask(task: Partial<Task>): Observable<Task> {
    return this.http
      .post<ApiResponse<Task>>(this.apiUrl, task)
      .pipe(map(response => response.data));
  }

  updateTask(id: string, task: Partial<Task>): Observable<Task> {
    return this.http
      .put<ApiResponse<Task>>(`${this.apiUrl}/${id}`, task)
      .pipe(map(response => response.data));
  }

  updateDependencies(id: string, dependsOn: string[]): Observable<Task> {
    return this.http
      .put<ApiResponse<Task>>(`${this.apiUrl}/${id}/dependencies`, {
        depends_on: dependsOn
      })
      .pipe(map(response => response.data));
  }

  deleteTask(id: string): Observable<void> {
    return this.http
      .delete<ApiResponse<null>>(`${this.apiUrl}/${id}`)
      .pipe(map(() => void 0));
  }
}
