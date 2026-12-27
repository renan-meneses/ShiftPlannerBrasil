import { inject, Injectable } from '@angular/core';
import { Shift } from '../../domain/models/domain.models';
import { shiftDurationMinutes } from '../../domain/rules/regime-resolver';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class ShiftService {
  private readonly state = inject(AppStateService);

  all() {
    return this.state.shifts;
  }

  save(shift: Shift): void {
    this.state.saveShift(shift);
  }

  remove(id: string): void {
    this.state.deleteShift(id);
  }

  effectiveMinutes(shift: Shift): number {
    return shiftDurationMinutes(shift.startMinute, shift.endMinute, shift.breakMinutes);
  }
}
