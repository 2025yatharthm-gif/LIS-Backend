import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';
import { SAMPLE_BOOKS, seedSampleBooks } from '../scripts/seedBooks.js';

describe('Institute Library Information System API', () => {
  let db;
  let app;
  let memberToken;
  let secondMemberToken;
  let librarianToken;
  let addedBookId;
  let singleCopyBookId;
  let issuedTxId;

  const testConfig = {
    jwtSecret: 'test-jwt-secret-key',
    jwtExpiresIn: '1h',
    loanDays: 14,
    maxReissues: 2,
    maxActiveBooks: 5,
    corsOrigin: '*'
  };

  before(async () => {
    db = createDatabase(':memory:');
    app = createApp(db, testConfig);

    // Seed initial librarian account directly for test isolation
    const librarianHash = await bcrypt.hash('LibrarianPass123!', 10);
    db.prepare(
      `INSERT INTO users (name, email, institute_id, password_hash, role)
       VALUES (?, ?, ?, ?, 'librarian')`
    ).run('Chief Librarian', 'librarian@institute.edu', 'LIB001', librarianHash);
  });

  after(() => {
    db.close();
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request(app).get('/api/books');
    assert.equal(res.status, 401);
  });

  it('registers a new member, hashes password with bcrypt, and rejects privilege escalation', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Aarav Patel',
      email: 'aarav@institute.edu',
      instituteId: 'CS2026-01',
      password: 'Password123',
      role: 'librarian'
    });

    assert.equal(res.status, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'member');
    assert.equal(res.body.user.instituteId, 'CS2026-01');
    assert.equal(res.body.user.password_hash, undefined);

    const dbUser = db
      .prepare('SELECT password_hash, role FROM users WHERE email = ?')
      .get('aarav@institute.edu');
    assert.equal(dbUser.role, 'member');
    assert.ok(dbUser.password_hash.startsWith('$2'));

    memberToken = res.body.token;
  });

  it('prevents duplicate email or institute ID registration', async () => {
    const dupEmail = await request(app).post('/api/auth/register').send({
      name: 'Duplicate User',
      email: 'aarav@institute.edu',
      instituteId: 'CS2026-99',
      password: 'Password123'
    });
    assert.equal(dupEmail.status, 409);

    const dupId = await request(app).post('/api/auth/register').send({
      name: 'Duplicate ID User',
      email: 'other@institute.edu',
      instituteId: 'cs2026-01',
      password: 'Password123'
    });
    assert.equal(dupId.status, 409);
  });

  it('logs in registered member and librarian, and rejects invalid credentials', async () => {
    const badLogin = await request(app).post('/api/auth/login').send({
      identifier: 'aarav@institute.edu',
      password: 'WrongPassword'
    });
    assert.equal(badLogin.status, 401);

    const memberLogin = await request(app).post('/api/auth/login').send({
      identifier: 'CS2026-01',
      password: 'Password123'
    });
    assert.equal(memberLogin.status, 200);
    assert.equal(memberLogin.body.user.email, 'aarav@institute.edu');

    const libLogin = await request(app).post('/api/auth/login').send({
      identifier: 'librarian@institute.edu',
      password: 'LibrarianPass123!'
    });
    assert.equal(libLogin.status, 200);
    assert.equal(libLogin.body.user.role, 'librarian');
    librarianToken = libLogin.body.token;

    const secondMemberRes = await request(app).post('/api/auth/register').send({
      name: 'Priya Verma',
      email: 'priya@institute.edu',
      instituteId: 'EC2026-02',
      password: 'Password123'
    });
    assert.equal(secondMemberRes.status, 201);
    secondMemberToken = secondMemberRes.body.token;
  });

  it('restricts librarian endpoints to authorized librarians', async () => {
    const addRes = await request(app)
      .post('/api/books')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        title: 'Unauthorized Book',
        author: 'Someone',
        isbn: '978-0000000001',
        category: 'General',
        totalCopies: 2
      });
    assert.equal(addRes.status, 403);

    const dashRes = await request(app)
      .get('/api/dashboard/librarian')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(dashRes.status, 403);

    const txRes = await request(app)
      .get('/api/transactions')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(txRes.status, 403);
  });

  it('allows librarian to add book records and validates inputs', async () => {
    const invalidRes = await request(app)
      .post('/api/books')
      .set('Authorization', `Bearer ${librarianToken}`)
      .send({
        title: '',
        author: 'Cormen',
        isbn: 'bad',
        category: 'CS',
        totalCopies: 0
      });
    assert.equal(invalidRes.status, 400);

    const addOne = await request(app)
      .post('/api/books')
      .set('Authorization', `Bearer ${librarianToken}`)
      .send({
        title: 'Introduction to Algorithms',
        author: 'Thomas H. Cormen',
        isbn: '978-0262046305',
        category: 'Computer Science',
        publisher: 'MIT Press',
        publicationYear: 2022,
        totalCopies: 3
      });
    assert.equal(addOne.status, 201);
    assert.equal(addOne.body.book.availableCopies, 3);
    addedBookId = addOne.body.book.id;

    const addTwo = await request(app)
      .post('/api/books')
      .set('Authorization', `Bearer ${librarianToken}`)
      .send({
        title: 'Operating System Concepts',
        author: 'Abraham Silberschatz',
        isbn: '978-1119800361',
        category: 'Systems',
        publisher: 'Wiley',
        publicationYear: 2018,
        totalCopies: 1
      });
    assert.equal(addTwo.status, 201);
    singleCopyBookId = addTwo.body.book.id;

    const dupIsbn = await request(app)
      .post('/api/books')
      .set('Authorization', `Bearer ${librarianToken}`)
      .send({
        title: 'Duplicate ISBN Book',
        author: 'Someone',
        isbn: '978-0262046305',
        category: 'Computer Science',
        totalCopies: 1
      });
    assert.equal(dupIsbn.status, 409);
  });

  it('searches books by query, category, and availability', async () => {
    const searchByTitle = await request(app)
      .get('/api/books?q=Algorithms')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(searchByTitle.status, 200);
    assert.equal(searchByTitle.body.books.length, 1);
    assert.equal(searchByTitle.body.books[0].isbn, '978-0262046305');

    const searchByCategory = await request(app)
      .get('/api/books?category=Systems')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(searchByCategory.status, 200);
    assert.equal(searchByCategory.body.books.length, 1);
    assert.equal(searchByCategory.body.books[0].title, 'Operating System Concepts');
  });

  it('issues a book, updates availability, and prevents issuing unavailable books', async () => {
    const issueRes = await request(app)
      .post('/api/transactions/issue')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ bookId: singleCopyBookId });
    assert.equal(issueRes.status, 201);
    assert.equal(issueRes.body.transaction.status, 'issued');
    issuedTxId = issueRes.body.transaction.id;

    // Book now has 0 available copies
    const bookRes = await request(app)
      .get(`/api/books/${singleCopyBookId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(bookRes.body.book.availableCopies, 0);

    // Filter availableOnly=true excludes the 0-copy book
    const availList = await request(app)
      .get('/api/books?availableOnly=true')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(availList.body.books.some((b) => b.id === singleCopyBookId), false);

    // Second member cannot issue an unavailable book
    const unavailableRes = await request(app)
      .post('/api/transactions/issue')
      .set('Authorization', `Bearer ${secondMemberToken}`)
      .send({ bookId: singleCopyBookId });
    assert.equal(unavailableRes.status, 409);
  });

  it('prevents deleting a book with active issued copies', async () => {
    const deleteActiveRes = await request(app)
      .delete(`/api/books/${singleCopyBookId}`)
      .set('Authorization', `Bearer ${librarianToken}`);
    assert.equal(deleteActiveRes.status, 409);
  });

  it('re-issues a book up to max limit and blocks unauthorized users', async () => {
    const unauthorizedReissue = await request(app)
      .post(`/api/transactions/${issuedTxId}/reissue`)
      .set('Authorization', `Bearer ${secondMemberToken}`);
    assert.equal(unauthorizedReissue.status, 403);

    const reissue1 = await request(app)
      .post(`/api/transactions/${issuedTxId}/reissue`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(reissue1.status, 200);
    assert.equal(reissue1.body.transaction.reissueCount, 1);

    const reissue2 = await request(app)
      .post(`/api/transactions/${issuedTxId}/reissue`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(reissue2.status, 200);
    assert.equal(reissue2.body.transaction.reissueCount, 2);
    assert.equal(reissue2.body.transaction.canReissue, false);

    const reissue3 = await request(app)
      .post(`/api/transactions/${issuedTxId}/reissue`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(reissue3.status, 400);
  });

  it('returns an issued book, restores availability, and allows librarian deletion afterward', async () => {
    const unauthorizedReturn = await request(app)
      .post(`/api/transactions/${issuedTxId}/return`)
      .set('Authorization', `Bearer ${secondMemberToken}`);
    assert.equal(unauthorizedReturn.status, 403);

    const returnRes = await request(app)
      .post(`/api/transactions/${issuedTxId}/return`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(returnRes.status, 200);
    assert.equal(returnRes.body.transaction.status, 'returned');
    assert.ok(returnRes.body.transaction.returnDate);

    // Returning a second time fails
    const doubleReturn = await request(app)
      .post(`/api/transactions/${issuedTxId}/return`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(doubleReturn.status, 400);

    // Availability restored
    const bookRes = await request(app)
      .get(`/api/books/${singleCopyBookId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(bookRes.body.book.availableCopies, 1);

    // Member cannot delete book
    const memberDelete = await request(app)
      .delete(`/api/books/${singleCopyBookId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(memberDelete.status, 403);

    // Librarian can delete once no copies are issued
    const libDelete = await request(app)
      .delete(`/api/books/${singleCopyBookId}`)
      .set('Authorization', `Bearer ${librarianToken}`);
    assert.equal(libDelete.status, 200);

    const deletedCheck = await request(app)
      .get(`/api/books/${singleCopyBookId}`)
      .set('Authorization', `Bearer ${librarianToken}`);
    assert.equal(deletedCheck.status, 404);
  });

  it('returns accurate user and librarian dashboard summaries', async () => {
    const userDash = await request(app)
      .get('/api/dashboard/user')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(userDash.status, 200);
    assert.equal(userDash.body.stats.totalTitles, 1);
    assert.equal(userDash.body.stats.activeIssuedCount, 0);

    const libDash = await request(app)
      .get('/api/dashboard/librarian')
      .set('Authorization', `Bearer ${librarianToken}`);
    assert.equal(libDash.status, 200);
    assert.equal(libDash.body.stats.totalTitles, 1);
    assert.equal(libDash.body.stats.totalCopies, 3);
    assert.equal(libDash.body.stats.availableCopies, 3);
    assert.equal(libDash.body.stats.totalUsers, 3);
    assert.ok(addedBookId > 0);
  });

  it('seeds sample books idempotently without overwriting existing records', async () => {
    // 978-0262046305 (Introduction to Algorithms) already exists from earlier test with 3 copies
    const firstSeed = seedSampleBooks(db, SAMPLE_BOOKS);
    assert.equal(firstSeed.inserted, SAMPLE_BOOKS.length - 1);
    assert.equal(firstSeed.skipped, 1);

    // Existing record was preserved (not overwritten from 3 to 5 copies)
    const existingBook = await request(app)
      .get(`/api/books/${addedBookId}`)
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(existingBook.status, 200);
    assert.equal(existingBook.body.book.totalCopies, 3);

    // Second run inserts nothing and skips all
    const secondSeed = seedSampleBooks(db, SAMPLE_BOOKS);
    assert.equal(secondSeed.inserted, 0);
    assert.equal(secondSeed.skipped, SAMPLE_BOOKS.length);

    // Books appear cleanly in search and categories
    const searchRes = await request(app)
      .get('/api/books?category=Networking')
      .set('Authorization', `Bearer ${memberToken}`);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.books.length, 3);
    assert.ok(searchRes.body.categories.includes('Mathematics'));
    assert.ok(searchRes.body.categories.includes('General Knowledge'));
  });
});
