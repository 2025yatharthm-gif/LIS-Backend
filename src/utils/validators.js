const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INSTITUTE_ID_REGEX = /^[A-Za-z0-9_-]{2,40}$/;
const ISBN_REGEX = /^[0-9Xx-]{10,20}$/;

export function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function validateRegistrationInput(body) {
  const errors = [];
  const name = cleanString(body?.name);
  const email = cleanString(body?.email).toLowerCase();
  const instituteId = cleanString(body?.instituteId).toUpperCase();
  const password = typeof body?.password === 'string' ? body.password : '';

  if (name.length < 2 || name.length > 100) {
    errors.push('Full name must be between 2 and 100 characters.');
  }
  if (!EMAIL_REGEX.test(email) || email.length > 120) {
    errors.push('Please provide a valid email address.');
  }
  if (!INSTITUTE_ID_REGEX.test(instituteId)) {
    errors.push(
      'Institute ID must be 2 to 40 characters using letters, numbers, hyphens, or underscores.'
    );
  }
  if (password.length < 6 || password.length > 128) {
    errors.push('Password must be between 6 and 128 characters.');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: { name, email, instituteId, password }
  };
}

export function validateLoginInput(body) {
  const errors = [];
  const identifier = cleanString(body?.identifier || body?.email);
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!identifier) {
    errors.push('Email or Institute ID is required.');
  }
  if (!password) {
    errors.push('Password is required.');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: { identifier, password }
  };
}

export function validateBookInput(body) {
  const errors = [];
  const title = cleanString(body?.title);
  const author = cleanString(body?.author);
  const isbn = cleanString(body?.isbn).toUpperCase();
  const category = cleanString(body?.category);
  const publisher = cleanString(body?.publisher);
  const totalCopiesRaw = body?.totalCopies;
  const yearRaw = body?.publicationYear;

  if (title.length < 1 || title.length > 200) {
    errors.push('Book title must be between 1 and 200 characters.');
  }
  if (author.length < 1 || author.length > 150) {
    errors.push('Author name must be between 1 and 150 characters.');
  }
  if (!ISBN_REGEX.test(isbn)) {
    errors.push('ISBN must be 10 to 20 characters (digits, hyphens, or X).');
  }
  if (category.length < 1 || category.length > 80) {
    errors.push('Category must be between 1 and 80 characters.');
  }
  if (publisher.length > 120) {
    errors.push('Publisher name must not exceed 120 characters.');
  }

  let publicationYear = null;
  if (yearRaw !== undefined && yearRaw !== null && String(yearRaw).trim() !== '') {
    const parsedYear = Number(yearRaw);
    const maxYear = new Date().getFullYear() + 1;
    if (!Number.isInteger(parsedYear) || parsedYear < 1450 || parsedYear > maxYear) {
      errors.push(`Publication year must be an integer between 1450 and ${maxYear}.`);
    } else {
      publicationYear = parsedYear;
    }
  }

  const totalCopies = Number(totalCopiesRaw);
  if (!Number.isInteger(totalCopies) || totalCopies < 1 || totalCopies > 10000) {
    errors.push('Total copies must be a whole number between 1 and 10000.');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: {
      title,
      author,
      isbn,
      category,
      publisher,
      publicationYear,
      totalCopies
    }
  };
}

export function parsePositiveId(rawId) {
  const parsed = Number(rawId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}
