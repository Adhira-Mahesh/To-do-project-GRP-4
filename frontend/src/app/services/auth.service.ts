
import { Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
}

interface AuthResponse {
  success: boolean;
  message: string;
  token: string;
  user: AuthUser;
}

interface UserResponse {
  success: boolean;
  user: AuthUser;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly apiUrl = 'http://localhost:5000/api/auth';

  currentUser = signal<AuthUser | null>(null);

  constructor(private http: HttpClient) {}

  private authenticate(
    endpoint: string,
    payload: Record<string, string>
  ): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(
      `${this.apiUrl}/${endpoint}`,
      payload
    ).pipe(
      tap(response => {
        localStorage.setItem('authToken', response.token);
        this.currentUser.set(response.user);
      })
    );
  }

  login(email: string, password: string): Observable<AuthResponse> {
    return this.authenticate('login', { email, password });
  }

  adminLogin(email: string, password: string): Observable<AuthResponse> {
    return this.authenticate('admin/login', { email, password });
  }

  register(
    name: string,
    email: string,
    password: string
  ): Observable<AuthResponse> {
    return this.authenticate('register', { name, email, password });
  }

  getCurrentUser(): Observable<UserResponse> {
    return this.http.get<UserResponse>(
      `${this.apiUrl}/me`
    ).pipe(
      tap(response => {
        this.currentUser.set(response.user);
      })
    );
  }

  getToken(): string | null {
    return localStorage.getItem('authToken');
  }

  isLoggedIn(): boolean {
    return !!this.getToken();
  }

  logout(): void {
    localStorage.removeItem('authToken');
    this.currentUser.set(null);
  }
}
