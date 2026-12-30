const cloneEditorActions = new Map()

function cloneEditorKey(tabId) {
  return `cloneEditor:${tabId}`
}

async function openCloneEditor(request, sender) {
  const tab = await backgroundApi.tabs.get(sender.tab.id)
  const sourceUrl = new URL(request.sourceUrl)
  const currentUrl = new URL(tab.url)
  const source = populateUrlMetadata(sourceUrl.href)
  const issuePath = `/${source.organization}/${source.currentRepo}/issues/${source.issueNumber}`
  if (source.error || !/^[1-9]\d*$/.test(source.issueNumber) || sourceUrl.pathname !== issuePath
    || currentUrl.pathname !== issuePath || currentUrl.origin !== sourceUrl.origin
    || new URL(sender.url).origin !== sourceUrl.origin) {
    throw new Error('Expected an issue as the clone source')
  }
  if (!/^[\w-]+\/[\w.-]+$/.test(request.repo)) {
    throw new Error('Expected a destination repository')
  }

  const url = new URL(`/${request.repo}/issues/new`, source.githubOrigin)
  if (url.pathname !== `/${request.repo}/issues/new`) {
    throw new Error('Invalid destination repository')
  }
  url.searchParams.set('title', request.title)
  for (const name of ['labels', 'assignees', 'milestone', 'projects']) {
    if (request.metadata[name]) {
      url.searchParams.set(name, request.metadata[name])
    }
  }
  const withBody = new URL(url)
  withBody.searchParams.set('body', request.body)
  // Keep the full draft in browser session storage if it is too large to send in a URL.
  let editorUrl = withBody.href.length <= 7500 ? withBody : url
  if (editorUrl.href.length > 7500) {
    editorUrl = new URL(url.pathname, url.origin)
    editorUrl.searchParams.set('title', request.title)
  }

  const editorTab = await backgroundApi.tabs.create({ url: 'about:blank', active: false })
  const key = cloneEditorKey(editorTab.id)
  try {
    await backgroundApi.storage.session.set({
      [key]: {
        source,
        sourceTabId: sender.tab.id,
        repo: request.repo,
        title: request.title,
        body: request.body,
        closeOriginal: request.closeOriginal,
        openedAt: Date.now(),
      },
    })
    await backgroundApi.tabs.update(editorTab.id, { url: editorUrl.href, active: true })
  } catch (error) {
    await backgroundApi.tabs.remove(editorTab.id)
    throw error
  }
}

async function handleCloneEditorMessage(request, sender) {
  if (sender.frameId !== 0 || sender.tab?.id === undefined) {
    return
  }
  if (request.action === 'openCloneEditor') {
    return openCloneEditor(request, sender)
  }

  const tabId = sender.tab.id
  const url = new URL(request.pageUrl)
  if (url.origin !== new URL(sender.url).origin) {
    return
  }
  const key = cloneEditorKey(tabId)
  const previous = cloneEditorActions.get(key)
  const action = (async () => {
    await previous?.catch(() => {})
    if (request.action === 'cloneEditorFinish') {
      const tabUrl = new URL((await backgroundApi.tabs.get(tabId)).url)
      if (tabUrl.origin !== url.origin || tabUrl.pathname !== url.pathname) {
        return
      }
    }
    return updateCloneEditor(request, url, key)
  })()
  cloneEditorActions.set(key, action)
  try {
    return await action
  } finally {
    if (cloneEditorActions.get(key) === action) {
      cloneEditorActions.delete(key)
    }
  }
}

