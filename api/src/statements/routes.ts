import { Router } from 'express';
import multer from 'multer';
import type { Config } from '../config.js';
import { isDbConnected } from '../db.js';
import { DAILY_LIMITS, takeDailyUse } from '../usage.js';
import { extractStatement, readPdfText } from './extract.js';
import { reconcile, withHashes } from './ledger.js';
import { Statement, Transaction } from './models.js';

const MAX_BYTES = 5 * 1024 * 1024;

// Memory storage: the PDF is read and thrown away, never written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
}).single('file');

export function statementRoutes(config: Config): Router {
  const router = Router();

  router.post('/statements', upload, async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Attach a PDF in the "file" field.' });
      return;
    }
    if (file.buffer.subarray(0, 4).toString('latin1') !== '%PDF') {
      res.status(400).json({ error: 'Only PDF files are accepted.' });
      return;
    }
    if (!isDbConnected()) {
      res.status(503).json({ error: 'The database is not connected.' });
      return;
    }

    let text: string;
    try {
      text = await readPdfText(file.buffer);
    } catch {
      res.status(422).json({ error: 'This PDF could not be opened. Is it password-protected?' });
      return;
    }
    if (!text) {
      res.status(422).json({ error: 'This PDF has no text. Scanned statements are not supported.' });
      return;
    }

    // Counted only now, so a file that never reaches the model costs nothing.
    if (!(await takeDailyUse('upload'))) {
      res.status(429).json({
        error: `Daily limit reached: ${DAILY_LIMITS.upload} uploads. Try again tomorrow.`,
      });
      return;
    }

    let extraction;
    try {
      extraction = await extractStatement(text, config.AZURE_OPENAI_MINI_DEPLOYMENT);
    } catch (error) {
      console.error('Extraction failed:', error instanceof Error ? error.message : error);
      res.status(502).json({ error: 'The statement could not be read. Please try again.' });
      return;
    }

    const rows = withHashes(extraction.transactions);
    const statement = new Statement({
      ...extraction.statement,
      ...reconcile(extraction),
      fileName: file.originalname,
      rowCount: rows.length,
      duplicateCount: 0,
    });
    // Upserting on the hash inserts new rows and leaves already-saved ones untouched.
    const written = await Transaction.bulkWrite(
      rows.map((row) => ({
        updateOne: {
          filter: { hash: row.hash },
          update: { $setOnInsert: { ...row, statementId: statement._id } },
          upsert: true,
        },
      })),
    );
    statement.duplicateCount = rows.length - written.upsertedCount;
    await statement.save();
    res.status(201).json(statement);
  });

  router.get('/statements', async (_req, res) => {
    res.json(await Statement.find().sort({ createdAt: -1 }).lean());
  });

  router.delete('/data', async (_req, res) => {
    await Promise.all([Transaction.deleteMany({}), Statement.deleteMany({})]);
    res.json({ ok: true });
  });

  return router;
}
