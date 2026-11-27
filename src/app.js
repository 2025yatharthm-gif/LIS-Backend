import express from 'express';
import cors from 'cors';
import { createAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createBooksRouter } from './routes/books.js';
import { createTransactionsRouter } from './routes/transactions.js';
import { createDashboardRouter } from './routes/dashboard.js';

export function createApp(db, config) {
  const app = express();

  const corsOptions =
    config.corsOrigin === '*'
      ? { origin: true }
      : {
          origin: config.corsOrigin
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean)
        };

  app.use(cors(corsOptions));
  app.use(express.json({ limit: '1mb' }));

  const authMiddleware = createAuthMiddleware(db, config);

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'Institute Library Information System API',
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/auth', createAuthRouter(db, config, authMiddleware));
  app.use('/api/books', createBooksRouter(db, authMiddleware));
  app.use('/api/transactions', createTransactionsRouter(db, config, authMiddleware));
  app.use('/api/dashboard', createDashboardRouter(db, config, authMiddleware));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err, req, res, _next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request payload.' });
    }
    console.error('Unhandled server error:', err);
    return res.status(500).json({ error: 'An internal server error occurred.' });
  });

  return app;
}
