import mongoose, { Schema, model } from 'mongoose';
import { priorities, roles, statuses } from './domain.ts';

const userSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: roles, required: true, default: 'Technician' },
});
export const User = model('User', userSchema);

const orderSchema = new Schema({
  workOrderCode: { type: String, required: true, unique: true, immutable: true },
  subject: { type: String, required: true },
  description: { type: String, required: true },
  priority: { type: String, enum: priorities, required: true },
  status: { type: String, enum: statuses, required: true },
  assignedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  dueDate: { type: Date, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  deletedAt: { type: Date, default: null },
}, { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } });

orderSchema.index({ deletedAt: 1, createdAt: -1, _id: -1 });
orderSchema.index({ assignedTo: 1, deletedAt: 1, createdAt: -1, _id: -1 });
orderSchema.index({ status: 1, deletedAt: 1, dueDate: 1, _id: 1 });
orderSchema.index({ subject: 'text', description: 'text' });
export const Order = model('WorkOrder', orderSchema);

export async function connect(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([User.init(), Order.init()]);
}
