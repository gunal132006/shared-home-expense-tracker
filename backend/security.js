const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const DEFAULT_ALLOWED_ORIGINS = [
  'https://shared-home-expense-tracker.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

function getAllowedOrigins() {
  const configured = [];
  if (process.env.FRONTEND_URL) {
    configured.push(process.env.FRONTEND_URL.trim().replace(/\/+$/, ''));
  }
  if (process.env.ALLOWED_ORIGINS) {
    process.env.ALLOWED_ORIGINS.split(',').forEach((o) => {
      const clean = o.trim().replace(/\/+$/, '');
      if (clean) configured.push(clean);
    });
  }
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]);
}

function createCorsOptions() {
  const allowedOrigins = getAllowedOrigins();
  return {
    origin(origin, callback) {
      // Allow non-browser / same-origin requests with no Origin header (e.g., curl, server-to-server, TWA native checks)
      if (!origin) {
        return callback(null, true);
      }
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.has(normalized)) {
        return callback(null, normalized);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With'],
    credentials: true,
  };
}

function getAuthSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim()) {
    return process.env.AUTH_SECRET.trim();
  }
  if (process.env.HOUSEHOLD_PIN && process.env.HOUSEHOLD_PIN.trim()) {
    // Deterministic fallback derived from configured PIN + DB URL so tokens survive restarts if AUTH_SECRET wasn't set separately
    return crypto
      .createHash('sha256')
      .update(`homesplit:${process.env.HOUSEHOLD_PIN.trim()}:${process.env.DATABASE_URL || 'local'}`)
      .digest('hex');
  }
  return null;
}

function constantTimeCompare(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function signAuthToken() {
  const secret = getAuthSecret();
  if (!secret) return null;
  const now = Date.now();
  const payload = {
    scope: 'household',
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: payload.exp,
  };
}

function verifyAuthToken(token) {
  const secret = getAuthSecret();
  if (!secret) {
    return { valid: false, status: 503, error: 'Household security is not configured on server.' };
  }
  if (!token || typeof token !== 'string') {
    return { valid: false, status: 401, error: 'Authentication required. Please unlock with your Household PIN.' };
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, status: 403, error: 'Invalid authentication token format.' };
  }
  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  if (!constantTimeCompare(providedSig, expectedSig)) {
    return { valid: false, status: 403, error: 'Invalid authentication token signature.' };
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (payload.scope !== 'household') {
      return { valid: false, status: 403, error: 'Invalid token scope.' };
    }
    if (!payload.exp || Date.now() > payload.exp) {
      return { valid: false, status: 401, error: 'Session expired. Please enter your Household PIN again.' };
    }
    return { valid: true, payload };
  } catch (_err) {
    return { valid: false, status: 403, error: 'Malformed authentication token.' };
  }
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function requireHouseholdAuth(req, res, next) {
  if (!process.env.HOUSEHOLD_PIN || !process.env.HOUSEHOLD_PIN.trim()) {
    return res.status(503).json({
      error: 'Household PIN is not configured on the server. Set HOUSEHOLD_PIN in environment variables.',
    });
  }
  const token = extractBearerToken(req);
  const result = verifyAuthToken(token);
  if (!result.valid) {
    return res.status(result.status).json({ error: result.error });
  }
  req.householdAuth = result.payload;
  next();
}

const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 failed attempts per 15 minutes per IP
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many failed PIN attempts. Please try again in 15 minutes.' },
});

module.exports = {
  createCorsOptions,
  getAllowedOrigins,
  constantTimeCompare,
  signAuthToken,
  verifyAuthToken,
  extractBearerToken,
  requireHouseholdAuth,
  pinLimiter,
};
