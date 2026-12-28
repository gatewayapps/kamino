if (typeof importScripts === 'function') {
  importScripts('lib/populateUrlMetadata.js')
}

const backgroundApi = globalThis.browser ?? globalThis.chrome

function canRunKaminoOnUrl(url) {
  if (!url) {
    return false
  }

  return !populateUrlMetadata(url).error
}

// used when Github uses push state.
backgroundApi.webNavigation.onHistoryStateUpdated.addListener(async (details) => {
  if (details.frameId !== 0 || !canRunKaminoOnUrl(details.url)) {
    return
  }

  try {
    await backgroundApi.scripting.executeScript({
      files: [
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
      ],
      target: { tabId: details.tabId },
    })
    await backgroundApi.scripting.insertCSS({ files: ['css/style.css'], target: { tabId: details.tabId } })
  } catch (ex) {
    console.error(ex)
  }
})

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'installed') {
    chrome.tabs.create({ url: 'https://github.com/gatewayapps/kamino' }, () => {
      console.log('Kamino Github page launched')
    })
  }
})

async function finishCloning(request, sourceTab) {
  const githubOrigin = request.githubOrigin || 'https://github.com'
  const { goToList, createTab, filters } = await backgroundApi.storage.sync.get({
    goToList: false,
    createTab: true,
    filters: [],
  })
  const returnToSource = goToList && sourceTab?.id !== undefined

  if (!returnToSource && !createTab) {
    return
  }

  await new Promise((resolve) => setTimeout(resolve, 1000))

  if (createTab) {
    await backgroundApi.tabs.create({
      url: `${githubOrigin}/${request.repo}/issues/${request.issueNumber}`,
      active: !returnToSource,
    })
  }

  if (returnToSource) {
    const filter = Array.isArray(filters) && filters.find((item) => {
      return (
        (item.githubOrigin || 'https://github.com') === githubOrigin &&
        item.organization === request.organization &&
        item.currentRepo === request.oldRepo
      )
    })

    await backgroundApi.tabs.update(sourceTab.id, {
      url: `${githubOrigin}/${request.organization}/${request.oldRepo}${filter?.filter || ''}`,
      active: true,
    })
  }
}

backgroundApi.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const action =
    request.action === 'goToOptions'
      ? backgroundApi.tabs.create({ url: backgroundApi.runtime.getURL('options.html') })
      : finishCloning(request, sender.tab)

  action.catch((error) => console.error(error)).finally(() => sendResponse())
  return true
})
