# JWT Service for Kore.ai

A lightweight JWT service built with **Node.js** and **Express.js** for Kore.ai applications. The service uses browser fingerprint binding and secure HttpOnly cookies to generate JWTs for authenticated sessions.

---

## Features

- Browser fingerprint-based session management
- Secure HttpOnly cookie authentication
- JWT generation for Kore.ai
- Supports multiple bot configurations (Dev & Prod)
- JWT encryption using Kore Public JWK
- Session termination endpoint
- CORS protection
- Environment-based configuration

---

## Tech Stack

- Node.js
- Express.js
- jsonwebtoken
- jose
- crypto
- uuid
- cookie-parser
- dotenv

---

## Installation

Clone the repository:

```bash
git clone <repository-url>
cd <repository-name>
```

Install dependencies:

```bash
npm install
```

Start the server:

```bash
npm start
```

or

```bash
npm run dev
```

---

## Environment Variables

Create a `.env` file in the project root.

```env
PORT=3000

identitySalt=YOUR_IDENTITY_SALT
cookieSecret=YOUR_COOKIE_SECRET

allowedOrigins=http://localhost:9000,https://your-domain.com

DEV_CLIENT_ID=YOUR_DEV_CLIENT_ID
DEV_CLIENT_SECRET=YOUR_DEV_CLIENT_SECRET

PROD_CLIENT_ID=YOUR_PROD_CLIENT_ID
PROD_CLIENT_SECRET=YOUR_PROD_CLIENT_SECRET

koreJwk={"kty":"RSA",...}
```

### Environment Variables

| Variable | Description |
|----------|-------------|
| PORT | Server port |
| identitySalt | Secret used for identity generation |
| cookieSecret | Secret used to sign cookies |
| allowedOrigins | Allowed frontend origins |
| DEV_CLIENT_ID | Development Bot Client ID |
| DEV_CLIENT_SECRET | Development Bot Client Secret |
| PROD_CLIENT_ID | Production Bot Client ID |
| PROD_CLIENT_SECRET | Production Bot Client Secret |
| koreJwk | Kore Public JWK used for JWT encryption |

---

# Authentication Flow

```
Browser
      │
      │ Generate Browser Fingerprint
      ▼

POST /start-session
      │
      │ Generate Identity
      │ Generate Stream ID
      │ Generate Fingerprint Hash
      ▼

Create HttpOnly Cookie
(kore_binding)

      │

POST /get-jwt
      │
      │ Validate Cookie
      │ Validate Fingerprint
      │ Generate JWT
      │ Encrypt JWT
      ▼

Return JWT

      │

Frontend authenticates with Kore.ai

      │

POST /end-session

      │

Remove Cookie
```

---

# API Endpoints

## 1. Start Session

Creates a browser-bound session.

### Endpoint

```
POST /start-session
```

### Request

```json
{
  "fp": "browser-fingerprint"
}
```

### Response

```json
{
  "success": true
}
```

This endpoint:

- Validates the fingerprint.
- Generates a unique stream ID.
- Generates a unique identity.
- Hashes the fingerprint.
- Stores the following data inside a signed HttpOnly cookie:

```json
{
  "identity": "...",
  "fpHash": "...",
  "streamId": "..."
}
```

---

## 2. Get JWT

Generates a JWT after validating the browser session.

### Endpoint

```
POST /get-jwt?app=dev
```

or

```
POST /get-jwt?app=prod
```

### Request

```json
{
  "fp": "browser-fingerprint"
}
```

### Response

```json
{
  "jwt": "<generated-jwt>"
}
```

### Possible Errors

| Status | Error |
|---------|-------|
|400|Fingerprint required|
|400|Invalid app|
|401|FP_SESSION_REQUIRED|
|401|FP_SESSION_INVALID|
|401|FP_SESSION_MISMATCH|
|500|Internal Server Error|

This endpoint:

- Reads the session cookie.
- Verifies the cookie signature.
- Verifies the browser fingerprint.
- Generates JWT claims.
- Signs the JWT.
- Encrypts the JWT using the Kore Public JWK.
- Returns the encrypted JWT.

---

## 3. End Session

Clears the browser session.

### Endpoint

```
POST /end-session
```

### Response

```json
{
  "success": true
}
```

### Possible Errors

| Status | Error |
|---------|-------|
|400|NO_SESSION|
|401|INVALID_SESSION|

---

## 4. Health Check

### Endpoint

```
GET /
```

### Response

```json
{
  "message": "JWT Service running"
}
```

---

# Security

## Browser Fingerprint

The browser fingerprint is hashed using SHA-256.

```
SHA256(fp)
```

---

## Identity Generation

A unique identity is generated using:

```
SHA256(
    fingerprint
    + streamId
    + identitySalt
)
```

---

## Session Cookie

Cookie Name

```
kore_binding
```

Cookie Content

```json
{
  "identity": "...",
  "fpHash": "...",
  "streamId": "..."
}
```

Cookie Configuration

```javascript
{
  httpOnly: true,
  secure: true,
  sameSite: "None",
  maxAge: 30 * 24 * 60 * 60 * 1000
}
```

- **httpOnly:** Prevents JavaScript from accessing the cookie.
- **secure:** Sends the cookie only over HTTPS.
- **sameSite: "None":** Allows the cookie to be sent with cross-site requests.
- **maxAge:** Cookie expires after 30 days.

---

## JWT Claims

The generated JWT contains:

```json
{
  "sub": "identity",
  "iss": "clientId",
  "appId": "clientId",
  "iat": "...",
  "exp": "...",
  "jti": "...",
  "isAnonymous": false
}
```

---

## JWT Encryption

The generated JWT is encrypted using the configured Kore Public JWK.

Encryption Algorithms:

- RSA-OAEP
- A256GCM

---

# CORS

Only requests from origins configured in:

```env
allowedOrigins
```

are allowed.

Requests from other origins receive:

```json
{
  "error": "CORS_ORIGIN_NOT_ALLOWED"
}
```

---

# Example Flow

```
Generate Browser Fingerprint
            │
            ▼
    POST /start-session
            │
            ▼
 Create HttpOnly Cookie
            │
            ▼
      POST /get-jwt
            │
            ▼
 Validate Cookie & Fingerprint
            │
            ▼
      Generate JWT
            │
            ▼
      Encrypt JWT
            │
            ▼
        Return JWT
            │
            ▼
 Authenticate with Kore.ai
            │
            ▼
    POST /end-session
            │
            ▼
      Remove Cookie
```

---
