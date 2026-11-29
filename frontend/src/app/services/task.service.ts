
import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

export type TaskStatus = 'pending' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskCreatedVia = 'manual' | 'voice' | 'ai';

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
  created_at?: string;
  updated_at?: string;
  user_name?: string | null;
  user_email?: string | null;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  count?: number;
  data: T;
}

@Injectable({
  providedIn: 'root'
})
export class TaskService {
  private apiUrl = 'http://localhost:5000/api/tasks';

  constructor(private http: HttpClient) { }

  // GET tasks from PostgreSQL through the backend
  // GET tasks from PostgreSQL through the backend
  getTasks(scope?: 'personal'): Observable<Task[]> {
    let params = new HttpParams();

    if (scope === 'personal') {
      params = params.set('scope', 'personal');
    }

    return this.http
      .get<ApiResponse<Task[]>>(this.apiUrl, { params })
      .pipe(map(response => response.data));
  }

  // CREATE a task
  createTask(task: Partial<Task>): Observable<Task> {
    return this.http
      .post<ApiResponse<Task>>(this.apiUrl, task)
      .pipe(map(response => response.data));
  }

  // UPDATE a task
  updateTask(id: string, task: Partial<Task>): Observable<Task> {
    return this.http
      .put<ApiResponse<Task>>(`${this.apiUrl}/${id}`, task)
      .pipe(map(response => response.data));
  }

  // DELETE a task
  deleteTask(id: string): Observable<Task> {
    return this.http
      .delete<ApiResponse<Task>>(`${this.apiUrl}/${id}`)
      .pipe(map(response => response.data));
  }
}
