var batchRepoList = batchRepoList ?? []
var batchInitializationInterval
var batchIssueLoad

// History navigation can inject this script again in the same document.
if (batchInitializationInterval === undefined) {
  batchInitializationInterval = setInterval(initializeBatchExtension, 1000)
  window.addEventListener('unload', () => clearInterval(batchInitializationInterval))
}

function initializeBatchExtension() {
  if (batchIssueLoad && batchIssueLoad.url !== document.location.href) {
    closeBatchModal()
  }

  if ($('.kaminoButton').length > 0 || $('.batchButton').length > 0) {
    return
  }

  const urlObj = populateUrlMetadata(document.location.href)

  if (urlObj.error || !isIssueListUrl(urlObj)) {
    return
  }

  const mountTarget = getBatchMountTarget()

  if (mountTarget.length === 0) {
    return
  }

  closeBatchModal()
  $('#batchModal').remove()

  const newBtn = $(kaminoTemplates.batchButton).insertBefore(mountTarget)
  const popup = $(kaminoTemplates.batchModal).insertBefore(mountTarget)
  const cloneButtons = popup.find('.cloneAndClose, .cloneAndKeepOpen')

  newBtn.click(() => openBatchModal(popup))

  chrome.storage.sync.get({ githubToken: '' }, ({ githubToken }) => {
    loadBatchRepos(urlObj.githubApiUrl, githubToken)
  })

  cloneButtons.on('click', async (event) => {
    const load = batchIssueLoad
    if (load?.url !== document.location.href) {
      return
    }

    const repoName = popup.find('.repoDropdown option:selected').text()
    // GitHub displays newly created issues newest first in the destination.
    const selected = popup.find('.batchIssuesContainer input:checked').get().reverse()
    if (!repoName || selected.length === 0) {
      return
    }

    const closeOriginal = $(event.currentTarget).hasClass('cloneAndClose')
    const source = populateUrlMetadata(load.url)
    const status = popup.find('.message')
    const updateStatus = (message) => {
      if (batchIssueLoad === load) {
        status.text(message)
      }
    }
    cloneButtons.prop('disabled', true)

    try {
      for (const issue of selected) {
        updateStatus(`Cloning issue #${issue.value}…`)
        await getBatchGithubIssue(repoName, issue.value, closeOriginal, source, updateStatus)
      }
      updateStatus('Done!')
    } catch (error) {
      updateStatus('Batch cloning stopped. Check the destination for issues already cloned.')
      console.error('Kamino could not complete the batch clone.', error)
    } finally {
      if (batchIssueLoad === load) {
        cloneButtons.prop('disabled', false)
      }
    }
  })

  popup.find('.close, .noClone').on('click', closeBatchModal)
}

function isIssueListUrl(urlObj) {
  try {
    const issueListUrl = new URL(urlObj.url)
    return issueListUrl.pathname === `/${urlObj.organization}/${urlObj.currentRepo}/issues`
  } catch {
    return false
  }
}

function getBatchMountTarget() {
  const filterMenu = $('#filters-select-menu')

  if (filterMenu.length > 0) {
    return filterMenu
  }

  const toolbar = $('[data-testid="issue-pr-toolbar"]')
  return toolbar.length ? toolbar.first() : $('[data-testid="issues-list-surface"]').first()
}

async function getBatchIssues(url, signal) {
  // Read the same paginated results that GitHub renders for the active filters and sort.
  const firstPage = new URL(url)
  firstPage.searchParams.delete('page')
  firstPage.hash = ''
  const issuePath = `${firstPage.pathname}/`
  const issues = new Map()
  const visitedPages = new Set()
  let pageUrl = firstPage

  while (pageUrl && !visitedPages.has(pageUrl.href)) {
    visitedPages.add(pageUrl.href)
    const response = await fetch(pageUrl, { mode: 'same-origin', signal })
    if (!response.ok) {
      throw new Error(`GitHub returned HTTP ${response.status} for the issue list`)
    }

    const page = new DOMParser().parseFromString(await response.text(), 'text/html')
    const titleLinks = page.querySelectorAll(
      'a[data-testid="issue-listitem-title-link"][href], [js-issue-row] a[data-hovercard-type="issue"][href]'
    )
    if (!titleLinks.length && !page.querySelector('[data-testid="issues-list-surface"], #js-issues-search-results')) {
      throw new Error('GitHub issue list markup could not be found')
    }

    for (const link of titleLinks) {
      const issueUrl = new URL(link.getAttribute('href'), pageUrl)
      const issueNumber = issueUrl.pathname.slice(issuePath.length)
      if (
        issueUrl.origin === firstPage.origin &&
        issueUrl.pathname.startsWith(issuePath) &&
        /^\d+$/.test(issueNumber) &&
        !issues.has(issueNumber)
      ) {
        issues.set(issueNumber, link.textContent.trim())
      }
    }

    const next = page.querySelector('nav a[rel="next"]:not([aria-disabled="true"]), .paginate-container a.next_page')
    pageUrl = next ? new URL(next.getAttribute('href'), pageUrl) : null
    if (pageUrl && (pageUrl.origin !== firstPage.origin || pageUrl.pathname !== firstPage.pathname)) {
      throw new Error('GitHub issue list pagination left the source repository')
    }
  }

  return issues
}

