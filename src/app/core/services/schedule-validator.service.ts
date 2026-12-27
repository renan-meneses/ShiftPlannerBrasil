import { inject, Injectable } from '@angular/core';
import { validateSchedule, ValidationInput } from '../../domain/validators/schedule-validator';
import { ValidationResult } from '../../domain/models/domain.models';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class ScheduleValidatorService {
  private readonly state = inject(AppStateService);

  validateCurrent(): ValidationResult | null {
    return this.state.validation();
  }

  validate(input: ValidationInput): ValidationResult {
    return validateSchedule(input);
  }
}
