import type { AddressConfig, ScheduleSnapshot } from './types';

export interface ScheduleProvider {
  readonly id: 'mock' | 'dtek';
  readonly name: string;
  fetchSchedule(address: AddressConfig, now?: Date): Promise<ScheduleSnapshot>;
}
