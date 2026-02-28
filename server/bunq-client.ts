import { generateKeyPairSync, createSign, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NormalizedTransaction } from '../src/lib/parsers/types.ts';

// --- Types ---

interface BunqContext {
  privateKeyPem: string;
  installationToken: string;
  sessionToken: string;
  userId: number;
}

export interface BunqPayment {
  id: number;
  created: string; // "2024-01-15 14:30:00.000000"
  amount: { value: string; currency: string };
  description: string;
  counterparty_alias: { display_name: string };
  type: string;
  sub_type: string;
}

export class BunqApiError extends Error {
  public statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'BunqApiError';
  }
}

interface BunqAccount {
  id: number;
  sourceAccount: string;
}

// --- Config ---

const CONTEXT_PATH = process.env.BUNQ_CONTEXT_PATH || join(new URL('.', import.meta.url).pathname, '..', '.bunq-context.json');
const REQUEST_TIMEOUT_MS = 15_000;

function getBaseUrl(): string {
  const env = process.env.BUNQ_ENVIRONMENT ?? 'PRODUCTION';
  return env === 'SANDBOX'
    ? 'https://public-api.sandbox.bunq.com/v1'
    : 'https://api.bunq.com/v1';
}

function getApiKey(): string {
  const key = process.env.BUNQ_API_KEY;
  if (!key) throw new Error('BUNQ_API_KEY not configured');
  return key;
}

// --- Crypto ---

function generateKeyPair(): { privateKeyPem: string; publicKeyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { privateKeyPem: privateKey as string, publicKeyPem: publicKey as string };
}

function signBody(body: string, privateKeyPem: string): string {
  const sign = createSign('SHA256');
  sign.update(body);
  return sign.sign(privateKeyPem, 'base64');
}

// --- Context persistence ---

function loadContext(): BunqContext | null {
  if (!existsSync(CONTEXT_PATH)) return null;
  try {
    return JSON.parse(readFileSync(CONTEXT_PATH, 'utf-8'));
  } catch {
    return null;
  }
}

function saveContext(ctx: BunqContext): void {
  writeFileSync(CONTEXT_PATH, JSON.stringify(ctx, null, 2), { mode: 0o600 });
}

// --- Helpers ---

/** Slugify a Bunq account description: "Privé" → "bunq-prive" */
function slugifyAccount(description: string): string {
  return 'bunq-' + description
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Validate that a raw API object has the expected BunqPayment shape */
function isValidPayment(raw: unknown): raw is BunqPayment {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Record<string, unknown>;
  return (
    typeof p.id === 'number' &&
    typeof p.created === 'string' && p.created.includes(' ') &&
    typeof p.amount === 'object' && p.amount !== null &&
    typeof (p.amount as Record<string, unknown>).value === 'string' &&
    !isNaN(parseFloat((p.amount as Record<string, unknown>).value as string))
  );
}

// --- API helpers ---

function standardHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
    'User-Agent': 'finance-app/1.0',
    'X-Bunq-Language': 'en_US',
    'X-Bunq-Region': 'nl_NL',
    'X-Bunq-Geolocation': '0 0 0 0 000',
    'X-Bunq-Client-Request-Id': randomUUID(),
  };
}

/** Extract items from Bunq's wrapped `{ Response: [{ TypeName: data }] }` format */
function unwrapResponse(data: Record<string, unknown>): Record<string, unknown>[] {
  if (data.Error) {
    const errors = data.Error as Array<{ error_description: string }>;
    const msg = errors.map(e => e.error_description).join(', ');
    throw new Error(`Bunq API error: ${msg}`);
  }
  return (data.Response ?? []) as Record<string, unknown>[];
}

function findInResponse<T>(items: Record<string, unknown>[], typeName: string): T {
  const item = items.find(i => typeName in i);
  if (!item) throw new Error(`Expected ${typeName} in Bunq response`);
  return item[typeName] as T;
}

