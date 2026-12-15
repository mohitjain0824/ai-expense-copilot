import { model, Schema } from 'mongoose';
import { todayInIndia } from './agent/agent.js';

/** Per day across the whole pilot, since everyone shares one passcode and one AI bill. */
export const DAILY_LIMITS = { chat: 50, upload: 10 };

// Kept apart from the pilot's data, so Reset data does not hand out a fresh allowance.
const usageSchema = new Schema(
  { _id: String, count: { type: Number, required: true } },
  { versionKey: false },
);
export const Usage = model('Usage', usageSchema);

/** Counts one use against today (in India). False, and nothing counted, once the day is full. */
export async function takeDailyUse(kind: keyof typeof DAILY_LIMITS): Promise<boolean> {
  const filter = { _id: `${todayInIndia()}:${kind}`, count: { $lt: DAILY_LIMITS[kind] } };
  const increment = { $inc: { count: 1 } };
  try {
    // One atomic step, so requests arriving together cannot slip past the limit.
    await Usage.updateOne(filter, increment, { upsert: true });
    return true;
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    // The counter exists: it is full, or another request has only just created it.
    return (await Usage.updateOne(filter, increment)).modifiedCount === 1;
  }
}
