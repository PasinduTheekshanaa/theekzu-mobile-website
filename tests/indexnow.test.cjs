const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const resolve = Module._resolveFilename;
Module._resolveFilename = function(name, ...args) {
  return resolve.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, ...args);
};
for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file);

const { canonicalIndexNowUrls, getIndexNowKey, submitIndexNow, INDEXNOW_ENDPOINT } = require('../lib/indexNow.ts');
const KEY = '8699d481eca8d8a2641406e015c170a5';
const env = { NODE_ENV: 'production', VERCEL_ENV: 'production', INDEXNOW_ENABLED: 'true', INDEXNOW_APPROVED: 'true', INDEXNOW_KEY: KEY };

test('verification key is valid and the public key file matches it', () => {
  assert.equal(getIndexNowKey(env), KEY);
  assert.equal(fs.readFileSync(path.join(root, 'public', `${KEY}.txt`), 'utf8').trim(), KEY);
  assert.equal(getIndexNowKey({ ...env, INDEXNOW_KEY: 'short' }), null);
});

test('canonical URL validation rejects external, private, malformed and duplicate URLs', () => {
  assert.deepEqual(canonicalIndexNowUrls(['/product/iphone-17', '/product/iphone-17', '/admin', '/api/indexnow', '/cart', 'https://evil.example/p', '/product/a%2Fb']), ['https://www.theekzumobile.com/product/iphone-17']);
});

test('missing, disabled, development and preview configuration never sends requests', async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return new Response(null, { status: 200 }); };
  for (const e of [{ ...env, NODE_ENV: 'development' }, { ...env, VERCEL_ENV: 'preview' }, { ...env, INDEXNOW_ENABLED: 'false' }, { ...env, INDEXNOW_APPROVED: 'false' }, { ...env, INDEXNOW_KEY: '' }]) {
    await submitIndexNow(['/product/phone'], { env: e, fetcher });
  }
  assert.equal(calls, 0);
});

test('valid updates submit deduplicated canonical product and relevant category paths', async () => {
  let posted;
  const response = await submitIndexNow(['/product/iphone-17', '/iphones', '/product/iphone-17'], {
    env,
    fetcher: async (url, init) => { posted = { url, body: JSON.parse(init.body) }; return new Response(null, { status: 200 }); },
  });
  assert.deepEqual(response, { submitted: true, status: 200 });
  assert.equal(posted.url, INDEXNOW_ENDPOINT);
  assert.equal(posted.body.host, 'www.theekzumobile.com');
  assert.equal(posted.body.key, KEY);
  assert.equal(posted.body.keyLocation, `https://www.theekzumobile.com/${KEY}.txt`);
  assert.deepEqual(posted.body.urlList, ['https://www.theekzumobile.com/product/iphone-17', 'https://www.theekzumobile.com/iphones']);
});

test('202 is accepted and 429 retries honor a bounded Retry-After', async () => {
  const waits = [];
  let n = 0;
  const result = await submitIndexNow(['/product/phone'], {
    env,
    fetcher: async () => ++n === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '99' } }) : new Response(null, { status: 202 }),
    sleep: async ms => waits.push(ms),
  });
  assert.deepEqual(result, { submitted: true, status: 202 });
  assert.deepEqual(waits, [1500]);
});

test('permanent protocol errors do not retry and network failures are bounded', async () => {
  let calls = 0;
  const rejected = await submitIndexNow(['/product/phone'], { env, fetcher: async () => { calls++; return new Response(null, { status: 403 }); } });
  assert.deepEqual(rejected, { submitted: false, status: 403, reason: 'rejected' });
  assert.equal(calls, 1);
  calls = 0;
  const network = await submitIndexNow(['/product/phone'], { env, fetcher: async () => { calls++; throw new Error('offline'); }, sleep: async () => {} });
  assert.deepEqual(network, { submitted: false, reason: 'network-failure' });
  assert.equal(calls, 2);
});

test('route authorizes the caller and always revalidates authenticated changes even while disabled', async () => {
  const originalLoad = Module._load;
  const revalidated = [];
  Module._load = function(name, ...args) {
    if (name === '@supabase/supabase-js') return { createClient: () => ({
      auth: { getUser: async token => token === 'valid-session' ? { data: { user: { id: 'admin-id' } }, error: null } : { data: { user: null }, error: new Error('invalid') } },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: 'admin-id' }, error: null }) }) }) }),
    }) };
    if (name === 'next/cache') return { revalidateTag: tag => revalidated.push(`tag:${tag}`), revalidatePath: path => revalidated.push(`path:${path}`) };
    return originalLoad.call(this, name, ...args);
  };
  const route = require('../app/api/indexnow/route.ts');
  const old = Object.fromEntries(['NODE_ENV','VERCEL_ENV','INDEXNOW_ENABLED','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'].map(k => [k, process.env[k]]));
  Object.assign(process.env, { NODE_ENV: 'production', VERCEL_ENV: 'production', INDEXNOW_ENABLED: 'false', NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'public-key' });
  let externalCalls = 0;
  const previousFetch = global.fetch;
  global.fetch = async () => { externalCalls++; return new Response(null, { status: 200 }); };
  const makeRequest = (authorization, paths) => ({ headers: new Headers(authorization ? { authorization } : {}), json: async () => ({ paths }), nextUrl: { origin: 'https://www.theekzumobile.com' } });
  try {
    const unauthorized = await route.POST(makeRequest('', ['/product/iphone-17']));
    assert.equal(unauthorized.status, 401);
    assert.deepEqual(revalidated, []);
    const invalid = await route.POST(makeRequest('Bearer valid-session', ['/admin']));
    assert.equal(invalid.status, 422);
    assert.deepEqual(revalidated, []);
    const disabled = await route.POST(makeRequest('Bearer valid-session', ['/product/iphone-17', '/iphones']));
    assert.equal(disabled.status, 200);
    assert.deepEqual(revalidated, ['tag:theekzu-public-catalog', 'path:/product/iphone-17', 'path:/iphones']);
    assert.equal(externalCalls, 0);
  } finally {
    global.fetch = previousFetch;
    Module._load = originalLoad;
    for (const [key, value] of Object.entries(old)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});
