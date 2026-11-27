import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/database.js';

export const SAMPLE_BOOKS = [
  {
    title: 'Introduction to Algorithms',
    author: 'Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein',
    isbn: '978-0262046305',
    category: 'Computer Science',
    publisher: 'MIT Press',
    publicationYear: 2022,
    totalCopies: 5,
    availableCopies: 5
  },
  {
    title: 'Operating System Concepts',
    author: 'Abraham Silberschatz, Peter B. Galvin, Greg Gagne',
    isbn: '978-1119800361',
    category: 'Computer Science',
    publisher: 'Wiley',
    publicationYear: 2018,
    totalCopies: 4,
    availableCopies: 4
  },
  {
    title: 'Database System Concepts',
    author: 'Abraham Silberschatz, Henry F. Korth, S. Sudarshan',
    isbn: '978-0078022159',
    category: 'Computer Science',
    publisher: 'McGraw-Hill',
    publicationYear: 2019,
    totalCopies: 4,
    availableCopies: 4
  },
  {
    title: 'Computer Organization and Design',
    author: 'David A. Patterson, John L. Hennessy',
    isbn: '978-0128201091',
    category: 'Computer Science',
    publisher: 'Morgan Kaufmann',
    publicationYear: 2020,
    totalCopies: 3,
    availableCopies: 3
  },
  {
    title: 'Clean Code',
    author: 'Robert C. Martin',
    isbn: '978-0132350884',
    category: 'Programming',
    publisher: 'Prentice Hall',
    publicationYear: 2008,
    totalCopies: 6,
    availableCopies: 6
  },
  {
    title: 'The Pragmatic Programmer',
    author: 'David Thomas, Andrew Hunt',
    isbn: '978-0135957059',
    category: 'Programming',
    publisher: 'Addison-Wesley',
    publicationYear: 2019,
    totalCopies: 4,
    availableCopies: 4
  },
  {
    title: 'The C Programming Language',
    author: 'Brian W. Kernighan, Dennis M. Ritchie',
    isbn: '978-0131103627',
    category: 'Programming',
    publisher: 'Prentice Hall',
    publicationYear: 1988,
    totalCopies: 5,
    availableCopies: 5
  },
  {
    title: 'Effective Java',
    author: 'Joshua Bloch',
    isbn: '978-0134685991',
    category: 'Programming',
    publisher: 'Addison-Wesley',
    publicationYear: 2018,
    totalCopies: 3,
    availableCopies: 3
  },
  {
    title: 'Discrete Mathematics and Its Applications',
    author: 'Kenneth H. Rosen',
    isbn: '978-1259676512',
    category: 'Mathematics',
    publisher: 'McGraw-Hill',
    publicationYear: 2018,
    totalCopies: 5,
    availableCopies: 5
  },
  {
    title: 'Linear Algebra Done Right',
    author: 'Sheldon Axler',
    isbn: '978-3031410253',
    category: 'Mathematics',
    publisher: 'Springer',
    publicationYear: 2024,
    totalCopies: 4,
    availableCopies: 4
  },
  {
    title: 'Introduction to Probability',
    author: 'Joseph K. Blitzstein, Jessica Hwang',
    isbn: '978-1466575578',
    category: 'Mathematics',
    publisher: 'Chapman & Hall',
    publicationYear: 2019,
    totalCopies: 3,
    availableCopies: 3
  },
  {
    title: 'Calculus, Vol. 1',
    author: 'Tom M. Apostol',
    isbn: '978-0980232714',
    category: 'Mathematics',
    publisher: 'Wiley',
    publicationYear: 2007,
    totalCopies: 3,
    availableCopies: 3
  },
  {
    title: 'Computer Networking: A Top-Down Approach',
    author: 'James F. Kurose, Keith W. Ross',
    isbn: '978-0136681557',
    category: 'Networking',
    publisher: 'Pearson',
    publicationYear: 2021,
    totalCopies: 5,
    availableCopies: 5
  },
  {
    title: 'Computer Networks',
    author: 'Andrew S. Tanenbaum, David J. Wetherall',
    isbn: '978-0132126953',
    category: 'Networking',
    publisher: 'Pearson',
    publicationYear: 2011,
    totalCopies: 4,
    availableCopies: 4
  },
  {
    title: 'TCP/IP Illustrated, Volume 1: The Protocols',
    author: 'W. Richard Stevens',
    isbn: '978-0201633467',
    category: 'Networking',
    publisher: 'Addison-Wesley',
    publicationYear: 1994,
    totalCopies: 2,
    availableCopies: 2
  },
  {
    title: 'Sapiens: A Brief History of Humankind',
    author: 'Yuval Noah Harari',
    isbn: '978-0062316110',
    category: 'General Knowledge',
    publisher: 'Harper',
    publicationYear: 2015,
    totalCopies: 4,
    availableCopies: 4
  },
  {
    title: 'A Short History of Nearly Everything',
    author: 'Bill Bryson',
    isbn: '978-0767908184',
    category: 'General Knowledge',
    publisher: 'Broadway Books',
    publicationYear: 2004,
    totalCopies: 3,
    availableCopies: 3
  },
  {
    title: 'The Discovery of India',
    author: 'Jawaharlal Nehru',
    isbn: '978-0143031031',
    category: 'General Knowledge',
    publisher: 'Penguin Books',
    publicationYear: 2004,
    totalCopies: 3,
    availableCopies: 3
  }
];

export function seedSampleBooks(db, books = SAMPLE_BOOKS) {
  const findByIsbnStmt = db.prepare('SELECT id FROM books WHERE upper(isbn) = upper(?)');
  const insertBookStmt = db.prepare(`
    INSERT OR IGNORE INTO books (
      title, author, isbn, category, publisher, publication_year, total_copies, available_copies
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const runSeed = db.transaction((items) => {
    let inserted = 0;
    let skipped = 0;

    for (const book of items) {
      const normalizedIsbn = book.isbn.trim().toUpperCase();
      if (findByIsbnStmt.get(normalizedIsbn)) {
        skipped += 1;
        continue;
      }

      const result = insertBookStmt.run(
        book.title.trim(),
        book.author.trim(),
        normalizedIsbn,
        book.category.trim(),
        (book.publisher || '').trim(),
        book.publicationYear ?? null,
        book.totalCopies,
        book.availableCopies ?? book.totalCopies
      );

      if (result.changes > 0) {
        inserted += 1;
      } else {
        skipped += 1;
      }
    }

    return { inserted, skipped, totalCatalogCount: db.prepare('SELECT COUNT(*) AS count FROM books').get().count };
  });

  return runSeed(books);
}

const isMainModule =
  Boolean(process.argv[1]) &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMainModule) {
  const config = loadConfig();
  const db = createDatabase(config.dbPath);
  try {
    const summary = seedSampleBooks(db);
    console.log(
      `Seed completed at ${config.dbPath}: ${summary.inserted} inserted, ${summary.skipped} skipped (existing), ${summary.totalCatalogCount} total book(s) in catalog.`
    );
  } finally {
    db.close();
  }
}
