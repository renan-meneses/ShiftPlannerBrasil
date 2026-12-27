import { inject, Injectable } from '@angular/core';
import { RegimeTipo } from '../../domain/enums/regime.enum';
import { compareRegimes, ComparisonInput, ComparisonOutput } from '../../domain/algorithms/schedule-comparison';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class ScheduleComparisonService {
  private readonly state = inject(AppStateService);

  compareCurrent(regimes: RegimeTipo[]): ComparisonOutput {
    const output = compareRegimes({
      baseConfig: this.state.config(),
      employees: this.state.activeEmployees(),
      shifts: this.state.shifts(),
      absences: this.state.absences(),
      regimes,
      historyCells: this.state.historyCells(),
    });
    this.state.saveComparisons(output.scenarios);
    return output;
  }

  compare(input: ComparisonInput): ComparisonOutput {
    return compareRegimes(input);
  }
}
