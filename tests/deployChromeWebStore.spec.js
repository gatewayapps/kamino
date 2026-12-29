const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

let directory

beforeAll(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kamino-chrome-deploy-'))
  fs.mkdirSync(path.join(directory, 'scripts'))
  fs.copyFileSync(require.resolve('../scripts/deploy-chrome-web-store'), path.join(directory, 'scripts', 'deploy.js'))
  fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({ version: '4.3.0' }))
  fs.writeFileSync(path.join(directory, 'package.zip'), 'test package')
  fs.writeFileSync(path.join(directory, 'mock-api.cjs'), `
    const replies = JSON.parse(process.env.CWS_TEST_REPLIES)
    const schedule = globalThis.setTimeout
    globalThis.setTimeout = (callback, delay) => schedule(callback, delay === 5000 ? 0 : delay)
    globalThis.fetch = async (url) => {
      const action = url.hostname === 'oauth2.googleapis.com' ? 'token' : url.pathname.split(':').pop()
      console.log('Mock request: ' + action)
      if (action === 'token') return Response.json({ access_token: 'test-access-token' })
      const reply = replies[action]?.shift()
      if (reply === undefined) throw new Error('Unexpected API request: ' + action)
      return Response.json(reply)
    }
  `)
})

afterAll(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

function deploy(replies) {
  const result = spawnSync(
    process.execPath,
    ['--require', './mock-api.cjs', './scripts/deploy.js', '--zip', 'package.zip', '--publish'],
    {
      cwd: directory,
      encoding: 'utf8',
      timeout: 5000,
      env: {
        CWS_CLIENT_ID: 'test-client',
        CWS_CLIENT_SECRET: 'test-secret',
        CWS_EXTENSION_ID: 'test-extension',
        CWS_PUBLISHER_ID: 'test-publisher',
        CWS_REFRESH_TOKEN: 'test-refresh-token',
        CWS_TEST_REPLIES: JSON.stringify(replies),
      },
    }
  )
  if (result.error) throw result.error

  const requests = Array.from(result.stdout.matchAll(/^Mock request: (.+)$/gm), ([, action]) => action)
  return { ...result, requests }
}

test('submits the draft for review when the upload succeeds immediately', () => {
  const result = deploy({
    upload: [{ uploadState: 'SUCCEEDED', crxVersion: '4.3.0' }],
    publish: [{ state: 'PENDING_REVIEW' }],
  })

  expect(result.status).toBe(0)
  expect(result.requests).toEqual(['token', 'upload', 'publish'])
  expect(result.stdout).toContain('Publish state: PENDING_REVIEW')
})

test('polls lastAsyncUploadState before submitting an asynchronous upload', () => {
  const result = deploy({
    upload: [{ uploadState: 'IN_PROGRESS' }],
    fetchStatus: [{ lastAsyncUploadState: 'IN_PROGRESS' }, { lastAsyncUploadState: 'SUCCEEDED' }],
    publish: [{ state: 'PENDING_REVIEW' }],
  })

  expect(result.status).toBe(0)
  expect(result.requests).toEqual(['token', 'upload', 'fetchStatus', 'fetchStatus', 'publish'])
})

test.each([
  ['a failed upload', { lastAsyncUploadState: 'FAILED' }, 'FAILED'],
  ['a missing upload state', {}, 'missing upload state'],
])('does not submit after %s', (_, status, message) => {
  const result = deploy({ upload: [{ uploadState: 'IN_PROGRESS' }], fetchStatus: [status] })

  expect(result.status).toBe(1)
  expect(result.requests).toEqual(['token', 'upload', 'fetchStatus'])
  expect(result.stderr).toContain(`Upload did not complete: ${message}`)
})
