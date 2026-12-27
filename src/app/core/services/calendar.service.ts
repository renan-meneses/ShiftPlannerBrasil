import { Injectable } from '@angular/core';
import { monthDays, nationalHolidays, shiftMonth } from '../../shared/utils/date.utils';

@Injectable({ providedIn: 'root' })
export class CalendarService {
  daysOfMonth(month: string): string[] {
    return monthDays(month);
  }

  previousMonth(month: string): string {
    return shiftMonth(month, -1);
  }

  nextMonth(month: string): string {
    return shiftMonth(month, 1);
  }

  holidaysOfMonth(month: string): Map<string, string> {
    return nationalHolidays(Number(month.slice(0, 4)));
  }

  dayOfWeek(iso: string): number {
    return new Date(Date.parse(`${iso}T00:00:00Z`)).getUTCDay();
  }
}
