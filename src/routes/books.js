import express from 'express';
import { cleanString, parsePositiveId, validateBookInput } from '../utils/validators.js';

export function formatBook(row) {
  return {
    id: row.id,
    title: row.title,
    author: row.author,
    isbn: row.isbn,
    category: row.category,
    publisher: row.publisher,
    publicationYear: row.publication_year,
    totalCopies: row.total_copies,
    availableCopies: row.available_copies,
    createdAt: row.created_at
  };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createBooksRouter(db, { requireAuth, requireLibrarian }) {
  const router = express.Router();

  const findByIdStmt = db.prepare('SELECT * FROM books WHERE id = ?');
  const findByIsbnStmt = db.prepare('SELECT * FROM books WHERE upper(isbn) = upper(?)');
  const insertBookStmt = db.prepare(`
    INSERT INTO books (
      title, author, isbn, category, publisher, publication_year, total_copies, available_copies
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const listCategoriesStmt = db.prepare(
    'SELECT DISTINCT category FROM books ORDER BY category COLLATE NOCASE ASC'
  );
  const countActiveIssuedStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM book_transactions WHERE book_id = ? AND status = 'issued'"
  );
  const deleteReturnedTxStmt = db.prepare(
    "DELETE FROM book_transactions WHERE book_id = ? AND status = 'returned'"
  );
  const deleteBookStmt = db.prepare('DELETE FROM books WHERE id = ?');

  router.get('/', requireAuth, (req, res) => {
    const q = cleanString(req.query.q);
    const category = cleanString(req.query.category);
    const availableOnly = req.query.availableOnly === 'true';

    const conditions = [];
    const params = [];

    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        '(title LIKE ? OR author LIKE ? OR isbn LIKE ? OR category LIKE ? OR publisher LIKE ?)'
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    if (category && category !== 'all') {
      conditions.push('lower(category) = lower(?)');
      params.push(category);
    }

    if (availableOnly) {
      conditions.push('available_copies > 0');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `SELECT * FROM books ${whereClause} ORDER BY title COLLATE NOCASE ASC, id DESC`;

    const rows = db.prepare(sql).all(...params);
    const categories = listCategoriesStmt.all().map((row) => row.category);

    return res.json({
      books: rows.map(formatBook),
      categories
    });
  });

  router.get('/:id', requireAuth, (req, res) => {
    const bookId = parsePositiveId(req.params.id);
    if (!bookId) {
      return res.status(400).json({ error: 'Invalid book ID.' });
    }

    const row = findByIdStmt.get(bookId);
    if (!row) {
      return res.status(404).json({ error: 'Book record not found.' });
    }

    return res.json({ book: formatBook(row) });
  });

  router.post('/', requireAuth, requireLibrarian, (req, res) => {
    const validation = validateBookInput(req.body);
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
    }

    const { title, author, isbn, category, publisher, publicationYear, totalCopies } =
      validation.data;

    if (findByIsbnStmt.get(isbn)) {
      return res.status(409).json({
        error: 'A book record with this ISBN already exists.'
      });
    }

    const result = insertBookStmt.run(
      title,
      author,
      isbn,
      category,
      publisher,
      publicationYear,
      totalCopies,
      totalCopies
    );

    const createdBook = findByIdStmt.get(result.lastInsertRowid);
    return res.status(201).json({
      message: 'Book record added successfully.',
      book: formatBook(createdBook)
    });
  });

  const deleteBookSafely = db.transaction((bookId) => {
    const book = findByIdStmt.get(bookId);
    if (!book) {
      throw new HttpError(404, 'Book record not found.');
    }

    const { count: activeCount } = countActiveIssuedStmt.get(bookId);
    if (activeCount > 0) {
      throw new HttpError(
        409,
        `Cannot delete "${book.title}" because ${activeCount} ${
          activeCount === 1 ? 'copy is' : 'copies are'
        } currently issued.`
      );
    }

    deleteReturnedTxStmt.run(bookId);
    deleteBookStmt.run(bookId);
    return book;
  });

  router.delete('/:id', requireAuth, requireLibrarian, (req, res) => {
    const bookId = parsePositiveId(req.params.id);
    if (!bookId) {
      return res.status(400).json({ error: 'Invalid book ID.' });
    }

    try {
      const deletedBook = deleteBookSafely(bookId);
      return res.json({
        message: `Book "${deletedBook.title}" deleted successfully.`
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
