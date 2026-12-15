import mongoose from 'mongoose';

export async function connectDb(uri: string): Promise<void> {
  if (!uri) {
    console.warn('MONGODB_URI is empty; running without a database.');
    return;
  }
  try {
    await mongoose.connect(uri);
    console.log('MongoDB connected.');
  } catch (error) {
    console.error('MongoDB connection failed:', error instanceof Error ? error.message : error);
  }
}

export function isDbConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
