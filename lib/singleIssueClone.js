function getDatePart(timestamp) {
  return timestamp ? timestamp.split('T')[0] : ''
}

function applyCloneTextOptions(text, options, githubHost) {
  let updatedText = text

  if (options.preventMentions) {
    updatedText = preventMentions(updatedText)
  }

  if (options.preventReferences) {
    updatedText = preventReferences(updatedText, githubHost)
  }

  return updatedText
}

function formatClonedBody(body, options) {
  if (!body) {
    return ''
  }

  return options.addBlockquote ? addBlockQuote(body) : body
}

function createClonedIssueBody(oldIssue, sourceIssueReference, options) {
  const clonedBody = formatClonedBody(oldIssue.body, options)

  if (!options.addBlockquote) {
    return applyCloneTextOptions(clonedBody, options)
  }

  const createdAt = getDatePart(oldIssue.created_at)
  const attribution = `**[<img src="https://avatars.githubusercontent.com/u/${oldIssue.user.id}?s=17&v=4" width="17" height="17"> ${oldIssue.user.login}](${oldIssue.user.html_url})** cloned issue [${sourceIssueReference}](${oldIssue.html_url}) on ${createdAt}:`
  const newIssueBody = `${attribution}${clonedBody ? ` \n\n${clonedBody}` : ''}`

  return applyCloneTextOptions(newIssueBody, options)
}

function createClonedCommentBody(comment, options, githubHost) {
  const clonedBody = formatClonedBody(comment.body, options)

  if (!options.addBlockquote) {
    return applyCloneTextOptions(clonedBody, options, githubHost)
  }

  const createdAt = getDatePart(comment.created_at)
  const attribution = `**[<img src="https://avatars.githubusercontent.com/u/${comment.user.id}?s=17&v=4" width="17" height="17"> ${comment.user.login}](${comment.user.html_url})** [commented](${comment.html_url}) on ${createdAt}:`
  const newCommentBody = `${attribution}${clonedBody ? ` \n\n${clonedBody}` : ''}`

  return applyCloneTextOptions(newCommentBody, options, githubHost)
}

function singleIssueCloneOptions() {
  return {
    addBlockquote: true,
    labelOriginalOnClone: false,
    originalIssueLabel: '',
    preventMentions: false,
    preventReferences: false,
    cloneComments: false,
    disableCommentsOnOriginal: false,
  }
}

async function completeSingleIssueClone(request, source, repo, newIssue, closeOriginal, options) {
  const sourceRepoUrl = `${source.githubApiUrl}repos/${source.organization}/${source.currentRepo}`
  const sourceIssueUrl = `${sourceRepoUrl}/issues/${source.issueNumber}`
  const destIssueUrl = `${source.githubApiUrl}repos/${repo}/issues/${newIssue.number}`

  if (options.cloneComments) {
    const { data: comments } = await request('GET', undefined, `${sourceIssueUrl}/comments?per_page=100`)
    for (const comment of comments ?? []) {
      const body = createClonedCommentBody(comment, options, source.githubHost)
      await request('POST', { body }, `${destIssueUrl}/comments`)
    }
  }

  await labelOriginalIssue(request, sourceRepoUrl, source.issueNumber, options)
  if (!options.disableCommentsOnOriginal) {
    const action = closeOriginal ? 'closed and cloned' : 'cloned'
    await request('POST', { body: `Kamino ${action} this issue to [${repo}](${newIssue.html_url})` }, `${sourceIssueUrl}/comments`)
  }
  if (closeOriginal) {
    await request('PATCH', { state: 'closed' }, sourceIssueUrl)
  }
}
