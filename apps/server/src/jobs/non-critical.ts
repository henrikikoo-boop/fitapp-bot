import type { JobsOptions } from 'bullmq';
import { createQueueInfrastructure, type JobQueue, type QueueResult } from './queue.js';

export const REPORT_SNAPSHOT_REFRESH_JOB = 'report_snapshot_refresh';

export interface ReportSnapshotRefreshInput {
  coachId: string;
  reportKind: 'progress' | 'adherence' | 'financial' | 'advanced';
}

/** Optional adapter for a non-critical cache/report refresh. */
export function createNonCriticalJobAdapter(queue: JobQueue = createQueueInfrastructure()) {
  return {
    enqueueReportSnapshotRefresh(
      input: ReportSnapshotRefreshInput,
      options?: JobsOptions,
    ): Promise<QueueResult> {
      return queue.enqueue(REPORT_SNAPSHOT_REFRESH_JOB, input, {
        ...options,
        // BullMQ proíbe ":" em jobId customizado — "-" no lugar.
        jobId: options?.jobId ?? `${REPORT_SNAPSHOT_REFRESH_JOB}-${input.coachId}-${input.reportKind}`,
      });
    },
  };
}
