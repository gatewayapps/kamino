var token
var repoList = repoList ?? []
var githubApiUrl = githubApiUrl ?? 'https://api.github.com/'
var issueInitializationTimeout
var initializedIssuePath

// History navigation can inject this script again in the same document.
if (
  issueInitializationTimeout === undefined &&
  (initializedIssuePath !== document.location.pathname || !$('.kaminoButton').length) &&
  isIssueDetailUrl(populateUrlMetadata(document.location.href))
) {
  issueInitializationTimeout = setTimeout(initializeExtension, 1000)
}

function initializeExtension() {
  issueInitializationTimeout = undefined

  const {
    currentRepo,
    error,
    githubApiUrl: currentGithubApiUrl,
    githubOrigin,
    issueNumber,
    organization,
    url,
  } = populateUrlMetadata(document.location.href)

  if (error) {
    return
  }

  githubApiUrl = currentGithubApiUrl

  if (!isIssueDetailUrl({ currentRepo, issueNumber, organization, url })) {
    return
  }

  // if the page is a pull request page(view or create)
  // or the page is a new issue page
  // or there is a Kamino button in the DOM, exit
  if (
    url.indexOf(`${organization}/${currentRepo}/compare/`) > -1 ||
    url.indexOf(`${organization}/${currentRepo}/pull/`) > -1 ||
    url.indexOf(`${organization}/${currentRepo}/issues/new`) > -1 ||
    $('.kaminoButton').length > 0 ||
    $('.batchButton').length > 0
  ) {
    return
  }

  saveAppliedFilters({ currentRepo, githubOrigin, issueNumber, organization, url })

  const kaminoButton = $(kaminoTemplates.button)
  const modal = $(kaminoTemplates.modal)

  let targetElement;

  if ($('.sidebar-assignee').length) {
    targetElement = $('.sidebar-assignee');
  } else if ($('[data-testid="sidebar-section"]').length) {
    targetElement = $('[data-testid="sidebar-section"]').first();
  } else {
    console.warn("It appears GitHub has changed their page structure, preventing the Kamino button from being rendered. Please go to https://github.com/gatewayapps/kamino and create an issue and we will try to remedy the issue as quickly as possible. Thanks");
    return;
  }

  $(kaminoButton).insertBefore(targetElement)
  $(modal).insertBefore(targetElement)
  initializedIssuePath = document.location.pathname

  const kaminoButtonExists = $('.kaminoButton').length > 0
  $('.btn-group').removeClass('open')

  chrome.storage.sync.get(
    {
      githubToken: '',
    },
    (item) => {
      token = item.githubToken

      if (kaminoButtonExists) {
        loadRepos()
      }
    }
  )

  $('.kaminoButton').click(() => {
    openDropdown()
  })

  $('.quickClone').click(() => {
    if ($('.quickClone').attr('data-repo') === undefined) {
      openDropdown()
    } else {
      itemClick($('.quickClone').attr('data-repo'))
    }
  })

  $('.cloneAndClose').click(async () => {
    toggleModal(false)
    await getGithubIssue($('.cloneAndClose').attr('data-repo'), true)
  })

  $('.cloneAndKeepOpen').click(async () => {
    toggleModal(false)
    await getGithubIssue($('.cloneAndKeepOpen').attr('data-repo'), false)
  })

  modal.find('.editBeforeCloning').click(async () => {
    const buttons = modal.find('button')
    const message = modal.find('.cloneEditorError')
    const repo = modal.find('.cloneAndKeepOpen').attr('data-repo')
    const closeOriginal = modal.find('.closeAfterEditing').prop('checked')
    buttons.prop('disabled', true)
    message.prop('hidden', true)

    try {
      const draft = await prepareCloneEditor(repo)
      const result = await chrome.runtime.sendMessage({
        action: 'openCloneEditor',
        ...draft,
        repo,
        closeOriginal,
      })
      if (result?.error) {
        throw new Error(result.error)
      }
      toggleModal(false)
    } catch (error) {
      message.text(error.message || 'Kamino could not prepare the issue editor.').prop('hidden', false)
    } finally {
      buttons.prop('disabled', false)
    }
  })

  $('.close').click(() => {
    toggleModal(false)
  })

  $('.noClone').click(() => {
    toggleModal(false)
  })
}

function isIssueDetailUrl(urlMetadata) {
  try {
    const issueUrl = new URL(urlMetadata.url)
    return (
      issueUrl.pathname === `/${urlMetadata.organization}/${urlMetadata.currentRepo}/issues/${urlMetadata.issueNumber}` &&
      !isNaN(urlMetadata.issueNumber)
    )
  } catch {
    return false
  }
}