async function updateCloneEditor(request, url, key) {
  const { [key]: draft } = await backgroundApi.storage.session.get(key)
  if (!draft) {
    return
  }
  const issuesPath = `/${draft.repo.toLowerCase()}/issues/`
  if (url.origin !== draft.source.githubOrigin || !url.pathname.toLowerCase().startsWith(issuesPath)) {
    return
  }

  const page = url.pathname.slice(issuesPath.length).replace(/\/$/, '')
  if (page === 'new' || page === 'new/choose') {
    if (draft.finishing) {
      return
    }
    if (request.action === 'cloneEditorDraft') {
      return { title: draft.title, body: draft.body }
    }
    if (request.action === 'cloneEditorSubmit') {
      draft.submission = { ...request.submission, at: Date.now() }
      await backgroundApi.storage.session.set({ [key]: draft })
    }
    if (request.action === 'cloneEditorFollowLink' && draft.submission) {
      delete draft.submission
      await backgroundApi.storage.session.set({ [key]: draft })
    }
  }
  if (request.action === 'cloneEditorFinish' && /^[1-9]\d*$/.test(page)) {
    return finishCloneEditor(request.confirmed, draft, page, key)
  }
}

async function finishCloneEditor(confirmed, draft, number, key) {
  if (draft.finishing) {
    return draft.finishing === number ? { status: 'failed' } : undefined
  }
  const submitted = draft.submission
  if (!confirmed && (!submitted?.title || Date.now() - submitted.at > 120000)) {
    return { status: 'confirm' }
  }

  const { githubToken, ...options } = await backgroundApi.storage.sync.get({
    githubToken: '',
    ...singleIssueCloneOptions(),
  })
  const request = (method, data, url) => cloneEditorApiRequest(githubToken, method, data, url)
  const apiIssueUrl = `${draft.source.githubApiUrl}repos/${draft.repo}/issues/${number}`
  let issue
  try {
    const response = await request('GET', undefined, apiIssueUrl)
    issue = response.data
  } catch {
    return { status: confirmed ? 'unavailable' : 'confirm' }
  }

  const created = Date.parse(issue.created_at)
  const existedBeforeDraft = !(created >= Math.floor(draft.openedAt / 1000) * 1000)
  const isSource = draft.repo.toLowerCase() === `${draft.source.organization}/${draft.source.currentRepo}`.toLowerCase()
    && number === draft.source.issueNumber
  if (String(issue.number) !== number || issue.pull_request || isSource || existedBeforeDraft) {
    return { status: 'existing' }
  }

  if (!confirmed && (
    created < Math.floor(submitted.at / 1000) * 1000 ||
    issue.title?.trim() !== submitted.title.trim() ||
    (submitted.body !== undefined && normalizeCloneEditorBody(issue.body) !== normalizeCloneEditorBody(submitted.body)) ||
    (submitted.login && issue.user?.login?.toLowerCase() !== submitted.login.toLowerCase())
  )) {
    return { status: 'confirm' }
  }

  // Claim this issue before writing so reloads and repeated navigation cannot post duplicate comments.
  await backgroundApi.storage.session.set({
    [key]: { source: draft.source, repo: draft.repo, finishing: number },
  })
  try {
    await completeSingleIssueClone(request, draft.source, draft.repo, {
      number,
      html_url: `${draft.source.githubOrigin}/${draft.repo}/issues/${number}`,
    }, draft.closeOriginal, options)
  } catch (error) {
    console.error('Kamino could not complete the clone after issue creation.', error)
    return { status: 'failed' }
  }
  await backgroundApi.storage.session.remove(key)

  // Only return to the source list if that tab is still displaying the source issue.
  try {
    const sourceTab = await backgroundApi.tabs.get(draft.sourceTabId)
    const original = new URL(draft.source.url)
    const current = new URL(sourceTab.url)
    if (original.origin === current.origin && original.pathname === current.pathname) {
      await finishCloning({
        githubOrigin: draft.source.githubOrigin,
        organization: draft.source.organization,
        oldRepo: draft.source.currentRepo,
      }, sourceTab, true)
    }
  } catch {
    // The source tab can be closed or navigated independently of the editor.
  }
  return { status: 'complete' }
}

function normalizeCloneEditorBody(body) {
  return (body ?? '').replace(/\r\n/g, '\n').trimEnd()
}

async function cloneEditorApiRequest(token, method, data, url) {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `token ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) {
    const error = new Error(`GitHub returned HTTP ${response.status}`)
    // The shared original-label helper checks this status for missing or duplicate labels.
    error.xhr = { status: response.status }
    throw error
  }
  return { data: response.status === 204 ? undefined : await response.json() }
}
