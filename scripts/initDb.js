import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/database.js';

const config = loadConfig();
const db = createDatabase(config.dbPath);

const counts = {
  users: db.prepare('SELECT COUNT(*) AS count FROM users').get().count,
  books: db.prepare('SELECT COUNT(*) AS count FROM books').get().count,
  transactions: db.prepare('SELECT COUNT(*) AS count FROM book_transactions').get().count
};

db.close();

console.log(`Database initialized at: ${config.dbPath}`);
console.log(
  `Current records -> Users: ${counts.users}, Books: ${counts.books}, Transactions: ${counts.transactions}`
);
