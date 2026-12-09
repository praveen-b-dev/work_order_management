export const roles = ['Admin', 'Manager', 'Technician'] as const;
export const priorities = ['Low', 'Medium', 'High'] as const;
export const statuses = ['Open', 'Assigned', 'In Progress', 'Completed', 'Closed'] as const;
export type Status = typeof statuses[number];
export type Role = typeof roles[number];
export type Actor = { id: string; role: Role };

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Assignment is handled by create/replace, where a technician ID is required.
const nextStatus: Partial<Record<Status, Status>> = {
  Assigned: 'In Progress',
  'In Progress': 'Completed',
  Completed: 'Closed',
};

export function checkTransition(role: Role, from: Status, to: Status) {
  if (role === 'Technician' && to === 'Closed') {
    throw new ApiError(403, 'Only managers and admins can close work orders');
  }
  if (nextStatus[from] !== to) throw new ApiError(409, 'Invalid status transition');
}
