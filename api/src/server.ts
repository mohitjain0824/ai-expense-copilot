import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectDb } from './db.js';

const config = loadConfig();

if (!config.PILOT_PASSCODE) {
  console.warn('PILOT_PASSCODE is empty; all protected routes will return 401.');
}

createApp(config).listen(config.PORT, (error) => {
  if (error) throw error;
  console.log(`API listening on http://localhost:${config.PORT}`);
});

void connectDb(config.MONGODB_URI);
