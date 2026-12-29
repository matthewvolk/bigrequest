import { SignJWT } from 'jose';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { BigRequestError } from './error';
import { oauth } from './oauth';

const CLIENT_ID = 'test-client-id';
const CLIENT_SECRET = 'test-client-secret-value';
const AUTH_CALLBACK = 'https://example.com/api/auth';

const VALID_QUERY = {
  code: 'auth-code',
  scope: 'store_v2_products_read_only',
  context: 'stores/abc123',
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function createSignedJwt(secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    user: { id: 1, email: 'user@example.com', locale: 'en' },
    owner: { id: 1, email: 'owner@example.com' },
    url: '/',
    channel_id: null,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(CLIENT_ID)
    .setIssuer('bc')
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(now + 60)
    .setJti('jti-1')
    .setSubject('stores/abc123')
    .sign(new TextEncoder().encode(secret));
}

describe('oauth', () => {
  it('allows omitting authCallback when only calling verify()', async () => {
    const client = oauth({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });
    const token = await createSignedJwt(CLIENT_SECRET);
    const payload = await client.verify(token);

    assert.equal(payload.sub, 'stores/abc123');
    assert.equal(payload.user.email, 'user@example.com');
  });

  it('allows passing authCallback as undefined when only calling verify()', async () => {
    const client = oauth({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      authCallback: undefined,
    });
    const token = await createSignedJwt(CLIENT_SECRET);
    const payload = await client.verify(token);

    assert.equal(payload.aud, CLIENT_ID);
  });

  it('throws BigRequestError and skips fetch when authorize() is called without authCallback', async () => {
    let fetchCalled = false;

    globalThis.fetch = () => {
      fetchCalled = true;

      return Promise.reject(new Error('fetch should not be called'));
    };

    const client = oauth({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });

    await assert.rejects(
      async () => client.authorize(VALID_QUERY),
      (err: unknown) => {
        assert.ok(err instanceof BigRequestError);
        assert.match(err.message, /^Invalid OAuth config:/);
        assert.match(err.message, /authCallback/);

        return true;
      },
    );

    assert.equal(fetchCalled, false);
  });

  it('validates missing authCallback before validating authorize() query arguments', async () => {
    const client = oauth({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });

    const invalidQuery = { code: 123, scope: '', context: '' };

    await assert.rejects(
      async () => {
        const authorize: (q: unknown) => Promise<unknown> = client.authorize;

        await authorize(invalidQuery);
      },
      (err: unknown) => {
        assert.ok(err instanceof BigRequestError);
        assert.match(err.message, /^Invalid OAuth config:/);

        return true;
      },
    );
  });

  it('still throws BigRequestError on construction for an invalid authCallback URL', () => {
    assert.throws(
      () =>
        oauth({
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          authCallback: 'not-a-url',
        }),
      (err: unknown) => {
        assert.ok(err instanceof BigRequestError);
        assert.match(err.message, /^Invalid OAuth config:/);

        return true;
      },
    );
  });

  it('sends redirect_uri when authorize() is called with a valid authCallback', async () => {
    let capturedRedirectUri: string | undefined;

    globalThis.fetch = (_url, init) => {
      const parsed: unknown = JSON.parse(String(init?.body));

      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'redirect_uri' in parsed &&
        typeof parsed.redirect_uri === 'string'
      ) {
        capturedRedirectUri = parsed.redirect_uri;
      }

      return Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: 'tok-123',
            scope: VALID_QUERY.scope,
            user: { id: 1, username: 'alice', email: 'alice@example.com' },
            context: VALID_QUERY.context,
            account_uuid: 'uuid-123',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    };

    const client = oauth({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      authCallback: AUTH_CALLBACK,
    });

    const result = await client.authorize(VALID_QUERY);

    assert.equal(capturedRedirectUri, AUTH_CALLBACK);
    assert.equal(result.access_token, 'tok-123');
  });
});
