import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { change, details, id, query } from './validation.ts';
import { allow } from './auth.ts';
import { Order, User } from './db.ts';
import { ApiError, checkTransition, type Actor } from './domain.ts';

function scope(actor: Actor) {
  return actor.role === 'Technician' ? { deletedAt: null, assignedTo: actor.id } : { deletedAt: null };
}

async function findVisible(actor: Actor, key: unknown) {
  const order = await Order.findOne({ ...scope(actor), _id: id.parse(key) });
  if (!order) throw new ApiError(404, 'Work order not found');
  return order;
}

async function checkAssignee(value: string | null | undefined) {
  if (value && !await User.exists({ _id: value, role: 'Technician' })) {
    throw new ApiError(400, 'Assignee must be an existing technician');
  }
}

export const orders = Router();
const manage = allow('Admin', 'Manager');

orders.post('/', manage, async (req, res) => {
  const input = details.parse(req.body);
  await checkAssignee(input.assignedTo);
  const order = await Order.create({
    ...input, createdBy: res.locals.actor.id, workOrderCode: 'WO-' + randomUUID(),
    status: input.assignedTo ? 'Assigned' : 'Open',
  });
  res.status(201).json(order);
});

orders.get('/', async (req, res) => {
  const { page, limit, sort, order, search, ...filters } = query.parse(req.query);
  const match = search?.toLowerCase().startsWith('wo-')
    ? { workOrderCode: 'WO-' + search.slice(3).toLowerCase() }
    : search ? { $text: { $search: search } } : {};
  // Keep caller filters separate so they cannot replace the access policy.
  const where = { $and: [scope(res.locals.actor), filters, match] };
  const direction = order === 'asc' ? 1 : -1;
  const [items, total] = await Promise.all([
    Order.find(where).sort({ [sort]: direction, _id: direction }).skip((page - 1) * limit).limit(limit),
    Order.countDocuments(where),
  ]);
  res.json({ items, page, limit, total });
});

orders.get('/:id', async (req, res) => {
  res.json(await findVisible(res.locals.actor, req.params.id));
});

orders.put('/:id', manage, async (req, res) => {
  const input = details.parse(req.body);
  const order = await findVisible(res.locals.actor, req.params.id);
  if (order.status === 'Closed' || order.status === 'Completed') {
    throw new ApiError(409, 'Finished work cannot be edited');
  }
  if (input.assignedTo !== undefined) {
    if (!input.assignedTo && order.status !== 'Open') throw new ApiError(409, 'Cannot unassign work');
    if (order.status === 'In Progress' && input.assignedTo?.toLowerCase() !== String(order.assignedTo)) {
      throw new ApiError(409, 'Cannot reassign work in progress');
    }
    await checkAssignee(input.assignedTo);
    if (order.status === 'Open' && input.assignedTo) order.status = 'Assigned';
  }
  order.set(input);
  res.json(await order.save());
});

orders.patch('/:id/status', async (req, res) => {
  const { status } = change.parse(req.body);
  const actor = res.locals.actor;
  const order = await findVisible(actor, req.params.id);
  checkTransition(actor.role, order.status, status);
  order.status = status;
  res.json(await order.save());
});

orders.delete('/:id', allow('Admin'), async (req, res) => {
  const order = await findVisible(res.locals.actor, req.params.id);
  order.deletedAt = new Date();
  await order.save();
  res.sendStatus(204);
});