function getBatchRepos(url) {
  return batchAjaxRequest('GET', '', url).then((repos) => {
    batchRepoList = batchRepoList.concat(repos.data)
    // does the user have more repos
    var linkstring = repos.header.getResponseHeader('Link')
    if (linkstring) {
      var nextLink = undefined
      var linkArray = linkstring.split(',')
      linkArray.forEach((link) => {
        if (link.indexOf('rel="next"') > -1) {
          const re = /\<(.*?)\>/
          nextLink = link.match(re)[1]
        }
      })

      compileBatchRepositoryList(repos.data)

      if (nextLink) {
        return getBatchRepos(nextLink)
      } else {
        return null
      }
    } else {
      compileBatchRepositoryList(repos.data)
      return null
    }
  })
}

function loadBatchRepos(githubApiUrl, githubToken) {
  // wire up search value change events
  var lastValue = ''
  $('.repoSearch').on('change keyup paste mouseup', function () {
    if ($(this).val() != lastValue) {
      lastValue = $(this).val()
      searchBatchRepositories(lastValue)
    }
  })

  // if there's no personal access token, disable the button
  if (githubToken === '') {
    console.warn('disabling button because there is no Personal Access Token for authentication with Github')
    $('.batchButton').prop('disabled', true)
  } else {
    $('.batchButton').prop('disabled', false)
  }

  batchRepoList = []

  // clear the list each time to avoid duplicates
  $('.repoDropdown').empty()

  // add separator headers
  $('.repoDropdown').append('<option class="dropdown-header dropdown-header-used" disabled>Last Used</option>')
  $('.repoDropdown').append('<option class="dropdown-header dropdown-header-rest" disabled>The Rest</option>')

  getBatchRepos(`${githubApiUrl}user/repos?per_page=100`).then(() => {})
}

function compileBatchRepositoryList(list, searchTerm) {
  chrome.storage.sync.get(
    {
      mostUsed: [],
    },
    (item) => {
      // check for a populated list
      if (item.mostUsed && item.mostUsed.length > 0) {
        // show used separator header
        $('.dropdown-header-used').addClass('active')

        var mostUsed = item.mostUsed

        // filter out most used by search term
        if (searchTerm && searchTerm !== '') {
          mostUsed = item.mostUsed.filter((item, index) => {
            return item.indexOf(searchTerm) > -1
          })
        }

        // hide header if there are no last used items
        if (!mostUsed || mostUsed.length === 0) {
          $('.dropdown-header-used').removeClass('active')
        }

        mostUsed.forEach((repoFull) => {
          addBatchRepoToList(repoFull, 'used')

          // remove the item from the main repos list
          list = list.filter((i) => {
            return i.full_name !== repoFull
          })
        })
      } else {
        $('.dropdown-header-used').removeClass('active')
      }

      // show or hide rest header based on number of items
      if (!list || list.length === 0) {
        $('.dropdown-header-rest').removeClass('active')
      } else {
        $('.dropdown-header-rest').addClass('active')
      }

      list.forEach((repo) => {
        addBatchRepoToList(repo.full_name)
      })
    },
  )
}

function searchBatchRepositories(searchTerm) {
  // first look for any already loaded values in the repo dropdown
  var matches = batchRepoList.filter((item, index) => {
    return item.full_name.indexOf(searchTerm) > -1
  })

  // remove all items that are not a dropdown header
  // and hide headers
  $('.repoDropdown :not(.dropdown-header)').remove()
  $('.dropdown-header-used').removeClass('active')
  $('.dropdown-header-rest').removeClass('active')

  compileBatchRepositoryList(matches, searchTerm)
}

