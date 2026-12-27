import { inject, Injectable } from '@angular/core';
import { RegimeTipo } from '../../domain/enums/regime.enum';
import { generateSchedule, GenerationInput, GenerationOutput } from '../../domain/algorithms/schedule-generator';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class ScheduleGeneratorService {
  private readonly state = inject(AppStateService);

  /** Generates, validates and persists the schedule through the reactive state. */
  generate(regime?: RegimeTipo): GenerationOutput {
    return this.state.generate(regime);
  }

  /** Pure simulation without touching persisted state. */
  simulate(input: GenerationInput): GenerationOutput {
    return generateSchedule(input);
  }
}
