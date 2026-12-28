async function getOrCreateCloneLabel(request, repoLabelsUrl, name) {
  const labelUrl = `${repoLabelsUrl}/${encodeURIComponent(name)}`

  try {
    return await request('GET', undefined, labelUrl)
  } catch (error) {
    if (error.xhr?.status !== 404) {
      throw error
    }
  }

  try {
    return await request('POST', { name, color: 'ededed' }, repoLabelsUrl)
  } catch (error) {
    if (error.xhr?.status !== 422) {
      throw error
    }

    // Another clone may have created the label since the first lookup.
    return request('GET', undefined, labelUrl)
  }
}

async function labelOriginalIssue(request, sourceRepoUrl, issueNumber, options) {
  const name = options.originalIssueLabel?.trim()
  if (!options.labelOriginalOnClone || !name) {
    return
  }

  try {
    const { data: label } = await getOrCreateCloneLabel(request, `${sourceRepoUrl}/labels`, name)
    await request('POST', { labels: [label.name] }, `${sourceRepoUrl}/issues/${issueNumber}/labels`)
  } catch (error) {
    console.warn(`Kamino could not add the label "${name}" to original issue #${issueNumber} after cloning.`, error)
  }
}