async function bunqFetch(
  method: 'GET' | 'POST',
  path: string,
  body: string | null,
  authToken: string | null,
  privateKeyPem: string | null,
): Promise<Record<string, unknown>> {
  const url = `${getBaseUrl()}${path}`;
  const headers: Record<string, string> = standardHeaders();

  if (authToken) {
    headers['X-Bunq-Client-Authentication'] = authToken;
  }
  if (body && privateKeyPem) {
    headers['X-Bunq-Client-Signature'] = signBody(body, privateKeyPem);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body ?? undefined,
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text();
      let detail = text;
      try {
        const json = JSON.parse(text);
        if (json.Error) {
          detail = json.Error.map((e: { error_description: string }) => e.error_description).join(', ');
        }
      } catch { /* use raw text */ }
      throw new BunqApiError(res.status, detail);
    }

    return res.json() as Promise<Record<string, unknown>>;
  } finally {
    clearTimeout(timeout);
  }
}

// --- Auth flow ---

async function createInstallation(publicKeyPem: string): Promise<{ token: string }> {
  const body = JSON.stringify({ client_public_key: publicKeyPem });
  const data = await bunqFetch('POST', '/installation', body, null, null);
  const items = unwrapResponse(data);

  const token = findInResponse<{ token: string }>(items, 'Token').token;
  return { token };
}

async function createDeviceServer(installationToken: string, privateKeyPem: string): Promise<void> {
  const body = JSON.stringify({
    description: 'Finance App',
    secret: getApiKey(),
    permitted_ips: ['*'],
  });
  await bunqFetch('POST', '/device-server', body, installationToken, privateKeyPem);
}

async function createSession(installationToken: string, privateKeyPem: string): Promise<{ sessionToken: string; userId: number }> {
  const body = JSON.stringify({ secret: getApiKey() });
  const data = await bunqFetch('POST', '/session-server', body, installationToken, privateKeyPem);
  const items = unwrapResponse(data);

  const sessionToken = findInResponse<{ token: string }>(items, 'Token').token;

  // User can be UserPerson, UserCompany, or UserApiKey
  const userPerson = items.find(i => 'UserPerson' in i);
  const userCompany = items.find(i => 'UserCompany' in i);
  const userApiKey = items.find(i => 'UserApiKey' in i);

  let userId: number;
  if (userPerson) userId = (userPerson.UserPerson as { id: number }).id;
  else if (userCompany) userId = (userCompany.UserCompany as { id: number }).id;
  else if (userApiKey) userId = (userApiKey.UserApiKey as { id: number }).id;
  else throw new Error('No user object in session response');

  return { sessionToken, userId };
}

/**
 * Ensures we have a valid Bunq session.
 * - No context file → full auth flow (keypair + install + device + session)
 * - Context exists → reuse (re-create session if expired)
 */
async function ensureSession(): Promise<BunqContext> {
  const ctx = loadContext();

  if (ctx?.sessionToken) {
    return ctx;
  }

  if (!ctx) {
    const { privateKeyPem, publicKeyPem } = generateKeyPair();
    const { token: installationToken } = await createInstallation(publicKeyPem);
    await createDeviceServer(installationToken, privateKeyPem);
    const { sessionToken, userId } = await createSession(installationToken, privateKeyPem);

    const newCtx: BunqContext = {
      privateKeyPem,
      installationToken,
      sessionToken,
      userId,
    };
    saveContext(newCtx);
    return newCtx;
  }

  // Context exists but session missing — re-create session only
  const { sessionToken, userId } = await createSession(ctx.installationToken, ctx.privateKeyPem);
  const updated = { ...ctx, sessionToken, userId };
  saveContext(updated);
  return updated;
}