function saveAppliedFilters(urlMetadata) {
  const { currentRepo, githubOrigin, issueNumber, organization, url } = urlMetadata

  // url should have /issues and should not track any url that has an issue number at the end
  if (url.indexOf('/issues') > 0 && isNaN(issueNumber)) {
    const querystring = url.substring(url.indexOf('/issues'))

    // another check to try and prevent a bad querystring from being added to filters
    if (querystring.indexOf('?') === 0) {
      return
    }

    var newFilter = {
      filter: querystring,
      githubOrigin,
      organization,
      currentRepo,
    }

    chrome.storage.sync.get(
      {
        filters: [],
      },
      (item) => {
        const { filters, changed } = createFilters(newFilter, item)

        // only save if changed, otherwise the max quota per minute will be exceeded throwing errors
        if (changed) {
          chrome.storage.sync.set({
            filters,
          })
        }
      }
    )
  }
}

async function getRepos(url) {
  const response = await ajaxRequest('GET', '', url)

  repoList = repoList.concat(response.data)

  const linkValue = response.header.getResponseHeader('Link')
  if (linkValue) {
    let nextLink
    const links = linkValue.split(',')

    links.forEach((link) => {
      if (link.indexOf('rel="next"') > -1) {
        const re = /\<(.*?)\>/
        nextLink = link.match(re)[1]
      }
    })

    compileRepositoryList(response.data)

    if (nextLink) {
      return await getRepos(nextLink)
    } else {
      return null
    }
  } else {
    compileRepositoryList(response.data)
    return null
  }
}

async function loadRepos() {
  let lastValue = ''

  $('.repoSearch').on('change keyup paste mouseup', function () {
    if ($(this).val() != lastValue) {
      lastValue = $(this).val()
      searchRepositories(lastValue)
    }
  })

  $('.kamino-heading').click(() => {
    chrome.runtime.sendMessage({ action: 'goToOptions' }, () => {})
  })

  if (!token) {
    console.warn(
      'disabling button because there is no Personal Access Token for authentication with GitHub. Please check your Kamino settings to make sure there is a stored Access Token'
    )
    $('.kaminoButton').prop('disabled', true)
    $('.quickClone').prop('disabled', true)
  }

  repoList = []

  $('.repoDropdown').empty()
  $('.repoDropdown').append('<li class="dropdown-header dropdown-header-used">Last Used</li>')
  $('.repoDropdown').append('<li class="dropdown-header dropdown-header-rest">The Rest</li>')

  await getRepos(`${githubApiUrl}user/repos?per_page=100`)
}

function compileRepositoryList(mainRepoList, searchTerm) {
  chrome.storage.sync.get(
    {
      mostUsed: [],
    },
    (item) => {
      if (item.mostUsed && item.mostUsed.length > 0) {
        $('.quickClone').attr('data-repo', item.mostUsed[0])
        $('.quickClone').text(`Clone to ${item.mostUsed[0].substring(item.mostUsed[0].indexOf('/') + 1)}`)
        $('.dropdown-header-used').addClass('active')

        let mostUsed = item.mostUsed

        if (searchTerm && searchTerm !== '') {
          mostUsed = item.mostUsed.filter((item) => {
            return item.indexOf(searchTerm) > -1
          })
        }

        if (!mostUsed || mostUsed.length === 0) {
          $('.dropdown-header-used').removeClass('active')
        }

        mostUsed.forEach((fullRepositoryName) => {
          addRepoToList(fullRepositoryName, 'used')

          mainRepoList = mainRepoList.filter((i) => {
            return i.full_name !== fullRepositoryName
          })
        })
      } else {
        $('.dropdown-header-used').removeClass('active')
        $('.quickClone').text('Clone to')
      }

      if (!mainRepoList || mainRepoList.length === 0) {
        $('.dropdown-header-rest').removeClass('active')
      } else {
        $('.dropdown-header-rest').addClass('active')
      }

      mainRepoList.forEach((repo) => {
        addRepoToList(repo.full_name)
      })
    }
  )
}

function searchRepositories(searchTerm) {
  var repositoryMatches = repoList.filter((item) => {
    return item.full_name.indexOf(searchTerm) > -1
  })

  $('.repoDropdown :not(.dropdown-header)').remove()
  $('.dropdown-header-used').removeClass('active')
  $('.dropdown-header-rest').removeClass('active')

  compileRepositoryList(repositoryMatches, searchTerm)
}

