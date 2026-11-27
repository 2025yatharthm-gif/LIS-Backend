import express from 'express';
import bcrypt from 'bcrypt';
import { signAuthToken } from '../middleware/auth.js';
import {
  validateLoginInput,
  validateRegistrationInput
} from '../utils/validators.js';

const BCRYPT_ROUNDS = 10;

export function formatUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    instituteId: row.institute_id,
    role: row.role,
    createdAt: row.created_at
  };
}

export function createAuthRouter(db, config, { requireAuth }) {
  const router = express.Router();

  const findByEmailStmt = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)');
  const findByInstituteIdStmt = db.prepare(
    'SELECT * FROM users WHERE upper(institute_id) = upper(?)'
  );
  const insertUserStmt = db.prepare(`
    INSERT INTO users (name, email, institute_id, password_hash, role)
    VALUES (?, ?, ?, ?, 'member')
  `);
  const findByIdStmt = db.prepare(
    'SELECT id, name, email, institute_id, role, created_at FROM users WHERE id = ?'
  );

  router.post('/register', async (req, res) => {
    const validation = validateRegistrationInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }

    const { name, email, instituteId, password } = validation.data;

    if (findByEmailStmt.get(email)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    if (findByInstituteIdStmt.get(instituteId)) {
      return res.status(409).json({
        error: 'An account with this Institute ID already exists.'
      });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const result = insertUserStmt.run(name, email, instituteId, passwordHash);
    const createdUser = findByIdStmt.get(result.lastInsertRowid);
    const token = signAuthToken(createdUser, config);

    return res.status(201).json({
      message: 'Registration successful.',
      token,
      user: formatUser(createdUser)
    });
  });

  router.post('/login', async (req, res) => {
    const validation = validateLoginInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }

    const { identifier, password } = validation.data;
    const userRow = identifier.includes('@')
      ? findByEmailStmt.get(identifier)
      : findByInstituteIdStmt.get(identifier);

    if (!userRow) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const matches = await bcrypt.compare(password, userRow.password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const token = signAuthToken(userRow, config);
    return res.json({
      message: 'Login successful.',
      token,
      user: formatUser(userRow)
    });
  });

  router.get('/me', requireAuth, (req, res) => {
    return res.json({ user: formatUser(req.user) });
  });

  return router;
}
