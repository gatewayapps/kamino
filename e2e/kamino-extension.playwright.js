const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { chromium, expect, test } = require('@playwright/test')

const extensionPath = path.resolve(__dirname, '..')

const contentScriptFiles = [
  'jquery/jquery-3.6.0.min.js',
  'template.js',
  'lib/populateUrlMetadata.js',
  'lib/createFilters.js',
  'lib/addBlockQuote.js',
  'lib/preventReferences.js',
  'lib/preventMentions.js',
  'lib/labelOriginalIssue.js',
  'batch.js',
  'app.js',
]

const appContentScriptFiles = contentScriptFiles.filter((file) => file !== 'batch.js')
const githubOrigin = 'https://github.com'
const githubApiOrigin = 'https://api.github.com'
const enterpriseOrigin = 'https://github.mycompany.com'
const enterpriseApiOrigin = `${enterpriseOrigin}/api/v3`
const nonGithubOrigin = 'https://example.com'

const repos = [
  { full_name: 'gatewayapps/kamino' },
  { full_name: 'gatewayapps/target-repo' },
]

const sourceIssueBody = ['## Template', '', '- [ ] Step one', '- [ ] Step two'].join('\n')

const issues = [
  {
    body: sourceIssueBody,
    created_at: '2026-01-01T00:00:00Z',
    html_url: `${githubOrigin}/gatewayapps/kamino/issues/123`,
    labels: [],
    number: 123,
    pull_request: undefined,
    title: 'Issue 123',
    user: {
      html_url: `${githubOrigin}/octocat`,
      id: 583231,
      login: 'octocat',
    },
  },
]

function githubPageHtml({ includeIssueSidebar = false, includeIssueToolbar = true } = {}) {
  return `<!doctype html>
    <html>
      <head><title>Mock GitHub</title></head>
      <body>
        <main>
          ${includeIssueToolbar ? '<div id="filters-select-menu"></div><div data-testid="issue-pr-toolbar"></div>' : ''}
          ${includeIssueSidebar ? '<div class="sidebar-assignee"></div>' : ''}
        </main>
      </body>
    </html>`
}

async function jsonResponse(route, body, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: {
      Link: '',
    },
    json: body,
  })
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function installApiMocks(context, apiOrigin) {
  await context.route(`${apiOrigin}/repos/**`, (route) => jsonResponse(route, {}))
  await context.route(`${apiOrigin}/user/repos?**`, (route) => jsonResponse(route, repos))
  await context.route(new RegExp(`${escapeRegex(apiOrigin)}/repos/gatewayapps/kamino/issues\\?.*`), (route) =>
    jsonResponse(route, issues)
  )
  await context.route(
    new RegExp(`${escapeRegex(apiOrigin)}/repos/gatewayapps/kamino/issues/123(?:\\?.*)?$`),
    (route) => jsonResponse(route, issues[0])
  )
}

async function installGithubPageMocks(context, githubOrigin) {
  await context.route(`${githubOrigin}/**`, (route) => {
    const url = new URL(route.request().url())
    const isIssueDetail = url.pathname === '/gatewayapps/kamino/issues/123'

    return route.fulfill({
      contentType: 'text/html',
      body: githubPageHtml({
        includeIssueSidebar: isIssueDetail,
        includeIssueToolbar: !isIssueDetail,
      }),
    })
  })
}

async function installMocks(context) {
  await installGithubPageMocks(context, githubOrigin)
  await installGithubPageMocks(context, enterpriseOrigin)
  await installGithubPageMocks(context, nonGithubOrigin)
  await installApiMocks(context, githubApiOrigin)
  await installApiMocks(context, enterpriseApiOrigin)
}

async function launchExtension(testInfo) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `kamino-${testInfo.testId}-`))
  const launchOptions = {
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--disable-crash-reporter',
      '--disable-crashpad',
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  }

  if (process.env.KAMINO_E2E_CHANNEL) {
    launchOptions.channel = process.env.KAMINO_E2E_CHANNEL
  }

  const context = await chromium.launchPersistentContext(userDataDir, launchOptions)
  context.kaminoUserDataDir = userDataDir

  const serviceWorker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  await serviceWorker.evaluate(() => chrome.runtime.getManifest().name)
  await installMocks(context)

  return context
}

