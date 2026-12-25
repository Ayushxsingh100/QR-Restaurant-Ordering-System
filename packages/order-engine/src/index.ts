export const stateMachines = {
  diningSession: {
    opening: ['active', 'cancelled'],
    active: ['closing', 'cancelled'],
    closing: ['closed', 'active'],
    closed: [],
    cancelled: [],
  },
  operationalOrder: {
    submitted: ['accepted', 'rejected', 'cancelled'],
    accepted: ['in_progress', 'cancelled'],
    in_progress: ['ready', 'cancelled'],
    ready: ['completed'],
    completed: [],
    rejected: [],
    cancelled: [],
  },
  kitchenItem: {
    queued: ['preparing', 'voided'],
    preparing: ['ready', 'voided'],
    ready: ['served', 'voided'],
    served: [],
    voided: [],
  },
  integrationDelivery: {
    pending: ['processing', 'dead_letter'],
    processing: ['delivered', 'retry_wait', 'dead_letter'],
    retry_wait: ['processing', 'dead_letter'],
    delivered: [],
    dead_letter: [],
  },
  externalCharge: {
    pending: ['confirmed', 'unavailable', 'voided'],
    confirmed: ['voided'],
    unavailable: ['pending'],
    voided: [],
  },
  externalInvoice: {
    pending: ['issued', 'unavailable'],
    issued: ['voided'],
    unavailable: ['pending'],
    voided: [],
  },
  externalPayment: {
    pending: ['confirmed', 'failed', 'unavailable'],
    confirmed: ['reversed'],
    failed: [],
    unavailable: ['pending'],
    reversed: [],
  },
} as const;

type Machines = typeof stateMachines;
type Machine = keyof Machines;

export function canTransition<T extends Machine>(
  machine: T,
  from: keyof Machines[T],
  to: keyof Machines[T],
): boolean {
  const edges = stateMachines[machine][from] as readonly unknown[] | undefined;
  return Array.isArray(edges) && edges.includes(to);
}
