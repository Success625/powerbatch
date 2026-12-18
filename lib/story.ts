import { clock, minutesLabel, pluralize } from './format';
import type { PlanMetrics, PlannedBlock, WorkspaceState } from './types';

export type PowerStripVariant = 'assumed' | 'confirmed' | 'none';

export interface PowerStripInfo {
  variant: PowerStripVariant;
  title: string;
  description: string;
  canConfirmArrival: boolean;
  canReportMissed: boolean;
  canReportWentOff: boolean;
}

export function sourceName(block: Pick<PlannedBlock, 'source' | 'status'>): string {
  if (block.source === 'generator') return 'Generator';
  return block.status === 'assumed' ? 'Expected grid' : 'Grid power';
}

export function sourceTone(block: Pick<PlannedBlock, 'source' | 'status'>): 'generator' | 'assumed' | 'confirmed' {
  if (block.source === 'generator') return 'generator';
  return block.status === 'assumed' ? 'assumed' : 'confirmed';
}

/** Deterministic next-move story derived only from verified plan state. */
export function nextMove(state: WorkspaceState, plan: PlanMetrics): { title: string; description: string } {
  if (!state.jobs.length) {
    if (state.completed.length) {
      return {
        title: 'That’s the work done for today.',
        description:
          'Everything you recorded as finished is kept below. Add another order if more work comes in.',
      };
    }
    return {
      title: 'A fresh day starts here.',
      description: 'Add your first order and tell us what power you have. We’ll work out a plan for you.',
    };
  }

  const first = plan.blocks[0];
  if (!first) {
    return {
      title: 'There’s no workable plan yet.',
      description:
        'The available power and working hours cannot fit these jobs. Check your power settings or speak to customers about their deadlines.',
    };
  }

  const now = state.energy.now;
  const roundedNow = Math.ceil(now / 5) * 5;
  const gap = first.start > roundedNow;
  const lastEvent = state.events.at(-1)?.type;

  let title: string;
  if (gap) {
    title = `Wait until ${clock(first.start)} for ${first.name.toLowerCase()}.`;
  } else if (lastEvent === 'grid_missed' && first.source === 'generator') {
    title = `Power didn’t return. Start with ${first.name.toLowerCase()}.`;
  } else if (lastEvent === 'grid_went_off' && first.source === 'generator') {
    title = `Grid power went off. Start with ${first.name.toLowerCase()}.`;
  } else {
    title = `Start with ${first.name.toLowerCase()}.`;
  }

  let how: string;
  if (first.status === 'assumed') {
    how = `This job is planned for the expected grid window at ${clock(first.start)}. Wait until the grid is confirmed before starting.`;
  } else {
    const duration = minutesLabel(first.end - first.start);
    const timing = first.onTime
      ? ` to finish by ${clock(first.due)}`
      : `; it will finish after the ${clock(first.due)} deadline`;
    how =
      first.source === 'generator'
        ? `Use the generator for ${duration}${timing}.`
        : `Use the confirmed grid power for ${duration}${timing}.`;
  }

  const otherAssumed = plan.blocks.filter((block) => block.status === 'assumed' && block.id !== first.id).length;
  let extra = '';
  if (otherAssumed > 0) {
    extra = ` Hold ${pluralize(otherAssumed, 'other job')} for the expected grid window.`;
  } else if (plan.blocks.length > 1) {
    extra = ' The rest are arranged below.';
  }

  const risk = plan.unscheduled.length + plan.late.length > 0 ? ' Some customer deadlines still need attention.' : '';
  return { title, description: how + extra + risk };
}

/** Deterministic power strip copy and available events. */
export function powerStripInfo(state: WorkspaceState): PowerStripInfo {
  const { energy } = state;
  const currentConfirmed = energy.windows
    .filter((window) => window.status === 'confirmed' && window.start <= energy.now && energy.now < window.end)
    .sort((a, b) => b.end - a.end)[0];
  const assumed = energy.windows
    .filter((window) => window.status === 'assumed' && window.end > energy.now)
    .sort((a, b) => a.start - b.start)[0];

  if (currentConfirmed) {
    const later = assumed
      ? ` An expected window is also set for ${clock(assumed.start)} to ${clock(assumed.end)}.`
      : '';
    return {
      variant: 'confirmed',
      title: `Grid power is on until ${clock(currentConfirmed.end)}`,
      description: `Grid power is confirmed right now. If it goes off, update the plan so unfinished work is rearranged.${later}`,
      canConfirmArrival: false,
      canReportMissed: false,
      canReportWentOff: true,
    };
  }

  if (assumed) {
    return {
      variant: 'assumed',
      title: `Power check at ${clock(Math.max(energy.now, assumed.start))}`,
      description: `You’ve allowed for grid power from ${clock(assumed.start)} to ${clock(assumed.end)}. Confirm what actually happens.`,
      canConfirmArrival: true,
      canReportMissed: true,
      canReportWentOff: false,
    };
  }

  return {
    variant: 'none',
    title: 'No confirmed grid window',
    description: energy.generator
      ? 'The plan uses the generator only if it is available.'
      : 'No grid window or generator is available right now.',
    canConfirmArrival: false,
    canReportMissed: false,
    canReportWentOff: false,
  };
}
