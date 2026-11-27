import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import bcrypt from 'bcrypt';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/database.js';
import { validateRegistrationInput } from '../src/utils/validators.js';

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--') && i + 1 < argv.length) {
      const key = arg.slice(2);
      parsed[key] = argv[i + 1];
      i += 1;
    }
  }
  return parsed;
}

async function promptForMissing(initial) {
  const rl = readline.createInterface({ input, output });
  try {
    const name = initial.name || (await rl.question('Librarian full name: '));
    const email = initial.email || (await rl.question('Librarian email: '));
    const instituteId =
      initial.instituteId || (await rl.question('Librarian Institute ID (e.g. LIB001): '));
    const password =
      initial.password || (await rl.question('Librarian password (min 6 chars): '));
    return { name, email, instituteId, password };
  } finally {
    rl.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const initial = {
    name: args.name || process.env.LIBRARIAN_NAME || '',
    email: args.email || process.env.LIBRARIAN_EMAIL || '',
    instituteId: args['institute-id'] || process.env.LIBRARIAN_INSTITUTE_ID || '',
    password: args.password || process.env.LIBRARIAN_PASSWORD || ''
  };

  const hasAllProvided =
    initial.name && initial.email && initial.instituteId && initial.password;
  const credentials = hasAllProvided ? initial : await promptForMissing(initial);

  const validation = validateRegistrationInput(credentials);
  if (!validation.valid) {
    console.error('Validation failed:');
    for (const err of validation.errors) {
      console.error(`- ${err}`);
    }
    process.exit(1);
  }

  const config = loadConfig();
  const db = createDatabase(config.dbPath);

  try {
    const existingByEmail = db
      .prepare('SELECT id, role FROM users WHERE lower(email) = lower(?)')
      .get(validation.data.email);
    const existingById = db
      .prepare('SELECT id, role FROM users WHERE upper(institute_id) = upper(?)')
      .get(validation.data.instituteId);

    if (existingByEmail || existingById) {
      console.error('A user with that email or Institute ID already exists.');
      process.exit(1);
    }

    const passwordHash = await bcrypt.hash(validation.data.password, 10);
    const result = db
      .prepare(
        `INSERT INTO users (name, email, institute_id, password_hash, role)
         VALUES (?, ?, ?, ?, 'librarian')`
      )
      .run(
        validation.data.name,
        validation.data.email,
        validation.data.instituteId,
        passwordHash
      );

    console.log(
      `Librarian account created successfully (ID: ${result.lastInsertRowid}, Email: ${validation.data.email}, Institute ID: ${validation.data.instituteId}).`
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Failed to create librarian account:', err.message);
  process.exit(1);
});
