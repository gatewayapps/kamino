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
  'lib/singleIssueClone.js',
  'lib/cloneEditorPage.js',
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

function githubPageHtml({ includeIssueSidebar = false, issueList = '', includeIssueToolbar = true } = {}) {
  return `<!doctype html>
    <html>
      <head><title>Mock GitHub</title></head>
      <body>
        <main>
          ${includeIssueToolbar ? '<div id="filters-select-menu"></div><div data-testid="issue-pr-toolbar"></div>' : ''}
          ${includeIssueSidebar ? '<div class="sidebar-assignee"></div>' : ''}
          ${issueList}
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
    const issueList = githubOrigin === enterpriseOrigin
      ? `<div id="js-issues-search-results"><div js-issue-row>
           <a data-hovercard-type="issue" href="/gatewayapps/kamino/issues/123">Issue 123</a>
         </div></div>`
      : '<div data-testid="issues-list-surface"></div>'

    return route.fulfill({
      contentType: 'text/html',
      body: githubPageHtml({
        includeIssueSidebar: isIssueDetail,
        includeIssueToolbar: !isIssueDetail,
        issueList: isIssueDetail ? '' : issueList,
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

async function openNativeCloneEditor(context, page, origin, closeOriginal = false) {
  await page.goto(`${origin}/gatewayapps/kamino/issues/123`)
  await page.locator('.quickClone').click()
  if (closeOriginal) {
    await page.getByLabel('Close the original after creating the edited issue').check()
  }
  const newTab = context.waitForEvent('page')
  await page.getByRole('button', { name: 'Edit before cloning' }).click()
  const editor = await newTab
  await editor.waitForURL(`${origin}/gatewayapps/target-repo/issues/new**`)
  return editor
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

  test('batch clones the current GitHub filter across pages in destination display order', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    await setExtensionStorage(context, { githubToken: 'token', disableCommentsOnOriginal: true })
    const sourcePath = '/gatewayapps/kamino/issues'
    const query = 'is:issue state:open label:"needs review" sort:comments-desc'
    const filter = new URLSearchParams({ q: query }).toString()
    const filteredIssues = [
      { ...issues[0], number: 17, title: 'Most discussed' },
      { ...issues[0], number: 3, title: 'Next most discussed' },
      { ...issues[0], number: 75, title: 'On the second page' },
    ]
    const requests = []
    await context.route((url) => url.origin === githubOrigin && url.pathname === sourcePath, (route) => {
      const params = new URL(route.request().url()).searchParams
      const pageNumber = params.get('page')
      requests.push([params.get('q'), pageNumber])
      const isFiltered = params.get('q') === query
      const isFirstPage = !pageNumber
      let rows = issues
      if (isFiltered) {
        rows = isFirstPage ? filteredIssues.slice(0, 2) : filteredIssues.slice(2)
      } else if (params.has('q')) {
        rows = []
      }
      const issueRows = rows
        .map(({ number, title }) => `<a data-testid="issue-listitem-title-link" href="${sourcePath}/${number}">${title}</a>`)
        .join('')
      const pagination = isFiltered && isFirstPage
        ? `<nav aria-label="Pagination"><a rel="next" href="${sourcePath}?${filter}&amp;page=2">Next Page</a></nav>`
        : ''
      return route.fulfill({
        contentType: 'text/html',
        body: githubPageHtml({
          includeIssueToolbar: false,
          issueList: `<div data-testid="issues-list-surface">
              ${issueRows}<a data-testid="issue-listitem-title-link" href="/gatewayapps/kamino/pull/88">Pull request</a>
              ${pagination}
            </div>`,
        }),
      })
    })
    for (const issue of filteredIssues) {
      await context.route(`${githubApiOrigin}/repos${sourcePath}/${issue.number}`, (route) => jsonResponse(route, issue))
    }
    const clonedTitles = []
    await context.route(`${githubApiOrigin}/repos/gatewayapps/target-repo/issues`, (route) => {
      clonedTitles.push(route.request().postDataJSON().title)
      return jsonResponse(route, { number: 456 + clonedTitles.length })
    })

    page = await context.newPage()
    await page.goto(`${githubOrigin}${sourcePath}`)
    const batch = page.getByRole('button', { name: 'Batch Clone' })
    const modal = page.locator('#batchModal')
    await batch.click()
    await expect(modal.getByRole('checkbox')).toHaveAccessibleName('#123 - Issue 123')
    await modal.getByRole('button', { name: 'Nevermind' }).click()

    // GitHub can change filters or move to another page without replacing the toolbar.
    await softNavigate(page, `${sourcePath}?${filter}&page=2`)
    await batch.click()
    await expect(modal.locator('.batchIssuesContainer label')).toHaveText([
      '#17 - Most discussed',
      '#3 - Next most discussed',
      '#75 - On the second page',
    ])
    expect(requests.slice(-2)).toEqual([[query, null], [query, '2']])
    await modal.locator('.repoDropdown').selectOption({ label: 'gatewayapps/target-repo' })
    await modal.getByRole('checkbox', { name: '#3 - Next most discussed' }).check()
    await modal.getByRole('checkbox', { name: '#17 - Most discussed' }).check()
    await modal.getByRole('checkbox', { name: '#75 - On the second page' }).check()
    await modal.getByRole('button', { name: 'Just Clone' }).click()
    await expect(modal.locator('.message')).toHaveText('Done!')
    expect(clonedTitles).toEqual(['On the second page', 'Next most discussed', 'Most discussed'])

    await modal.getByRole('button', { name: 'Nevermind' }).click()
    await softNavigate(page, `${sourcePath}?q=label%3Ano-match`)
    await batch.click()
    await expect(modal.locator('.batchIssuesContainer')).toHaveText('No issues match the current filters.')
    await expect(modal.getByRole('button', { name: 'Just Clone' })).toBeDisabled()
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

  for (const navigation of ['a history update', 'a full navigation']) {
    test(`prefills the native editor and finishes the clone after ${navigation}`, async ({}, testInfo) => {
      context = await launchExtension(testInfo)
      await setExtensionStorage(context, {
        githubToken: 'token',
        mostUsed: ['gatewayapps/target-repo'],
        addBlockquote: false,
        cloneComments: true,
        labelOriginalOnClone: true,
        originalIssueLabel: 'Cloned',
      })
      const sourceApi = `${githubApiOrigin}/repos/gatewayapps/kamino`
      const targetPath = '/gatewayapps/target-repo/issues'
      const targetApi = `${githubApiOrigin}/repos/gatewayapps/target-repo`
      const newIssueUrl = `${githubOrigin}${targetPath}/456`
      const newTitle = 'Edited in GitHub'
      const newBody = 'Updated from the native issue editor.'
      const writes = []

      await context.route(`${sourceApi}/issues/123`, (route) => {
        if (route.request().method() === 'PATCH') {
          writes.push(['close', route.request().postDataJSON()])
        }
        return jsonResponse(route, {
          ...issues[0],
          labels: [{ name: 'needs review' }, { name: 'source-only' }],
          assignees: [{ login: 'octocat' }, { login: 'source-user' }],
          milestone: { title: 'Release 2' },
          node_id: 'source-issue-id',
        })
      })
      await context.route(`${targetApi}/labels/needs%20review`, (route) => jsonResponse(route, { name: 'needs review' }))
      await context.route(`${targetApi}/labels/source-only`, (route) => jsonResponse(route, {}, 404))
      await context.route(`${targetApi}/assignees/octocat`, (route) => route.fulfill({ status: 204 }))
      await context.route(`${targetApi}/assignees/source-user`, (route) => jsonResponse(route, {}, 404))
      await context.route(`${targetApi}/milestones?**`, (route) => jsonResponse(route, [{ title: 'Release 2' }]))
      await context.route(`${githubApiOrigin}/graphql`, (route) => jsonResponse(route, {
        data: { node: { projectItems: { nodes: [
          { project: { url: `${githubOrigin}/orgs/gatewayapps/projects/2`, viewerCanUpdate: true } },
          { project: { url: `${githubOrigin}/orgs/gatewayapps/projects/3`, viewerCanUpdate: false } },
        ] } } },
      }))
      await context.route(`${targetApi}/issues`, (route) => {
        writes.push(['api create'])
        return jsonResponse(route, {})
      })
      await context.route(`${sourceApi}/issues/123/comments?**`, (route) =>
        jsonResponse(route, [{ body: 'Original discussion' }])
      )
      await context.route(`${sourceApi}/labels/Cloned`, (route) => jsonResponse(route, { name: 'Cloned' }))
      for (const [name, url] of [
        ['copied comment', `${targetApi}/issues/456/comments`],
        ['label original', `${sourceApi}/issues/123/labels`],
        ['source comment', `${sourceApi}/issues/123/comments`],
      ]) {
        await context.route(url, (route) => {
          writes.push([name, route.request().postDataJSON()])
          return jsonResponse(route, {}, 201)
        })
      }
      await context.route(`${targetApi}/issues/456`, (route) => jsonResponse(route, {
        number: 456,
        title: newTitle,
        body: newBody,
        created_at: new Date().toISOString(),
        user: { login: 'octocat' },
        html_url: newIssueUrl,
      }))
      await context.route(`${githubOrigin}${targetPath}/new?**`, (route) => route.fulfill({
        contentType: 'text/html',
        body: `<meta name="user-login" content="octocat">
          <main><form><label>Title <input name="title"></label>
          <label>Description <textarea name="body"></textarea></label><button>Create issue</button></form></main>
          <script>
            const draft = new URLSearchParams(location.search)
            document.querySelector('[name=title]').value = draft.get('title')
            document.querySelector('[name=body]').value = draft.get('body')
            document.querySelector('form').addEventListener('submit', (event) => {
              event.preventDefault()
              ${navigation === 'a history update'
                ? `history.pushState({}, '', ${JSON.stringify(newIssueUrl)}); document.querySelector('main').textContent = 'Created'`
                : `location.assign(${JSON.stringify(newIssueUrl)})`}
            })
          </script>`,
      }))

      page = await context.newPage()
      const editor = await openNativeCloneEditor(context, page, githubOrigin, true)
      const { searchParams } = new URL(editor.url())
      expect(Object.fromEntries(searchParams)).toEqual({
        title: issues[0].title,
        body: sourceIssueBody,
        labels: 'needs review',
        assignees: 'octocat',
        milestone: 'Release 2',
        projects: 'gatewayapps/2',
      })
      expect(writes).toEqual([])
      await page.close()
      await editor.getByLabel('Title').fill(newTitle)
      await editor.getByLabel('Description').fill(newBody)
      await editor.getByRole('button', { name: 'Create issue' }).click()
      await expect(editor).toHaveURL(newIssueUrl)
      await expect(editor.getByText('Kamino finished cloning this issue.')).toBeVisible()
      expect(writes).toEqual([
        ['copied comment', { body: 'Original discussion' }],
        ['label original', { labels: ['Cloned'] }],
        ['source comment', { body: `Kamino closed and cloned this issue to [gatewayapps/target-repo](${newIssueUrl})` }],
        ['close', { state: 'closed' }],
      ])
      await editor.reload()
      await expect(editor.locator('#kamino-clone-editor')).toHaveCount(0)
      expect(writes).toHaveLength(4)
    })
  }

  test('restores long Enterprise drafts and requires confirmation for an unobserved submission', async ({}, testInfo) => {
    context = await launchExtension(testInfo)
    await setExtensionStorage(context, {
      githubToken: 'token',
      mostUsed: ['gatewayapps/target-repo'],
      addBlockquote: false,
    })
    const longBody = 'Long description with special characters 🎸 ? & #\n'.repeat(400)
    const targetPath = '/gatewayapps/target-repo/issues'
    const oldIssueUrl = `${enterpriseOrigin}${targetPath}/12`
    const newIssueUrl = `${enterpriseOrigin}${targetPath}/456`
    const sourceApi = `${enterpriseApiOrigin}/repos/gatewayapps/kamino`
    const targetApi = `${enterpriseApiOrigin}/repos/gatewayapps/target-repo`
    const writes = []
    await context.route(`${sourceApi}/issues/123`, (route) => jsonResponse(route, { ...issues[0], body: longBody }))
    await context.route(`${sourceApi}/issues/123/comments`, (route) => {
      writes.push(route.request().postDataJSON())
      return jsonResponse(route, {}, 201)
    })
    await context.route(`${targetApi}/issues/12`, (route) => jsonResponse(route, { number: 12, created_at: '2020-01-01T00:00:00Z' }))
    await context.route(`${targetApi}/issues/456`, (route) =>
      jsonResponse(route, { number: 456, created_at: new Date().toISOString(), html_url: newIssueUrl })
    )
    await context.route(`${enterpriseOrigin}${targetPath}/new?**`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace("${targetPath}/new/choose")</script>`,
    }))
    await context.route(`${enterpriseOrigin}${targetPath}/new/choose`, (route) => route.fulfill({
      contentType: 'text/html',
      body: `<main><a href="${targetPath}/new">Blank issue</a></main>`,
    }))
    await context.route(`${enterpriseOrigin}${targetPath}/new`, (route) => route.fulfill({
      contentType: 'text/html',
      body: '<main><form><label>Title <input name="issue[title]" autofocus></label><label>Description <textarea name="issue[body]"></textarea></label></form></main>',
    }))
    page = await context.newPage()
    const editor = await openNativeCloneEditor(context, page, enterpriseOrigin)
    await editor.getByRole('link', { name: 'Blank issue' }).click()
    await expect(editor.getByLabel('Title')).toHaveValue(issues[0].title)
    await expect(editor.getByLabel('Description')).toHaveValue(longBody)
    expect(writes).toEqual([])

    await editor.goto(oldIssueUrl)
    await editor.getByRole('button', { name: 'Finish Kamino clone' }).click()
    await expect(editor.getByText('This issue existed before', { exact: false })).toBeVisible()
    expect(writes).toEqual([])

    await editor.goto(newIssueUrl)
    await expect(editor.getByRole('button', { name: 'Finish Kamino clone' })).toBeVisible()
    expect(writes).toEqual([])
    await editor.getByRole('button', { name: 'Finish Kamino clone' }).click()
    await expect(editor.getByText('Kamino finished cloning this issue.')).toBeVisible()
    expect(writes).toEqual([{ body: `Kamino cloned this issue to [gatewayapps/target-repo](${newIssueUrl})` }])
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
