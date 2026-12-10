import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Request } from 'express';
import { AuthUser } from '../shared/types.js';

interface LocalUserRecord {
  id: string;
  email: string;
  name: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const USERS_PATH = path.join(DATA_DIR, 'users.json');

function getSessionSecret(): string {
  return (
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    'adaptpath-local-dev-session-secret'
  );
}

function isSupabaseAuthConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      (process.env.SUPABASE_ANON_KEY?.trim() ||
        process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
  );
}

function getSupabaseAuthKey(): string {
  return (
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim()
  );
}

function signTokenPayload(user: AuthUser): string {
  const payload = Buffer.from(JSON.stringify(user), 'utf8').toString(
    'base64url',
  );
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyLocalToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  if (
    sig.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as AuthUser;
    if (parsed && parsed.id && parsed.email) return parsed;
    return null;
  } catch {
    return null;
  }
}

async function readLocalUsers(): Promise<LocalUserRecord[]> {
  try {
    const raw = await fs.readFile(USERS_PATH, 'utf8');
    const parsed = JSON.parse(raw) as LocalUserRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeLocalUsers(users: LocalUserRecord[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(USERS_PATH, JSON.stringify(users, null, 2), 'utf8');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export async function signUpUser(
  email: string,
  password: string,
  name?: string,
): Promise<{ user: AuthUser; token: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const displayName = name?.trim() || cleanEmail.split('@')[0];

  if (isSupabaseAuthConfigured()) {
    const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
    const apiKey = getSupabaseAuthKey();
    const resp = await fetch(`${baseUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        data: { name: displayName },
      }),
    });
    const data = (await resp.json()) as {
      access_token?: string;
      user?: { id: string; email?: string; user_metadata?: { name?: string } };
      msg?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.user) {
      throw new Error(
        data.error_description || data.msg || 'Supabase sign up failed',
      );
    }
    const user: AuthUser = {
      id: data.user.id,
      email: data.user.email || cleanEmail,
      name: data.user.user_metadata?.name || displayName,
      provider: 'supabase',
    };
    return {
      user,
      token: data.access_token || signTokenPayload(user),
    };
  }

  // Local deterministic user store fallback
  const users = await readLocalUsers();
  if (users.some((u) => u.email === cleanEmail)) {
    throw new Error('An account with this email already exists.');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const record: LocalUserRecord = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    email: cleanEmail,
    name: displayName,
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  users.push(record);
  await writeLocalUsers(users);

  const user: AuthUser = {
    id: record.id,
    email: record.email,
    name: record.name,
    provider: 'local',
  };
  return { user, token: signTokenPayload(user) };
}

export async function signInUser(
  email: string,
  password: string,
): Promise<{ user: AuthUser; token: string }> {
  const cleanEmail = email.trim().toLowerCase();

  if (isSupabaseAuthConfigured()) {
    const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
    const apiKey = getSupabaseAuthKey();
    const resp = await fetch(`${baseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify({
        email: cleanEmail,
        password,
      }),
    });
    const data = (await resp.json()) as {
      access_token?: string;
      user?: { id: string; email?: string; user_metadata?: { name?: string } };
      msg?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.user || !data.access_token) {
      throw new Error(
        data.error_description || data.msg || 'Invalid email or password',
      );
    }
    const user: AuthUser = {
      id: data.user.id,
      email: data.user.email || cleanEmail,
      name: data.user.user_metadata?.name || cleanEmail.split('@')[0],
      provider: 'supabase',
    };
    return { user, token: data.access_token };
  }

  const users = await readLocalUsers();
  const match = users.find((u) => u.email === cleanEmail);
  if (!match) {
    throw new Error('Invalid email or password');
  }
  const computedHash = hashPassword(password, match.salt);
  if (computedHash !== match.passwordHash) {
    throw new Error('Invalid email or password');
  }

  const user: AuthUser = {
    id: match.id,
    email: match.email,
    name: match.name,
    provider: 'local',
  };
  return { user, token: signTokenPayload(user) };
}

export async function resolveUserFromRequest(
  req: Request,
): Promise<AuthUser | null> {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearer) return null;

  // Try local HMAC token first
  const localUser = verifyLocalToken(bearer);
  if (localUser) return localUser;

  // If Supabase Auth configured, verify access token against /auth/v1/user
  if (isSupabaseAuthConfigured()) {
    try {
      const baseUrl = process.env.SUPABASE_URL!.trim().replace(/\/$/, '');
      const resp = await fetch(`${baseUrl}/auth/v1/user`, {
        headers: {
          apikey: getSupabaseAuthKey(),
          Authorization: `Bearer ${bearer}`,
        },
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        id: string;
        email?: string;
        user_metadata?: { name?: string };
      };
      if (!data?.id) return null;
      return {
        id: data.id,
        email: data.email || 'user@supabase',
        name: data.user_metadata?.name || data.email?.split('@')[0] || 'User',
        provider: 'supabase',
      };
    } catch {
      return null;
    }
  }

  return null;
}
