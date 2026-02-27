import { generateKeyPairSync, createSign, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NormalizedTransaction } from '../src/lib/parsers/types.ts';

// --- Types ---

interface BunqContext {
  privateKeyPem: string;
  publicKeyPem: string;
  installationToken: string;
  serverPublicKeyPem: string;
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

// --- Config ---

const CONTEXT_PATH = join(process.cwd(), '.bunq-context.json');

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
  writeFileSync(CONTEXT_PATH, JSON.stringify(ctx, null, 2));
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
  method: string,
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

  const res = await fetch(url, {
    method,
    headers,
    body: body ?? undefined,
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
    throw new Error(`Bunq API ${res.status}: ${detail}`);
  }

  return res.json() as Promise<Record<string, unknown>>;
}

// --- Auth flow ---

async function createInstallation(publicKeyPem: string): Promise<{ token: string; serverPublicKey: string }> {
  const body = JSON.stringify({ client_public_key: publicKeyPem });
  const data = await bunqFetch('POST', '/installation', body, null, null);
  const items = unwrapResponse(data);

  const token = findInResponse<{ token: string }>(items, 'Token').token;
  const serverPublicKey = findInResponse<{ server_public_key: string }>(items, 'ServerPublicKey').server_public_key;

  return { token, serverPublicKey };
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
    // Fresh start: generate keypair + full auth flow
    const { privateKeyPem, publicKeyPem } = generateKeyPair();
    const { token: installationToken, serverPublicKey } = await createInstallation(publicKeyPem);
    await createDeviceServer(installationToken, privateKeyPem);
    const { sessionToken, userId } = await createSession(installationToken, privateKeyPem);

    const newCtx: BunqContext = {
      privateKeyPem,
      publicKeyPem,
      installationToken,
      serverPublicKeyPem: serverPublicKey,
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
async function authenticatedRequest(method: string, path: string, body: string | null = null): Promise<Record<string, unknown>> {
  let ctx = await ensureSession();

  try {
    return await bunqFetch(method, path, body, ctx.sessionToken, ctx.privateKeyPem);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('401') || msg.includes('nauthorised')) {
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

async function getMonetaryAccountId(): Promise<{ ctx: BunqContext; accountId: number }> {
  const ctx = await ensureSession();
  const data = await authenticatedRequest('GET', `/user/${ctx.userId}/monetary-account`);
  const items = unwrapResponse(data);

  for (const item of items) {
    const account = (item.MonetaryAccountBank ?? item.MonetaryAccountJoint ?? item.MonetaryAccountSavings) as { id: number; status: string } | undefined;
    if (account && account.status === 'ACTIVE') {
      return { ctx, accountId: account.id };
    }
  }

  throw new Error('No active monetary account found');
}

// --- Public API ---

/** Convert a Bunq Payment object to our NormalizedTransaction format */
export function mapBunqPayment(payment: BunqPayment): NormalizedTransaction {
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
    sourceAccount: 'bunq-prive',
    dedupInput: `bunq:payment:${payment.id}`,
    rawData: JSON.stringify(payment),
  };
}

/** Fetch recent transactions from Bunq API and map to NormalizedTransaction[] */
export async function fetchRecentBunqTransactions(daysBack: number = 14): Promise<NormalizedTransaction[]> {
  const { ctx, accountId } = await getMonetaryAccountId();

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysBack);
  const cutoffStr = cutoffDate.toISOString().split('T')[0];

  const data = await authenticatedRequest(
    'GET',
    `/user/${ctx.userId}/monetary-account/${accountId}/payment?count=200`,
  );
  const items = unwrapResponse(data);

  const transactions: NormalizedTransaction[] = [];

  for (const item of items) {
    const payment = item.Payment as BunqPayment | undefined;
    if (!payment) continue;

    const paymentDate = payment.created.split(' ')[0];
    if (paymentDate < cutoffStr) continue;

    transactions.push(mapBunqPayment(payment));
  }

  return transactions;
}

/** Check if Bunq API key is configured */
export function bunqConfigured(): boolean {
  return !!process.env.BUNQ_API_KEY;
}
