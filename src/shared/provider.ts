import type { AddressConfig, ScheduleSnapshot } from './types';

export interface ScheduleProvider {
  readonly id: 'dtek';
  readonly name: string;
  fetchSchedule(
    address: AddressConfig,
    now?: Date,
    resolvedQueue?: string | null,
  ): Promise<ScheduleSnapshot>;
}