async function openMockRepoPage(page, origin = githubOrigin) {
  await page.goto(`${origin}/gatewayapps/kamino`)
}

async function softNavigate(page, path) {
  await page.evaluate((path) => history.pushState({}, '', path), path)
}

async function injectKaminoContentScripts(context, targetUrl, files = contentScriptFiles) {
  const serviceWorker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))

  await serviceWorker.evaluate(async ({ files, targetUrl }) => {
    const tabs = await chrome.tabs.query({})
    const tab = tabs.find((candidate) => candidate.url === targetUrl) || tabs.find((candidate) => candidate.active)

    await chrome.scripting.executeScript({
      files,
      target: { tabId: tab.id },
    })
    await chrome.scripting.insertCSS({
      files: ['./css/style.css'],
      target: { tabId: tab.id },
    })
  }, { files, targetUrl })
}

async function setExtensionStorage(context, values) {
  const serviceWorker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))

  await serviceWorker.evaluate((values) => {
    return new Promise((resolve) => {
      chrome.storage.sync.set(values, resolve)
    })
  }, values)
}

test.describe('Kamino extension smoke tests', () => {
  let context
  let page

  test.afterEach(async () => {
    const userDataDir = context?.kaminoUserDataDir
    await context?.close()

    if (userDataDir) {
      fs.rmSync(userDataDir, { force: true, recursive: true })
    }
  })

  test('shows batch cloning on filtered issue lists', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    page = await context.newPage()

    await openMockRepoPage(page)
    await softNavigate(page, '/gatewayapps/kamino/issues?q=is%3Aclosed+is%3Aissue')

    await expect(page.locator('.batchButton')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Batch Clone' })).toBeEnabled()
  })

  test('shows issue cloning on issue detail pages only', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    page = await context.newPage()

    await page.goto(`${githubOrigin}/gatewayapps/kamino/issues/123`)
    await page.bringToFront()
    await injectKaminoContentScripts(context, page.url(), appContentScriptFiles)

    await expect(page.locator('.sidebar-kamino')).toBeVisible()
    await expect(page.locator('.batchButton')).toHaveCount(0)
  })

  test('opens Kamino settings and saves the opt-in original issue label', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    page = await context.newPage()

    await page.goto(`${githubOrigin}/gatewayapps/kamino/issues/123`)
    await page.bringToFront()
    await injectKaminoContentScripts(context, page.url(), appContentScriptFiles)

    await expect(page.locator('.kamino-heading')).toBeVisible()
    const optionsPage = context.waitForEvent('page')
    await page.locator('.kamino-heading').click()

    const settings = await optionsPage
    await expect(settings.locator('#github-pat')).toBeVisible()
    const enableLabel = settings.getByRole('checkbox', { name: 'Label original issue after cloning' })
    const labelName = settings.getByRole('textbox', { name: 'Label name' })
    const save = settings.getByRole('button', { name: 'Save' })

    await expect(enableLabel).not.toBeChecked()
    await expect(labelName).toBeDisabled()
    await enableLabel.check()
    await labelName.fill('   ')
    await save.click()
    expect(await labelName.evaluate((input) => input.validity.valueMissing)).toBe(true)

    await labelName.fill('  cloned issue  ')
    await save.click()
    await expect(settings.locator('#status')).toHaveText('Settings saved.')
    await settings.reload()
    await expect(enableLabel).toBeChecked()
    await expect(labelName).toHaveValue('cloned issue')
  })

  test('does not render on non-github hosts with github-like issue paths', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    page = await context.newPage()

    await page.goto(`${nonGithubOrigin}/gatewayapps/kamino/issues/123`)
    await page.bringToFront()
    await injectKaminoContentScripts(context, page.url(), appContentScriptFiles)

    await expect(page.locator('.sidebar-kamino')).toHaveCount(0)
  })

  test('recovers batch cloning after GitHub redraws the issue toolbar', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    page = await context.newPage()

    await openMockRepoPage(page)
    await expect(page.locator('.batchButton')).toHaveCount(0)

    await softNavigate(page, '/gatewayapps/kamino/issues?q=is%3Aopen+is%3Aissue')

    await expect(page.locator('.batchButton')).toBeVisible()

    await page.locator('.batchButton').evaluate((element) => element.remove())
    await page.locator('#batchModal').evaluate((element) => element.remove())

    await expect(page.locator('.batchButton')).toBeVisible()
  })

  test('batch clones on GitHub Enterprise and reuses an existing source label', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    await setExtensionStorage(context, {
      disableCommentsOnOriginal: true,
      githubToken: 'token',
      labelOriginalOnClone: true,
      originalIssueLabel: 'Cloned',
    })

    const sourceRepoUrl = `${enterpriseApiOrigin}/repos/gatewayapps/kamino`
    const labelRequests = []
    await context.route(`${sourceRepoUrl}/labels**`, (route) => {
      labelRequests.push({ method: route.request().method(), url: route.request().url() })
      return jsonResponse(route, { name: 'Cloned' })
    })
    await context.route(`${sourceRepoUrl}/issues/123/labels`, (route) => {
      labelRequests.push({ method: route.request().method(), body: route.request().postDataJSON() })
      return jsonResponse(route, [{ name: 'Cloned' }])
    })
    await context.route(`${enterpriseApiOrigin}/repos/gatewayapps/target-repo/issues`, (route) =>
      jsonResponse(route, { number: 456, html_url: `${enterpriseOrigin}/gatewayapps/target-repo/issues/456` })
    )

    page = await context.newPage()

    await openMockRepoPage(page, enterpriseOrigin)
    await softNavigate(page, '/gatewayapps/kamino/issues?q=is%3Aclosed+is%3Aissue')

    await page.getByRole('button', { name: 'Batch Clone' }).click()
    const modal = page.locator('#batchModal')
    await modal.locator('.repoDropdown').selectOption({ label: 'gatewayapps/target-repo' })
    await modal.locator('.batchIssuesContainer input').check()
    await modal.getByRole('button', { name: 'Clone and Close' }).click()
    await expect(modal.locator('.message')).toHaveText('Done!')
    expect(labelRequests).toEqual([
      { method: 'GET', url: `${sourceRepoUrl}/labels/Cloned` },
      { method: 'POST', body: { labels: ['Cloned'] } },
    ])
  })

  test('preserves source markdown when source attribution and blockquotes are disabled', async ({}, testInfo) => {
    context = await launchExtension(testInfo)

    await setExtensionStorage(context, {
      addBlockquote: false,
      cloneComments: false,
      createTab: true,
      disableCommentsOnOriginal: true,
      githubToken: 'token',
      mostUsed: ['gatewayapps/target-repo'],
      originalIssueLabel: 'Cloned',
    })

    const labelRequests = []
    await context.route(`${githubApiOrigin}/repos/gatewayapps/kamino/**/labels**`, (route) => {
      labelRequests.push(route.request().url())
      return jsonResponse(route, {})
    })
    await context.route(`${githubApiOrigin}/repos/gatewayapps/kamino/labels**`, (route) => {
      labelRequests.push(route.request().url())
      return jsonResponse(route, {})
    })

    let resolveCreateIssueRequest
    const createIssueRequest = new Promise((resolve) => {
      resolveCreateIssueRequest = resolve
    })
    await context.route(`${githubApiOrigin}/repos/gatewayapps/target-repo/issues`, async (route) => {
      if (route.request().method() === 'POST') {
        const createIssuePayload = route.request().postDataJSON()
        resolveCreateIssueRequest(createIssuePayload)

        await jsonResponse(route, {
          html_url: `${githubOrigin}/gatewayapps/target-repo/issues/456`,
          number: 456,
        })
        return
      }

      await jsonResponse(route, {})
    })

    page = await context.newPage()
    await page.goto(`${githubOrigin}/gatewayapps/kamino/issues/123`)
    await page.bringToFront()
    await injectKaminoContentScripts(context, page.url(), appContentScriptFiles)

    await expect(page.locator('.quickClone[data-repo="gatewayapps/target-repo"]')).toBeVisible()
    await page.locator('.quickClone').click()
    const clonedPage = context.waitForEvent('page')
    await page.locator('.cloneAndKeepOpen').click()

    const createIssuePayload = await createIssueRequest

    expect(createIssuePayload.body).toBe(sourceIssueBody)
    await clonedPage
    expect(labelRequests).toEqual([])
  })

  test('creates and adds a missing label on the original Enterprise issue', async ({}, testInfo) => {
    context = await launchExtension(testInfo)

    await setExtensionStorage(context, {
      addBlockquote: false,
      cloneComments: false,
      createTab: true,
      disableCommentsOnOriginal: true,
      githubToken: 'token',
      labelOriginalOnClone: true,
      mostUsed: ['gatewayapps/target-repo'],
      originalIssueLabel: 'cloned #1',
    })

    const sourceRepoUrl = `${enterpriseApiOrigin}/repos/gatewayapps/kamino`
    const labelRequests = []
    await context.route(`${sourceRepoUrl}/labels/cloned%20%231`, (route) => {
      labelRequests.push({ method: route.request().method(), url: route.request().url() })
      return jsonResponse(route, { message: 'Not Found' }, 404)
    })
    await context.route(`${sourceRepoUrl}/labels`, (route) => {
      labelRequests.push({ method: route.request().method(), body: route.request().postDataJSON() })
      return jsonResponse(route, { name: 'cloned #1' }, 201)
    })
    await context.route(`${sourceRepoUrl}/issues/123/labels`, (route) => {
      labelRequests.push({ method: route.request().method(), body: route.request().postDataJSON() })
      return jsonResponse(route, [{ name: 'cloned #1' }])
    })

    let resolveCreateIssueRequest
    const createIssueRequest = new Promise((resolve) => {
      resolveCreateIssueRequest = resolve
    })
    await context.route(`${enterpriseApiOrigin}/repos/gatewayapps/target-repo/issues`, async (route) => {
      if (route.request().method() === 'POST') {
        const createIssuePayload = route.request().postDataJSON()
        resolveCreateIssueRequest({ payload: createIssuePayload, url: route.request().url() })

        await jsonResponse(route, {
          html_url: `${enterpriseOrigin}/gatewayapps/target-repo/issues/456`,
          number: 456,
        })
        return
      }

      await jsonResponse(route, {})
    })

    page = await context.newPage()
    await page.goto(`${enterpriseOrigin}/gatewayapps/kamino/issues/123`)
    await page.bringToFront()
    await injectKaminoContentScripts(context, page.url(), appContentScriptFiles)

    await expect(page.locator('.quickClone[data-repo="gatewayapps/target-repo"]')).toBeVisible()
    await page.locator('.quickClone').click()
    const clonedPage = context.waitForEvent('page')
    await page.locator('.cloneAndKeepOpen').click()

    const createIssuePayload = await createIssueRequest

    expect(createIssuePayload.url).toBe(`${enterpriseApiOrigin}/repos/gatewayapps/target-repo/issues`)
    expect(createIssuePayload.payload.body).toBe(sourceIssueBody)
    expect(createIssuePayload.payload.labels).toEqual(issues[0].labels)
    await clonedPage
    expect(labelRequests).toEqual([
      { method: 'GET', url: `${sourceRepoUrl}/labels/cloned%20%231` },
      { method: 'POST', body: { name: 'cloned #1', color: 'ededed' } },
      { method: 'POST', body: { labels: ['cloned #1'] } },
    ])
  })
})
