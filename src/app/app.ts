import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { AppStateService } from './core/services/app-state.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet />`,
})
export class App implements OnInit {
  private readonly state = inject(AppStateService);
  private readonly router = inject(Router);

  ngOnInit(): void {
    this.state.applyTheme();
    if (this.router.url === '/' || this.router.url === '') {
      void this.router.navigateByUrl('/dashboard');
    }
  }
}
