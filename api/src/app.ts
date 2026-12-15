import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import multer from 'multer';
import { chatRoutes } from './agent/routes.js';
import type { Config } from './config.js';
import { isDbConnected } from './db.js';
import { requirePasscode } from './passcode.js';
import { statementRoutes } from './statements/routes.js';
import { transactionRoutes } from './transactions/routes.js';

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof multer.MulterError) {
    const tooBig = error.code === 'LIMIT_FILE_SIZE';
    res
      .status(tooBig ? 413 : 400)
      .json({ error: tooBig ? 'The file is larger than 5 MB.' : 'Upload one PDF at a time.' });
    return;
  }
  const status: number = error.status ?? 500;
  if (status >= 500) console.error(error);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong.' : error.message });
};

export function createApp(config: Config): Express {
  const app = express();
  // One proxy (Azure's front end) sits in front, so req.ip is the caller it reports.
  app.set('trust proxy', 1);
  app.use(cors({ origin: config.WEB_ORIGIN }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, db: isDbConnected() });
  });

  // Every route registered below this line needs the passcode.
  app.use('/api', requirePasscode(config.PILOT_PASSCODE));

  app.get('/api/ping', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api', statementRoutes(config));
  app.use('/api', transactionRoutes());
  app.use('/api', chatRoutes(config));
  app.use(handleError);

  return app;
}
