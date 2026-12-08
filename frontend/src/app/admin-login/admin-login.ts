import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../services/auth.service';

@Component({
  selector: 'app-admin-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './admin-login.html',
  styleUrl: './admin-login.scss'
})
export class AdminLoginComponent implements OnInit {
  email = '';
  password = '';

  isAuthenticating = signal(false);
  authError = signal('');

  constructor(
    public authService: AuthService,
    private router: Router
  ) {}

  ngOnInit(): void {
    if (this.authService.currentUser()?.role === 'admin') {
      this.router.navigate(['/'], { state: { openAdmin: true } });
    }
  }

  login(): void {
    if (!this.email.trim() || !this.password) {
      this.authError.set('Please enter your administrator email and password.');
      return;
    }

    this.authError.set('');
    this.isAuthenticating.set(true);

    this.authService.adminLogin(
      this.email.trim(),
      this.password
    ).subscribe({
      next: () => {
        this.isAuthenticating.set(false);
        this.password = '';
        this.router.navigate(['/'], { state: { openAdmin: true } });
      },
      error: error => {
        this.isAuthenticating.set(false);
        this.authError.set(
          error.error?.message || 'Admin login failed. Please try again.'
        );
      }
    });
  }
}
