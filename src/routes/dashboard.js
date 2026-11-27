import express from 'express';
import { formatTransaction } from './transactions.js';

export function createDashboardRouter(db, config, { requireAuth, requireLibrarian }) {
  const router = express.Router();

  router.get('/user', requireAuth, (req, res) => {
    const bookStats = db
      .prepare(
        `SELECT
          COUNT(*) AS totalTitles,
          COALESCE(SUM(CASE WHEN available_copies > 0 THEN 1 ELSE 0 END), 0) AS availableTitles
         FROM books`
      )
      .get();

    const userTxRows = db
      .prepare(
        `SELECT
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
         WHERE t.user_id = ?
         ORDER BY t.issue_date DESC, t.id DESC`
      )
      .all(req.user.id);

    const formatted = userTxRows.map((row) => formatTransaction(row, config.maxReissues));
    const activeTransactions = formatted.filter((tx) => tx.status === 'issued');
    const returnedCount = formatted.filter((tx) => tx.status === 'returned').length;
    const overdueCount = activeTransactions.filter((tx) => tx.isOverdue).length;

    return res.json({
      stats: {
        totalTitles: bookStats.totalTitles,
        availableTitles: bookStats.availableTitles,
        activeIssuedCount: activeTransactions.length,
        overdueCount,
        returnedCount,
        maxActiveBooks: config.maxActiveBooks,
        loanDays: config.loanDays,
        maxReissues: config.maxReissues
      },
      activeTransactions
    });
  });

  router.get('/librarian', requireAuth, requireLibrarian, (req, res) => {
    const bookTotals = db
      .prepare(
        `SELECT
          COUNT(*) AS totalTitles,
          COALESCE(SUM(total_copies), 0) AS totalCopies,
          COALESCE(SUM(available_copies), 0) AS availableCopies
         FROM books`
      )
      .get();

    const userTotals = db
      .prepare(
        `SELECT
          COUNT(*) AS totalUsers,
          COALESCE(SUM(CASE WHEN role = 'member' THEN 1 ELSE 0 END), 0) AS memberCount,
          COALESCE(SUM(CASE WHEN role = 'librarian' THEN 1 ELSE 0 END), 0) AS librarianCount
         FROM users`
      )
      .get();

    const activeRows = db
      .prepare("SELECT due_date FROM book_transactions WHERE status = 'issued'")
      .all();

    const totalTransactions = db
      .prepare('SELECT COUNT(*) AS count FROM book_transactions')
      .get().count;

    const nowMs = Date.now();
    const overdueCount = activeRows.filter(
      (row) => new Date(row.due_date).getTime() < nowMs
    ).length;

    return res.json({
      stats: {
        totalTitles: bookTotals.totalTitles,
        totalCopies: bookTotals.totalCopies,
        availableCopies: bookTotals.availableCopies,
        issuedCopies: activeRows.length,
        overdueCount,
        totalUsers: userTotals.totalUsers,
        memberCount: userTotals.memberCount,
        librarianCount: userTotals.librarianCount,
        totalTransactions
      }
    });
  });

  return router;
}