async function getGithubIssue(repo, closeOriginal) {
  const source = populateUrlMetadata(document.location.href)
  if (source.error) {
    return
  }

  const repoName = repo.split('/')[1]
  const destRepoUrl = `${source.githubApiUrl}repos/${repo}`

  // The direct clone flow enables issues in the destination repository if needed.
  await ajaxRequest('PATCH', { has_issues: true, name: repoName }, destRepoUrl)

  const [{ data: oldIssue }, options] = await Promise.all([
    fetchSourceIssue(source),
    getSyncStorage(singleIssueCloneOptions()),
  ])
  const newIssue = {
    title: oldIssue.title,
    body: createClonedIssueBody(oldIssue, `${source.organization}/${source.currentRepo}#${source.issueNumber}`, options),
    labels: oldIssue.labels,
  }
  const response = await ajaxRequest('POST', newIssue, `${destRepoUrl}/issues`)
  await completeSingleIssueClone(ajaxRequest, source, repo, response.data, closeOriginal, options)
  goToIssueList(repo, response.data.number, source.organization, source.currentRepo)
}

function fetchSourceIssue(source) {
  const repoUrl = `${source.githubApiUrl}repos/${source.organization}/${source.currentRepo}`
  return ajaxRequest('GET', undefined, `${repoUrl}/issues/${source.issueNumber}`)
}

async function prepareCloneEditor(repo) {
  const source = populateUrlMetadata(document.location.href)
  const target = repoList.find((item) => item.full_name === repo)
  if (target?.has_issues === false) {
    throw new Error('Enable Issues in the destination repository before opening its issue editor.')
  }

  const [{ data: issue }, options] = await Promise.all([
    fetchSourceIssue(source),
    getSyncStorage(singleIssueCloneOptions()),
  ])
  const body = createClonedIssueBody(issue, `${source.organization}/${source.currentRepo}#${source.issueNumber}`, options)
  const metadata = await getCloneEditorMetadata(source, target, repo, issue)
  return { sourceUrl: source.url, title: issue.title, body, metadata }
}

async function getCloneEditorMetadata(source, target, repo, issue) {
  const permissions = target?.permissions
  if (permissions && !permissions.admin && !permissions.maintain && !permissions.push && !permissions.triage) {
    return {}
  }

  const repoUrl = `${source.githubApiUrl}repos/${repo}`
  const getOptional = async (url, data) => {
    try {
      return await ajaxRequest(data ? 'POST' : 'GET', data, url, { retryLimit: 0, timeout: 5000 })
    } catch {
      return undefined
    }
  }
  const labels = (issue.labels ?? [])
    .map((label) => typeof label === 'string' ? label : label.name)
    .filter((name) => name && !name.includes(','))
  const assignees = (issue.assignees ?? []).map((user) => user.login)
  const [availableLabels, availableAssignees, milestone, projects] = await Promise.all([
    Promise.all(labels.map(async (name) => {
      const label = await getOptional(`${repoUrl}/labels/${encodeURIComponent(name)}`)
      return label?.data?.name
    })),
    Promise.all(assignees.map(async (login) => {
      const result = await getOptional(`${repoUrl}/assignees/${encodeURIComponent(login)}`)
      return result?.header.status === 204 ? login : undefined
    })),
    findCloneEditorMilestone(getOptional, repoUrl, issue.milestone?.title),
    getCloneEditorProjects(getOptional, source, issue.node_id),
  ])
  return {
    labels: availableLabels.filter(Boolean).join(','),
    assignees: availableAssignees.filter(Boolean).join(','),
    milestone,
    projects: projects.join(','),
  }
}

async function findCloneEditorMilestone(getOptional, repoUrl, title) {
  if (!title) {
    return
  }

  for (let page = 1; ; page += 1) {
    const result = await getOptional(`${repoUrl}/milestones?state=open&per_page=100&page=${page}`)
    const match = result?.data?.find?.((milestone) => milestone.title === title)
    if (match || !result?.header.getResponseHeader('Link')?.includes('rel="next"')) {
      return match?.title
    }
  }
}

