import dotenv from "dotenv";

dotenv.config();

import express from 'express';
import jwt from 'jsonwebtoken';
import { CompactEncrypt, importJWK } from 'jose';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import cookieParser from 'cookie-parser';
import serverless from 'serverless-http';

const app = express();
app.use(express.json());
app.use(cookieParser());

const CLIENT_ID       = process.env.clientId;
const CLIENT_SECRET   = process.env.clientSecret;
const IDENTITY_SALT   = process.env.identitySalt;
const COOKIE_SECRET   = process.env.cookieSecret;
const ALLOWED_ORIGINS = process.env.allowedOrigins?.split(',') || [];
const KORE_JWK        = JSON.parse(process.env.koreJwk || '{}');

// ── One binding cookie per support region ────────────────────────────
// Support sends { region: "us" | "gb" } → kore_binding_us / kore_binding_gb
// Ecommerce sends no region           → kore_binding (unchanged behaviour)
const SUPPORT_REGIONS = ['us', 'gb'];

function bindingCookieName(req) {
  const region = String(req.body?.region || '').toLowerCase();
  return SUPPORT_REGIONS.includes(region)
    ? `kore_binding_${region}`
    : 'kore_binding';
}

// Partitioned (CHIPS) cookie: the backend (onrender.com) is a different site
// from the page (jbl.com), so this is a third-party cookie. Without
// "Partitioned", Incognito / Safari / Firefox drop it and /get-jwt returns 401.
const BINDING_MAX_AGE_SEC = 30 * 24 * 60 * 60;

function setBindingCookie(res, name, value) {
  res.append(
    'Set-Cookie',
    `${name}=${value}; Max-Age=${BINDING_MAX_AGE_SEC}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearBindingCookie(res, name) {
  // Must also say "Partitioned", otherwise the browser will not delete it
  res.append(
    'Set-Cookie',
    `${name}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

// Old (non-partitioned) options, kept for reference:
// const BINDING_COOKIE_OPTIONS = {
//   httpOnly: true,
//   secure: true,
//   sameSite: 'None',
//   path: '/',
// };
// ─────────────────────────────────────────────────────────────────────

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  } else if (origin) {
    return res.status(403).json({ error: 'CORS_ORIGIN_NOT_ALLOWED' });
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.post('/start-session', (req, res) => {
  const { fp } = req.body;

  if (!fp) {
    return res.status(400).json({ error: 'Fingerprint required' });
  }

  const streamId = uuidv4();
  const identity = crypto
    .createHash('sha256')
    .update(`${fp}:${streamId}:${IDENTITY_SALT}`)
    .digest('hex');

  const fpHash = crypto
    .createHash('sha256')
    .update(fp)
    .digest('hex');

  const cookiePayload = jwt.sign(
    { identity, fpHash, streamId },
    COOKIE_SECRET,
    { expiresIn: '30d' }
  );

  // res.cookie(bindingCookieName(req), cookiePayload, {
  //   ...BINDING_COOKIE_OPTIONS,
  //   maxAge: 30 * 24 * 60 * 60 * 1000,
  // });
  setBindingCookie(res, bindingCookieName(req), cookiePayload);

  res.status(200).json({ success: true });
});

app.post('/get-jwt', async (req, res) => {
  const { fp } = req.body;
  const bindingCookie = req.cookies[bindingCookieName(req)];

  if (!fp) {
    return res.status(400).json({ error: 'Fingerprint required' });
  }

  if (!bindingCookie) {
    return res.status(401).json({ error: 'FP_SESSION_REQUIRED' });
  }

  let cookieData;
  try {
    cookieData = jwt.verify(bindingCookie, COOKIE_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'FP_SESSION_INVALID' });
  }

  const fpHash = crypto.createHash('sha256').update(fp).digest('hex');
  if (fpHash !== cookieData.fpHash) {
    return res.status(401).json({ error: 'FP_SESSION_MISMATCH' });
  }

  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub:         cookieData.identity,
    iss:         CLIENT_ID,
    appId:       CLIENT_ID,
    iat:         now,
    exp:         now + (55 * 60),
    jti:         uuidv4(),
    isAnonymous: false
  };

  try {
    let finalToken;

    if (KORE_JWK && KORE_JWK.kty) {
      const korePublicKey = await importJWK(KORE_JWK, 'RSA-OAEP');
      const signedJWT     = jwt.sign(claims, CLIENT_SECRET, { algorithm: 'HS256' });
      finalToken = await new CompactEncrypt(new TextEncoder().encode(signedJWT))
        .setProtectedHeader({
          alg: 'RSA-OAEP',
          enc: 'A256GCM',
          cty: 'JWT',
          kid: KORE_JWK.kid
        })
        .encrypt(korePublicKey);
    } else {
      finalToken = jwt.sign(claims, CLIENT_SECRET, { algorithm: 'HS256' });
    }

    res.status(200).json({ jwt: finalToken });

  } catch (err) {
    console.error('JWT generation failed:', err);
    res.status(500).json({ error: 'Token generation failed' });
  }
});

app.post('/end-session', (req, res) => {
  const cookieName = bindingCookieName(req);
  const bindingCookie = req.cookies[cookieName];

  if (!bindingCookie) {
    return res.status(400).json({ error: 'NO_SESSION' });
  }

  try {
    jwt.verify(bindingCookie, COOKIE_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'INVALID_SESSION' });
  }

  // res.clearCookie(cookieName, BINDING_COOKIE_OPTIONS);
  clearBindingCookie(res, cookieName);

  res.status(200).json({ success: true });
});

app.get('/', (req, res) => {
  res.json({ message: 'JWT Service running' });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`JWT service running on http://localhost:${PORT}`);
});