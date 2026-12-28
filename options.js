const labelOriginalOnCloneInput = document.getElementById('label-original-on-clone')
const originalIssueLabelInput = document.getElementById('original-issue-label')

// Saves options to chrome.storage
function save_options() {
  originalIssueLabelInput.value = originalIssueLabelInput.value.trim()
  if (!originalIssueLabelInput.reportValidity()) {
    return
  }

  const token = document.getElementById('github-pat').value
  const goToList = document.getElementById('go-to-issue-list').checked
  const createTab = document.getElementById('create-tab').checked
  const cloneComments = document.getElementById('clone-comments').checked
  const disableCommentsOnOriginal = document.getElementById('disable-comment-on-original').checked
  const addBlockquote = document.getElementById('add-blockquote').checked
  const preventReferences = document.getElementById('prevent-references').checked
  const preventMentions = document.getElementById('prevent-mentions').checked

  chrome.storage.sync.set(
    {
      githubToken: token,
      goToList,
      createTab,
      cloneComments,
      labelOriginalOnClone: labelOriginalOnCloneInput.checked,
      originalIssueLabel: originalIssueLabelInput.value,
      disableCommentsOnOriginal,
      addBlockquote,
      preventMentions,
      preventReferences,
    },
    function () {
      // Update status to let user know options were saved.
      const status = document.getElementById('status')
      status.textContent = 'Settings saved.'
      setTimeout(function () {
        status.textContent = ''
      }, 750)
    }
  )
}

function paypal_donate() {
  window.open('https://www.paypal.me/johnmurphy01', '_blank')
}

// Restores options
function restore_options() {
  chrome.storage.sync.get(
    {
      githubToken: '',
      goToList: false,
      createTab: true,
      cloneComments: false,
      labelOriginalOnClone: false,
      originalIssueLabel: '',
      disableCommentsOnOriginal: false,
      addBlockquote: true,
      preventMentions: false,
      preventReferences: false,
    },
    function (items) {
      document.getElementById('github-pat').value = items.githubToken
      document.getElementById('go-to-issue-list').checked = items.goToList
      document.getElementById('create-tab').checked = items.createTab
      document.getElementById('clone-comments').checked = items.cloneComments
      labelOriginalOnCloneInput.checked = items.labelOriginalOnClone
      originalIssueLabelInput.value = items.originalIssueLabel
      originalIssueLabelInput.disabled = !items.labelOriginalOnClone
      document.getElementById('disable-comment-on-original').checked = items.disableCommentsOnOriginal
      document.getElementById('add-blockquote').checked = items.addBlockquote
      document.getElementById('prevent-mentions').checked = items.preventMentions
      document.getElementById('prevent-references').checked = items.preventReferences
    }
  )
}

document.addEventListener('DOMContentLoaded', restore_options)
labelOriginalOnCloneInput.addEventListener('change', () => {
  originalIssueLabelInput.disabled = !labelOriginalOnCloneInput.checked
})
document.getElementById('saveButton').addEventListener('click', save_options)
document.getElementById('paypal-button').addEventListener('click', paypal_donate)