function getBatchSyncStorage(defaults) {
  return new Promise((resolve) => {
    chrome.storage.sync.get(defaults, resolve)
  })
}

function getBatchDatePart(timestamp) {
  return timestamp ? timestamp.split('T')[0] : ''
}

function formatBatchClonedBody(body, options) {
  if (!body) {
    return ''
  }

  return options.addBlockquote ? addBlockQuote(body) : body
}

function applyBatchCloneTextOptions(text, options) {
  let updatedText = text

  if (options.preventMentions) {
    updatedText = preventMentions(updatedText)
  }

  if (options.preventReferences) {
    updatedText = preventReferences(updatedText)
  }

  return updatedText
}

function createBatchClonedIssueBody(oldIssue, sourceIssueReference, options) {
  const clonedBody = formatBatchClonedBody(oldIssue.body, options)

  if (!options.addBlockquote) {
    return applyBatchCloneTextOptions(clonedBody, options)
  }

  const createdAt = getBatchDatePart(oldIssue.created_at)
  const attribution = `**[<img src="https://avatars.githubusercontent.com/u/${oldIssue.user.id}?s=17&v=4" width="17" height="17"> ${oldIssue.user.login}](${oldIssue.user.html_url})** cloned issue [${sourceIssueReference}](${oldIssue.html_url}) on ${createdAt}:`
  const newIssueBody = `${attribution}${clonedBody ? ` \n\n${clonedBody}` : ''}`

  return applyBatchCloneTextOptions(newIssueBody, options)
}

function createBatchClonedCommentBody(comment, options) {
  const clonedBody = formatBatchClonedBody(comment.body, options)

  if (!options.addBlockquote) {
    return applyBatchCloneTextOptions(clonedBody, options)
  }

  const createdAt = getBatchDatePart(comment.created_at)
  const attribution = `**[<img src="https://avatars.githubusercontent.com/u/${comment.user.id}?s=17&v=4" width="17" height="17"> ${comment.user.login}](${comment.user.html_url})** commented [on ${createdAt}](${comment.html_url}):`
  const newCommentBody = `${attribution}${clonedBody ? ` \n\n${clonedBody}` : ''}`

  return applyBatchCloneTextOptions(newCommentBody, options)
}

async function getBatchGithubIssue(destinationRepo, sourceIssueNumber, closeOriginal, source, updateStatus) {
  const { currentRepo, githubApiUrl, organization } = source
  const sourceRepoUrl = `${githubApiUrl}repos/${organization}/${currentRepo}`
  const sourceIssueUrl = `${sourceRepoUrl}/issues/${sourceIssueNumber}`
  const destinationRepoUrl = `${githubApiUrl}repos/${destinationRepo}`

  // Issues must be enabled in the destination repository.
  await batchAjaxRequest('PATCH', { has_issues: true, name: destinationRepo.split('/')[1] }, destinationRepoUrl)
  const { data: oldIssue } = await batchAjaxRequest('GET', undefined, sourceIssueUrl)
  updateStatus(`Creating issue #${sourceIssueNumber} at ${destinationRepo}…`)

  const options = await getBatchSyncStorage({
    addBlockquote: true,
    labelOriginalOnClone: false,
    originalIssueLabel: '',
    preventMentions: false,
    preventReferences: false,
  })

  const newIssue = {
    title: oldIssue.title,
    body: createBatchClonedIssueBody(oldIssue, `${organization}/${currentRepo}#${sourceIssueNumber}`, options),
    labels: oldIssue.labels,
  }
  const response = await batchAjaxRequest('POST', newIssue, `${destinationRepoUrl}/issues`)

  await cloneBatchIssueComments(
    response.data.number,
    destinationRepoUrl,
    `${sourceIssueUrl}/comments?per_page=100`,
  )

  await labelOriginalIssue(batchAjaxRequest, sourceRepoUrl, sourceIssueNumber, options)
  await commentOnBatchIssue(destinationRepo, sourceIssueUrl, response.data, closeOriginal)

  if (closeOriginal) {
    updateStatus(`Closing issue #${sourceIssueNumber}…`)
    await batchAjaxRequest('PATCH', { state: 'closed' }, sourceIssueUrl)
    updateStatus(`Issue #${sourceIssueNumber} closed`)
  }
}

