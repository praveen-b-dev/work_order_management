import mongoose from 'mongoose';
import { z } from 'zod';
import { config } from './config.ts';
import { connect, User, Order } from './db.ts';
import { roles } from './domain.ts';

const [email, role] = z.tuple([z.email(), z.enum(roles)]).parse(process.argv.slice(2));
try {
  await connect(config.MONGO_URI);
  const user = await User.findOne({ email: email.toLowerCase() }).orFail();
  if (role !== 'Technician' && await Order.exists({
    assignedTo: user._id, deletedAt: null, status: { $ne: 'Closed' },
  })) throw new Error('Finish or reassign active work first');
  user.role = role;
  await user.save();
  console.log(user.email, user.role);
} finally {
  await mongoose.disconnect();
}