async function getCloneEditorProjects(getOptional, source, issueId) {
  if (!issueId) {
    return []
  }

  const graphqlUrl = source.githubOrigin === 'https://github.com'
    ? 'https://api.github.com/graphql'
    : `${source.githubOrigin}/api/graphql`
  const result = await getOptional(graphqlUrl, {
    query: `query ($id: ID!) {
      node(id: $id) {
        ... on Issue {
          projectItems(first: 100, includeArchived: false) {
            nodes { project { url closed viewerCanUpdate } }
          }
        }
      }
    }`,
    variables: { id: issueId },
  })

  return (result?.data?.data?.node?.projectItems?.nodes ?? []).flatMap(({ project }) => {
    if (!project?.viewerCanUpdate || project.closed) {
      return []
    }
    const url = new URL(project.url)
    const match = url.pathname.match(/^\/(?:orgs|users)\/([^/]+)\/projects\/(\d+)\/?$/)
    return url.origin === source.githubOrigin && match ? [`${match[1]}/${match[2]}`] : []
  })
}

function getSyncStorage(defaults) {
  return new Promise((resolve) => {
    chrome.storage.sync.get(defaults, resolve)
  })
}

function goToIssueList(repo, issueNumber, org, oldRepo) {
  const { githubOrigin } = populateUrlMetadata(document.location.href)
  chrome.runtime.sendMessage(
    { repo: repo, issueNumber: issueNumber, organization: org, oldRepo: oldRepo, githubOrigin },
    () => {}
  )
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function shouldRetryAjax(xhr, textStatus) {
  if (textStatus === 'timeout') {
    return true
  }

  if (!xhr) {
    return false
  }

  if ([429, 502, 503, 504].includes(xhr.status)) {
    return true
  }

  return xhr.status === 403
}

function makeAjaxRequest(settings) {
  return new Promise((resolve, reject) => {
    $.ajax(settings)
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
  })
}

async function ajaxRequest(type, data, url, options = {}) {
  const item = await getSyncStorage({
    githubToken: '',
  })
  const retryLimit = options.retryLimit ?? 3

  token = item.githubToken

  for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
    try {
      return await makeAjaxRequest({
        type: type,
        beforeSend: (request) => {
          request.setRequestHeader('Authorization', `token ${token}`)
          request.setRequestHeader('Content-Type', 'application/json')
        },
        data: JSON.stringify(data),
        timeout: options.timeout ?? 30000,
        url: url,
      })
    } catch (error) {
      if (attempt === retryLimit || !shouldRetryAjax(error.xhr, error.textStatus)) {
        throw error
      }

      await delay(1000 * (attempt + 1))
    }
  }
}

function addRepoToList(repoFullName, section) {
  // replace slashes and periods because they aren't valid HTML ids
  const periodReplace = repoFullName.replace(/\./g, '_').replace(/\//g, '_')
  const listItem = `<li data-toggle="modal" id="${periodReplace}" data-target="#kaminoModal"><a class="repoItem" href="#" title="${repoFullName}">${repoFullName}</a></li>`

  if (section === 'used') {
    if ($(`#${periodReplace}`).length === 0) {
      $('.dropdown-header-rest').before(listItem)
    }
  } else {
    $('.repoDropdown').append(listItem)
  }

  $(`#${periodReplace}`).bind('click', () => {
    itemClick(repoFullName)
  })
}

function addToMostUsed(repo) {
  chrome.storage.sync.get(
    {
      mostUsed: [],
    },
    (item) => {
      if (
        item.mostUsed.find((e) => {
          return e === repo
        })
      ) {
        const index = item.mostUsed.indexOf(repo)

        item.mostUsed.splice(index, 1)
        item.mostUsed.unshift(repo)

        if (item.mostUsed.length > 5) {
          item.mostUsed.pop()
        }
      } else {
        item.mostUsed.unshift(repo)

        if (item.mostUsed.length > 5) {
          item.mostUsed.pop()
        }
      }

      chrome.storage.sync.set({
        mostUsed: item.mostUsed,
      })
    }
  )
}

function openDropdown() {
  if ($('.btn-group').hasClass('open')) {
    $('.btn-group').removeClass('open')
  } else {
    $('.btn-group').addClass('open')
  }
}

function itemClick(repo) {
  addToMostUsed(repo)

  $('.cloneAndClose').attr('data-repo', repo)
  $('.cloneAndKeepOpen').attr('data-repo', repo)
  $('.confirmText').text(
    `Clone this issue to ${repo}, or open GitHub’s issue editor to make changes first.`
  )
  $('#kaminoModal .closeAfterEditing').prop('checked', false)
  $('#kaminoModal .cloneEditorError').prop('hidden', true)
  toggleModal(true)
}

function toggleModal(open) {
  if (open) {
    $('#kaminoModal').addClass('in')
    $('#kaminoModal').css('display', 'block')
  } else {
    $('#kaminoModal').removeClass('in')
    $('#kaminoModal').css('display', '')
  }
}