async function cloneBatchIssueComments(newIssue, destinationRepoUrl, url) {
  const options = await getBatchSyncStorage({
    addBlockquote: true,
    cloneComments: false,
    preventMentions: false,
    preventReferences: false,
  })

  if (!options.cloneComments) {
    return null
  }

  const comments = await batchAjaxRequest('GET', '', url)

  if (!comments || !comments.data || comments.data.length === 0) {
    return comments
  }

  for (const current of comments.data) {
    const comment = {
      body: createBatchClonedCommentBody(current, options),
    }

    await batchAjaxRequest('POST', comment, `${destinationRepoUrl}/issues/${newIssue}/comments`)
  }

  return comments
}

async function commentOnBatchIssue(repo, sourceIssueUrl, newIssue, closeOriginal) {
  const newIssueLink = `[${repo}](${newIssue.html_url})`
  const comment = {
    body: closeOriginal
      ? `Kamino closed and cloned this issue to ${newIssueLink}`
      : `Kamino cloned this issue to ${newIssueLink}`,
  }

  const item = await getBatchSyncStorage({
    disableCommentsOnOriginal: false,
  })

  if (!item.disableCommentsOnOriginal) {
    await batchAjaxRequest('POST', comment, `${sourceIssueUrl}/comments`)
  }
}

function batchAjaxRequest(type, data, url) {
  return new Promise((resolve, reject) => {
    chrome.storage.sync.get(
      {
        githubToken: '',
      },
      (item) => {
        $.ajax({
          type: type,
          beforeSend: (request) => {
            request.setRequestHeader('Authorization', `token ${item.githubToken}`)
            request.setRequestHeader('Content-Type', 'application/json')
          },
          data: JSON.stringify(data),
          url: url,
        })
          .done((data, status, header) => {
            resolve({
              data: data,
              status: status,
              header: header,
            })
          })
          .fail((xhr, textStatus, errorThrown) => {
            reject({ xhr, textStatus, errorThrown })
          })
      },
    )
  })
}

function addIssueToList(container, issueNumber, issueTitle) {
  const inputId = `kamino-batch-issue-${issueNumber}`
  $('<div>').css('padding', '5px').append(
    $('<input>', { type: 'checkbox', id: inputId, value: issueNumber }),
    $('<label>', { for: inputId }).text(`#${issueNumber} - ${issueTitle}`)
  ).appendTo(container)
}

function addBatchRepoToList(repoFullName, section) {
  // add the repo to the list
  const periodReplace = repoFullName.replace(/\./g, '_').replace(/\//g, '_')

  // determine where the item needs to go
  if (section === 'used') {
    if ($(`#${periodReplace}`).length === 0) {
      $('.dropdown-header-rest').before(
        `<option data-toggle="modal" id="${periodReplace}" data-target="#batchModal"><a class="repoItem" href="#" title="${repoFullName}">${repoFullName}</a></option>`,
      )
    }
  } else {
    $('.repoDropdown').append(
      `<option data-toggle="modal" id="${periodReplace}" data-target="#batchModal"><a class="repoItem" href="#" title="${repoFullName}">${repoFullName}</a></option>`,
    )
  }
}

function closeBatchModal() {
  batchIssueLoad?.controller.abort()
  batchIssueLoad = undefined
  $('#batchModal').removeClass('in').css('display', '')
}

async function openBatchModal(popup) {
  const source = populateUrlMetadata(document.location.href)
  if (source.error || !isIssueListUrl(source)) {
    return
  }

  closeBatchModal()
  const load = { url: source.url, controller: new AbortController() }
  batchIssueLoad = load
  const container = popup.find('.batchIssuesContainer')
  const cloneButtons = popup.find('.cloneAndClose, .cloneAndKeepOpen')
  container.text('Loading issues…')
  popup.find('.message').empty()
  cloneButtons.prop('disabled', true)
  popup.addClass('in').css('display', 'block')

  try {
    const issues = await getBatchIssues(load.url, load.controller.signal)
    if (batchIssueLoad !== load || load.url !== document.location.href) {
      return
    }

    container.empty()
    for (const [issueNumber, issueTitle] of issues) {
      addIssueToList(container, issueNumber, issueTitle)
    }
    if (issues.size) {
      cloneButtons.prop('disabled', false)
    } else {
      container.text('No issues match the current filters.')
    }
  } catch (error) {
    if (batchIssueLoad === load && load.url === document.location.href) {
      container.text('Could not load the GitHub issue list.')
      console.error('Kamino could not load issues for batch cloning.', error)
    }
  }
}
