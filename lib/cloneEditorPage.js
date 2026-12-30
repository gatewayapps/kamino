var cloneEditorPagePath
var cloneEditorPageEvents

function sendCloneEditorMessage(action, fields) {
  return chrome.runtime.sendMessage({ ...fields, action, pageUrl: location.href })
}

async function startCloneEditorPage() {
  const path = location.pathname + location.search
  if (path === cloneEditorPagePath) {
    return
  }
  cloneEditorPagePath = path
  if (cloneEditorPageEvents) {
    cloneEditorPageEvents.abort()
    document.getElementById('kamino-clone-editor')?.remove()
  }

  const { error, issueNumber } = populateUrlMetadata(location.href)
  if (error) {
    return
  }
  const events = new AbortController()
  cloneEditorPageEvents = events

  if (issueNumber === 'new') {
    const edited = new WeakSet()
    document.addEventListener('input', (event) => {
      if (event.isTrusted) {
        edited.add(event.target)
      }
    }, { capture: true, signal: events.signal })
    const draft = await sendCloneEditorMessage('cloneEditorDraft')
    if (draft?.title && !events.signal.aborted) {
      watchCloneEditor(draft, edited, events.signal)
    }
  } else if (/^[1-9]\d*$/.test(issueNumber)) {
    const result = await sendCloneEditorMessage('cloneEditorFinish')
    if (result && !events.signal.aborted) {
      showCloneEditorResult(result, events.signal)
    }
  }
}

function cloneEditorFields(scope = document) {
  const title = scope.querySelector(
    'input[name="issue[title]"], input[name="title"], input#issue_title, input[placeholder="Title"], input[placeholder="Add a title"], input[aria-label="Title"]'
  ) ?? Array.from(scope.querySelectorAll('input[type="text"], input:not([type])')).find((input) =>
    Array.from(input.labels ?? []).some((label) => /^(?:add a )?(?:issue )?title\b/i.test(label.textContent.trim()))
  )
  const container = title?.closest('form, [role="dialog"]') ?? scope
  const template = new URLSearchParams(location.search).get('template') ?? ''
  const body = /\.ya?ml$/i.test(template) ? undefined : container.querySelector(
    'textarea[name="issue[body]"], textarea[name="body"], textarea#issue_body, textarea[aria-label="Description"], textarea[placeholder^="Add your description here"]'
  )
  return { title, body }
}

function watchCloneEditor(draft, edited, signal) {
  const panel = cloneEditorPanel('Create the issue in GitHub. If the editor stays open, follow the new issue link in this tab.')
  const copy = cloneEditorButton('Copy cloned description', async () => {
    try {
      await navigator.clipboard.writeText(draft.body)
      panel.querySelector('[role="status"]').textContent = 'Cloned description copied.'
    } catch {
      const text = document.createElement('textarea')
      text.readOnly = true
      text.value = draft.body
      text.setAttribute('aria-label', 'Cloned description')
      copy.replaceWith(text)
      text.select()
    }
  })
  if (draft.body) {
    panel.append(copy)
  }

  const params = new URLSearchParams(location.search)
  const metadata = ['labels', 'assignees', 'milestone', 'projects']
  if (metadata.some((name) => params.has(name)) && /404|not found/i.test(document.title)) {
    for (const name of metadata) {
      params.delete(name)
    }
    const link = document.createElement('a')
    link.href = `${location.pathname}?${params}`
    link.textContent = 'Open editor without preset metadata'
    panel.append(link)
  }

  const filled = new Set()
  const prefill = () => {
    const { title, body } = cloneEditorFields()
    for (const [name, input] of Object.entries({ title, body })) {
      if (!input || filled.has(name) || input.disabled || input.readOnly) {
        continue
      }
      filled.add(name)
      if (!input.value && !edited.has(input) && draft[name]) {
        const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, draft[name])
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    const container = title?.closest('form, [role="dialog"]') ?? document.querySelector('main') ?? document.body
    if (panel.parentElement !== container) {
      container.prepend(panel)
    }
    if (filled.has('title') && (filled.has('body') || !draft.body || /\.ya?ml$/i.test(params.get('template') ?? ''))) {
      observer.disconnect()
    }
  }

  const observer = new MutationObserver(prefill)
  observer.observe(document.body, { childList: true, subtree: true })
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  prefill()

  const recordSubmission = (scope) => {
    const { title, body } = cloneEditorFields(scope)
    if (!title?.value.trim()) {
      return
    }
    sendCloneEditorMessage('cloneEditorSubmit', {
      submission: {
        title: title.value,
        body: body?.value,
        login: document.querySelector('meta[name="user-login"]')?.content,
      },
    }).catch(console.error)
  }

  document.addEventListener('click', (event) => {
    if (!event.isTrusted || !(event.target instanceof Element)) {
      return
    }
    const button = event.target.closest('button, input[type="submit"], [role="button"]')
    const label = button?.getAttribute('aria-label') || button?.textContent.trim() || button?.value
    if (button && !button.disabled && /^(create(?: (?:new )?issue)?|submit new issue)$/i.test(label ?? '')) {
      recordSubmission(button.closest('form, [role="dialog"]') ?? document)
    }
    const link = event.target.closest('a[href]')
    if (link?.origin === location.origin && /\/issues\/[1-9]\d*\/?$/.test(link.pathname)) {
      sendCloneEditorMessage('cloneEditorFollowLink').catch(console.error)
    }
  }, { capture: true, signal })
  document.addEventListener('submit', (event) => {
    if (event.isTrusted) {
      recordSubmission(event.target)
    }
  }, { capture: true, signal })
}

function showCloneEditorResult(result, signal) {
  const messages = {
    confirm: 'If this is the issue you just created, confirm it to finish the Kamino clone.',
    unavailable: 'Kamino could not verify this issue in GitHub yet. Try again after the issue is available.',
    existing: 'This issue existed before the Kamino editor opened. Open the newly created issue in this tab to finish the clone.',
    failed: 'GitHub created the issue, but Kamino could not finish every clone action. Check the two issues for any missing comments, labels, or changes.',
    complete: 'Kamino finished cloning this issue.',
  }
  const panel = cloneEditorPanel(messages[result.status] ?? result.error)
  if (result.status === 'confirm' || result.status === 'unavailable') {
    const button = cloneEditorButton('Finish Kamino clone', async () => {
      button.disabled = true
      try {
        const next = await sendCloneEditorMessage('cloneEditorFinish', { confirmed: true })
        if (next && !signal.aborted) {
          panel.remove()
          showCloneEditorResult(next, signal)
        }
      } finally {
        button.disabled = false
      }
    })
    panel.append(button)
  }
  const container = document.querySelector('main') ?? document.body
  container.prepend(panel)
}

function cloneEditorPanel(message) {
  const panel = document.createElement('div')
  panel.id = 'kamino-clone-editor'
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  status.textContent = message
  panel.append(status)
  return panel
}

function cloneEditorButton(label, onClick) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'btn'
  button.textContent = label
  button.addEventListener('click', onClick)
  return button
}

startCloneEditorPage().catch(console.error)
