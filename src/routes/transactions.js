import express from 'express';
import { cleanString, parsePositiveId } from '../utils/validators.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function formatTransaction(row, maxReissues) {
  const isOverdue =
    row.status === 'issued' && new Date(row.due_date).getTime() < Date.now();

  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    userEmail: row.user_email,
    userInstituteId: row.user_institute_id,
    bookId: row.book_id,
    bookTitle: row.book_title,
    bookAuthor: row.book_author,
    bookIsbn: row.book_isbn,
    bookCategory: row.book_category,
    issueDate: row.issue_date,
    dueDate: row.due_date,
    returnDate: row.return_date,
    reissueCount: row.reissue_count,
    maxReissues,
    canReissue: row.status === 'issued' && row.reissue_count < maxReissues,
    isOverdue,
    status: row.status
  };
}

const TRANSACTION_SELECT = `
  SELECT
    t.*,
    u.name AS user_name,
    u.email AS user_email,
    u.institute_id AS user_institute_id,
    b.title AS book_title,
    b.author AS book_author,
    b.isbn AS book_isbn,
    b.category AS book_category
  FROM book_transactions t
  JOIN users u ON u.id = t.user_id
  JOIN books b ON b.id = t.book_id
`;

export function createTransactionsRouter(db, config, { requireAuth, requireLibrarian }) {
  const router = express.Router();

  const findBookByIdStmt = db.prepare('SELECT * FROM books WHERE id = ?');
  const findTransactionByIdStmt = db.prepare(`${TRANSACTION_SELECT} WHERE t.id = ?`);
  const findActiveUserBookStmt = db.prepare(
    "SELECT id FROM book_transactions WHERE user_id = ? AND book_id = ? AND status = 'issued'"
  );
  const countActiveUserBooksStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM book_transactions WHERE user_id = ? AND status = 'issued'"
  );
  const decrementBookStmt = db.prepare(
    'UPDATE books SET available_copies = available_copies - 1 WHERE id = ? AND available_copies > 0'
  );
  const incrementBookStmt = db.prepare(
    'UPDATE books SET available_copies = MIN(total_copies, available_copies + 1) WHERE id = ?'
  );
  const insertTransactionStmt = db.prepare(`
    INSERT INTO book_transactions (user_id, book_id, issue_date, due_date, reissue_count, status)
    VALUES (?, ?, ?, ?, 0, 'issued')
  `);
  const markReturnedStmt = db.prepare(`
    UPDATE book_transactions
    SET status = 'returned', return_date = ?, updated_at = ?
    WHERE id = ? AND status = 'issued'
  `);
  const updateReissueStmt = db.prepare(`
    UPDATE book_transactions
    SET due_date = ?, reissue_count = reissue_count + 1, updated_at = ?
    WHERE id = ? AND status = 'issued'
  `);

  router.get('/my', requireAuth, (req, res) => {
    const status = cleanString(req.query.status);
    const conditions = ['t.user_id = ?'];
    const params = [req.user.id];

    if (status === 'issued' || status === 'returned') {
      conditions.push('t.status = ?');
      params.push(status);
    }

    const sql = `${TRANSACTION_SELECT} WHERE ${conditions.join(' AND ')} ORDER BY t.issue_date DESC, t.id DESC`;
    const rows = db.prepare(sql).all(...params);

    return res.json({
      transactions: rows.map((row) => formatTransaction(row, config.maxReissues))
    });
  });

  router.get('/', requireAuth, requireLibrarian, (req, res) => {
    const status = cleanString(req.query.status);
    const q = cleanString(req.query.q);

    const conditions = [];
    const params = [];

    if (status === 'issued' || status === 'returned') {
      conditions.push('t.status = ?');
      params.push(status);
    }

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        '(u.name LIKE ? OR u.email LIKE ? OR u.institute_id LIKE ? OR b.title LIKE ? OR b.isbn LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `${TRANSACTION_SELECT} ${whereClause} ORDER BY t.issue_date DESC, t.id DESC`;
    const rows = db.prepare(sql).all(...params);

    return res.json({
      transactions: rows.map((row) => formatTransaction(row, config.maxReissues))
    });
  });

  const issueBookTx = db.transaction((userId, bookId) => {
    const book = findBookByIdStmt.get(bookId);
    if (!book) {
      throw new HttpError(404, 'Book record not found.');
    }

    if (book.available_copies <= 0) {
      throw new HttpError(409, 'This book is currently unavailable. All copies are issued.');
    }

    const alreadyIssued = findActiveUserBookStmt.get(userId, bookId);
    if (alreadyIssued) {
      throw new HttpError(409, 'You already have an active issued copy of this book.');
    }

    const { count: activeCount } = countActiveUserBooksStmt.get(userId);
    if (activeCount >= config.maxActiveBooks) {
      throw new HttpError(
        409,
        `Borrow limit reached. You may have at most ${config.maxActiveBooks} books issued at once.`
      );
    }

    const updateResult = decrementBookStmt.run(bookId);
    if (updateResult.changes === 0) {
      throw new HttpError(409, 'This book is currently unavailable.');
    }

    const now = new Date();
    const dueDate = new Date(now.getTime() + config.loanDays * MS_PER_DAY);
    const insertResult = insertTransactionStmt.run(
      userId,
      bookId,
      now.toISOString(),
      dueDate.toISOString()
    );

    return findTransactionByIdStmt.get(insertResult.lastInsertRowid);
  });

  router.post('/issue', requireAuth, (req, res) => {
    const bookId = parsePositiveId(req.body?.bookId);
    if (!bookId) {
      return res.status(400).json({ error: 'A valid bookId is required.' });
    }

    try {
      const txRow = issueBookTx(req.user.id, bookId);
      return res.status(201).json({
        message: `Book "${txRow.book_title}" issued successfully.`,
        transaction: formatTransaction(txRow, config.maxReissues)
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      throw err;
    }
  });

  const returnBookTx = db.transaction((transactionId, actor) => {
    const tx = findTransactionByIdStmt.get(transactionId);
    if (!tx) {
      throw new HttpError(404, 'Transaction record not found.');
    }

    if (tx.user_id !== actor.id && actor.role !== 'librarian') {
      throw new HttpError(403, 'You are not authorized to return this book transaction.');
    }

    if (tx.status !== 'issued') {
      throw new HttpError(400, 'This book has already been returned.');
    }

    const nowIso = new Date().toISOString();
    markReturnedStmt.run(nowIso, nowIso, transactionId);
    incrementBookStmt.run(tx.book_id);

    return findTransactionByIdStmt.get(transactionId);
  });

  router.post('/:id/return', requireAuth, (req, res) => {
    const transactionId = parsePositiveId(req.params.id);
    if (!transactionId) {
      return res.status(400).json({ error: 'Invalid transaction ID.' });
    }

    try {
      const txRow = returnBookTx(transactionId, req.user);
      return res.json({
        message: `Book "${txRow.book_title}" returned successfully.`,
        transaction: formatTransaction(txRow, config.maxReissues)
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      throw err;
    }
  });

  const reissueBookTx = db.transaction((transactionId, actor) => {
    const tx = findTransactionByIdStmt.get(transactionId);
    if (!tx) {
      throw new HttpError(404, 'Transaction record not found.');
    }

    if (tx.user_id !== actor.id && actor.role !== 'librarian') {
      throw new HttpError(403, 'You are not authorized to re-issue this book transaction.');
    }

    if (tx.status !== 'issued') {
      throw new HttpError(400, 'Only currently issued books can be re-issued.');
    }

    if (tx.reissue_count >= config.maxReissues) {
      throw new HttpError(
        400,
        `Re-issue limit reached. A book can only be re-issued ${config.maxReissues} times.`
      );
    }

    const nowMs = Date.now();
    const currentDueMs = new Date(tx.due_date).getTime();
    const baseMs = Math.max(nowMs, Number.isFinite(currentDueMs) ? currentDueMs : nowMs);
    const newDueIso = new Date(baseMs + config.loanDays * MS_PER_DAY).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    updateReissueStmt.run(newDueIso, nowIso, transactionId);
    return findTransactionByIdStmt.get(transactionId);
  });

  router.post('/:id/reissue', requireAuth, (req, res) => {
    const transactionId = parsePositiveId(req.params.id);
    if (!transactionId) {
      return res.status(400).json({ error: 'Invalid transaction ID.' });
    }

    try {
      const txRow = reissueBookTx(transactionId, req.user);
      return res.json({
        message: `Book "${txRow.book_title}" re-issued successfully.`,
        transaction: formatTransaction(txRow, config.maxReissues)
      });
    } catch (err) {
      if (err instanceof HttpError) {
        return res.status(err.status).json({ error: err.message });
      }
      throw err;
    }
  });

  return router;
}
