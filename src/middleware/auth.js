import jwt from 'jsonwebtoken';

export function signAuthToken(user, config) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function createAuthMiddleware(db, config) {
  const findUserStmt = db.prepare(
    'SELECT id, name, email, institute_id, role, created_at FROM users WHERE id = ?'
  );

  function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication token is required.' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ error: 'Authentication token is required.' });
    }

    try {
      const payload = jwt.verify(token, config.jwtSecret);
      const user = findUserStmt.get(payload.sub);
      if (!user) {
        return res.status(401).json({ error: 'User account no longer exists.' });
      }
      req.user = user;
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired authentication token.' });
    }
  }

  function requireLibrarian(req, res, next) {
    if (!req.user || req.user.role !== 'librarian') {
      return res.status(403).json({
        error: 'Access denied. Librarian privileges are required for this action.'
      });
    }
    return next();
  }

  return { requireAuth, requireLibrarian };
}
