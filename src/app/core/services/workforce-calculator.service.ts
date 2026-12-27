import { inject, Injectable } from '@angular/core';
import { calculateWorkforce, WorkforceInput } from '../../domain/algorithms/workforce-calculator';
import { WorkforceEstimate } from '../../domain/models/domain.models';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class WorkforceCalculatorService {
  private readonly state = inject(AppStateService);

  calculateCurrent(proven = false): WorkforceEstimate {
    return calculateWorkforce({
      config: this.state.config(),
      employees: this.state.activeEmployees(),
      shifts: this.state.shifts(),
      absences: this.state.absences(),
      provenSchedule: proven ? this.state.currentSchedule() ?? undefined : undefined,
    });
  }

  calculate(input: WorkforceInput): WorkforceEstimate {
    return calculateWorkforce(input);
  }
}