/** Makes an authenticated request, retrying once on 401 (expired session) */
async function authenticatedRequest(method: 'GET' | 'POST', path: string, body: string | null = null): Promise<Record<string, unknown>> {
  let ctx = await ensureSession();

  try {
    return await bunqFetch(method, path, body, ctx.sessionToken, ctx.privateKeyPem);
  } catch (err) {
    if (err instanceof BunqApiError && err.statusCode === 401) {
      // Session expired — re-create and retry
      const { sessionToken, userId } = await createSession(ctx.installationToken, ctx.privateKeyPem);
      ctx = { ...ctx, sessionToken, userId };
      saveContext(ctx);
      return await bunqFetch(method, path, body, ctx.sessionToken, ctx.privateKeyPem);
    }
    throw err;
  }
}

// --- Payment fetching ---

/** Find all active accounts (bank + savings, skip external/light/cancelled) */
async function getActiveAccounts(): Promise<BunqAccount[]> {
  const ctx = await ensureSession();
  const data = await authenticatedRequest('GET', `/user/${ctx.userId}/monetary-account?count=200`);
  const items = unwrapResponse(data);

  const accounts: BunqAccount[] = [];
  for (const item of items) {
    const account = (item.MonetaryAccountBank ?? item.MonetaryAccountJoint ?? item.MonetaryAccountSavings) as
      { id: number; status: string; description: string } | undefined;
    if (account && account.status === 'ACTIVE') {
      accounts.push({
        id: account.id,
        sourceAccount: slugifyAccount(account.description),
      });
    }
  }

  if (accounts.length === 0) {
    throw new Error('No active accounts found');
  }

  return accounts;
}

// --- Public API ---

/** Convert a Bunq Payment object to our NormalizedTransaction format */
export function mapBunqPayment(payment: BunqPayment, accountId: number, sourceAccount: string): NormalizedTransaction {
  // Date: "2024-01-15 14:30:00.000000" → "2024-01-15"
  const date = payment.created.split(' ')[0];

  // Description: counterparty name + payment description
  const counterparty = payment.counterparty_alias?.display_name ?? '';
  const desc = payment.description ?? '';
  const description = counterparty && desc && counterparty !== desc
    ? `${counterparty} - ${desc}`
    : counterparty || desc || 'Onbekend';

  // Amount: string "-12.50" → integer cents -1250
  const amountCents = Math.round(parseFloat(payment.amount.value) * 100);

  return {
    date,
    description,
    amountCents,
    currency: payment.amount.currency ?? 'EUR',
    sourceAccount,
    dedupInput: `bunq:${accountId}:payment:${payment.id}`,
    rawData: JSON.stringify(payment),
  };
}

/** Fetch recent transactions from all active Bunq accounts */
export async function fetchRecentBunqTransactions(daysBack: number = 14): Promise<NormalizedTransaction[]> {
  const ctx = await ensureSession();
  const accounts = await getActiveAccounts();

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysBack);
  const cutoffStr = cutoffDate.toISOString().split('T')[0];

  const transactions: NormalizedTransaction[] = [];

  for (const { id: accountId, sourceAccount } of accounts) {
    const data = await authenticatedRequest(
      'GET',
      `/user/${ctx.userId}/monetary-account/${accountId}/payment?count=200`,
    );
    const items = unwrapResponse(data);

    if (items.length >= 200) {
      console.warn(`Account ${accountId}: returned 200 payments — older transactions may be missing`);
    }

    for (const item of items) {
      const raw = item.Payment;
      if (!raw) continue;

      if (!isValidPayment(raw)) {
        console.warn(`Account ${accountId}: skipping invalid payment object`);
        continue;
      }

      const paymentDate = raw.created.split(' ')[0];
      if (paymentDate < cutoffStr) continue;

      transactions.push(mapBunqPayment(raw, accountId, sourceAccount));
    }
  }

  return transactions;
}

/** Check if Bunq API key is configured */
export function bunqConfigured(): boolean {
  return !!process.env.BUNQ_API_KEY;
}
