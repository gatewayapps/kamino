# Kamino - The GitHub issue cloning tool

[![All Contributors](https://img.shields.io/badge/all_contributors-15-orange.svg?style=flat-square)](#contributors)

Kamino is a browser extension for Chrome, Edge, and Firefox desktop. It adds a button to GitHub issue pages that lets you clone an issue to any other repository in which you are a contributor or member.

## How do I use it?

For Chrome, install [Kamino from the Chrome Web Store](https://chrome.google.com/webstore/detail/kamino/ffdebockfdjileaojbbccofhgncmioaf/), then open its options from `chrome://extensions`. For Firefox desktop 140 or later, follow the [Firefox installation steps](#try-kamino-in-firefox) and find Kamino's settings under Extensions in `about:addons`.

Create a [GitHub Personal Access Token (PAT)](https://github.com/settings/tokens) with the following scope:

- `repo - all`

If you don't know how to create a PAT or need help, check out Creating a token section [here](https://help.github.com/articles/creating-a-personal-access-token-for-the-command-line/)

Once you have your PAT, enter it on the Options screen for Kamino and click `Save`. After that is done, go to any GitHub issue page in which you are a member and you should see a button labeled `Clone to`.

Kamino also supports GitHub Enterprise Server hosts such as `https://github.mycompany.com`. For Enterprise use, create the PAT on that Enterprise host; Kamino will use that host's `/api/v3` API instead of `api.github.com`.

# Features

## Settings

- `Go to original repo's issue list after cloning` will navigate to the issue list for the repo from which the cloning was done
- `Create tab for cloned issue` will open a new tab and navigate to the newly cloned issue
- `Copy comments when cloning issue` will copy all comments when the issue is cloned
- `Label original issue after cloning` adds the chosen label to each original issue. Enable the option and enter a label name. Kamino creates the label in the original repository if needed.
- `Disable Kamino automatic comments on original issue` will disable automatic comments on the original issue by Kamino

## Normal operations

Clicking this button will display a dropdown list of repos. Selecting a repo will ask you to perform one of the following actions:

- `Clone and Close` will clone the issue and automatically close the original issue
- `Just Clone` will clone the issue and keep the original issue open. This is useful if you've got shared code bases across repos and the issue is similar or the same across repos.
- `Edit before cloning` opens the destination's GitHub issue editor with the cloned title, description, and supported metadata. You can choose to close the original after creation. If Kamino asks you to confirm the new issue, select `Finish Kamino clone` on its page in the editor tab.
- `Nevermind` will close the modal and no action will be performed

## Last used

Kamino will remember the last 5 repositories you cloned to so that it will be easy for you to find. If you are someone that is a member of a lot of repos, this should be very handy!

## Quick clone

Kamino now supports a quick clone feature. The last repository you cloned to will be shown on a button next to the dropdown. Rather than having to pick the item from the repo list, you can simply click the button to clone to your last used repository!

## Search a Repository

For those who have a large number of repositories, Kamino has now introduced a search feature. This can be used to filter the list of repositories quickly. Thanks to [@CamSoper](https://github.com/CamSoper) for the request!

## Batch Cloning(EXPERIMENTAL!!!)

For those who require the ability to clone multiple issues all at once to a repository, there is now a Batch Clone button on the issue list page. This will display a popup that asks where the issue(s) should be cloned and which issue(s) should be cloned. Again, this is a new feature(as of May 2021) and Kamino wasn't meant to do batch cloning, so use at your own risk but I appreciate any and all feedback.

Apply filters and sorting in GitHub before opening **Batch Clone**. The picker follows the filtered issue list across pages. The selected clones appear in the same order when the destination issue list is sorted by **Newest**.

### How does it work?

Kamino uses content scripts to add a button to GitHub issue pages and the GitHub API to fetch and clone issues.

### Wait a minute, something's not working! Or I'd like to leave feedback

If you find an issue, feel free to create an issue here. If you think of a way Kamino can be enhanced, also create an issue outlining your feature.

### Privacy stuff

Kamino stores your token and preferences in the browser's extension storage, which can sync across devices if you enable browser sync. Kamino sends your token to the GitHub API or your GitHub Enterprise Server to authenticate requests. Direct clones and copied comments go to the destination repository through that API. When you edit before cloning, supported draft fields can appear in the GitHub editor URL, and Kamino holds the draft in browser session storage while you edit. Kamino has no telemetry or developer-operated server.

## Release automation

Kamino has manual GitHub Actions workflows for the Chrome Web Store and Mozilla Add-ons. Both use the version in `manifest.json`. Increase it before submitting an update to either store.

## Testing

Run unit tests with:

```sh
yarn test
```

Run the browser-based extension smoke tests with:

```sh
yarn playwright install chromium
yarn test:e2e
```

The Playwright suite loads Kamino as an unpacked Chromium extension and uses mocked GitHub pages/API responses.

### Try Kamino in Firefox

Run `yarn build:firefox` to create `dist/kamino-firefox-v<manifest version>.zip`. In Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select the ZIP. The add-on stays installed until Firefox restarts. [Mozilla's temporary installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

For permanent installation, submit the Firefox ZIP to Mozilla Add-ons for signing. [Mozilla's publishing guide](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/)

### Package the extension

```sh
yarn build
```

This creates `dist/kamino-v<manifest version>.zip`, which is the package to upload to the Chrome Web Store. The build includes the extension runtime files and leaves out development-only files such as tests, `node_modules`, and Git metadata.

Before uploading a release, update the `version` field in `manifest.json`; Chrome Web Store rejects uploads that do not increase the extension version.

### Upload or publish locally

Set these environment variables before uploading:

- `CWS_CLIENT_ID`
- `CWS_CLIENT_SECRET`
- `CWS_REFRESH_TOKEN`
- `CWS_PUBLISHER_ID`
- `CWS_EXTENSION_ID`

For local releases, you can put those values in a root `.env` file. `.env` is ignored by Git.

Then run one of these commands:

```sh
yarn upload:chrome
yarn release:chrome
```

`yarn upload:chrome` uploads the new zip but does not submit it for review. `yarn release:chrome` uploads the zip and submits it for review using the store item's existing visibility settings.

The deploy script also supports:

```sh
node scripts/deploy-chrome-web-store.js --publish --staged
node scripts/deploy-chrome-web-store.js --publish --skip-review
node scripts/deploy-chrome-web-store.js --publish --deploy-percentage 25
node scripts/deploy-chrome-web-store.js --dry-run
```

### Publish Chrome from GitHub Actions

1. Open **Settings → Environments** in the repository and create `chrome-web-store`. Set **Deployment branches and tags** to your release branch if you want to restrict which refs can publish. You can also add required reviewers. [GitHub environment settings](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
2. Add `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, and `CWS_REFRESH_TOKEN` as environment secrets. If local publishing already works, use the same credentials. To create them, enable the Chrome Web Store API in Google Cloud, configure the OAuth consent screen, and create a web OAuth client with `https://developers.google.com/oauthplayground` as an authorized redirect URI. In OAuth Playground, select **Use your own OAuth credentials** and authorize `https://www.googleapis.com/auth/chromewebstore` with a Google account that can publish Kamino. Exchange the authorization code and save the refresh token. [Chrome Web Store OAuth setup](https://developer.chrome.com/docs/webstore/using-api/#initial-setup)
3. Add `CWS_PUBLISHER_ID` and `CWS_EXTENSION_ID` as environment variables. Find the publisher ID under **Publisher → Settings** in the Developer Dashboard. Kamino's extension ID is `ffdebockfdjileaojbbccofhgncmioaf`. [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
4. Open **Actions → Publish Chrome Web Store → Run workflow** and select the release branch. The workflow tests and packages Kamino, uploads the ZIP to the store, and submits it for review when **publish** is selected. To upload a draft, clear **publish** and leave **staged** and **skip_review** off. You can submit that draft later from the Developer Dashboard.

If your OAuth consent screen is set to **External** and **Testing**, the refresh token for this scope expires after seven days. [Google refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)

If the workflow reports `invalid_grant`, generate a new refresh token in OAuth Playground using the same OAuth client ID and secret configured in GitHub. Replace `CWS_REFRESH_TOKEN` in the `chrome-web-store` environment and run the workflow again. This error occurs before the ZIP upload, so you can retry the same version for this failed run. [Google OAuth error reference](https://developers.google.com/identity/protocols/oauth2/web-server)

If the workflow stops after reporting `Upload state: SUCCEEDED`, check the draft version in the Developer Dashboard and submit it there. `SUCCEEDED` confirms the ZIP upload. The review submission is a separate step. [Chrome Web Store publishing workflow](https://developer.chrome.com/docs/webstore/using-api/#publishing_workflow)

### Publish Firefox from GitHub Actions

1. Sign in to the [Mozilla Add-ons Developer Hub](https://addons.mozilla.org/developers/) and create [AMO API credentials](https://addons.mozilla.org/developers/addon/api/key/). Use an account with publishing access if Kamino is already listed. The Firefox add-on ID is `kamino@gatewayapps.com`.
2. Create a `firefox-add-ons` environment under **Settings → Environments** and add `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` as environment secrets. You can restrict the deployment branch and require approval there.
3. Once the workflow is on the default branch, open **Actions → Publish Firefox Add-on → Run workflow** and select your release branch. The workflow runs the tests, lints the Firefox package, and saves the ZIP as an artifact. With **publish** selected, it submits the package to the public Mozilla Add-ons channel. Also select **initial_listing** for the first public submission to include [Kamino's listing metadata](.github/firefox-listing.json).

The publish job finishes after Mozilla accepts the submission. Check the Developer Hub for review and signing status. [Mozilla's web-ext signing reference](https://extensionworkshop.com/documentation/develop/web-ext-command-reference/#web-ext-sign)

## Contributors

Thanks goes to these wonderful people ([emoji key](https://allcontributors.org/docs/en/emoji-key)):

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/johnmurphy01"><img src="https://avatars2.githubusercontent.com/u/2939548?v=4?s=100" width="100px;" alt="John Murphy"/><br /><sub><b>John Murphy</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=johnmurphy01" title="Code">💻</a> <a href="#design-johnmurphy01" title="Design">🎨</a> <a href="https://github.com/gatewayapps/kamino/commits?author=johnmurphy01" title="Documentation">📖</a> <a href="#ideas-johnmurphy01" title="Ideas, Planning, & Feedback">🤔</a> <a href="#maintenance-johnmurphy01" title="Maintenance">🚧</a> <a href="#projectManagement-johnmurphy01" title="Project Management">📆</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/danielgary"><img src="https://avatars2.githubusercontent.com/u/5438098?v=4?s=100" width="100px;" alt="Daniel Gary"/><br /><sub><b>Daniel Gary</b></sub></a><br /><a href="#ideas-danielgary" title="Ideas, Planning, & Feedback">🤔</a> <a href="https://github.com/gatewayapps/kamino/commits?author=danielgary" title="Code">💻</a> <a href="https://github.com/gatewayapps/kamino/issues?q=author%3Adanielgary" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://www.linkedin.com/in/mossadeqzia"><img src="https://avatars3.githubusercontent.com/u/3779697?v=4?s=100" width="100px;" alt="Mossadeq Zia"/><br /><sub><b>Mossadeq Zia</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Amzia" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/demianmnave"><img src="https://avatars3.githubusercontent.com/u/1405982?v=4?s=100" width="100px;" alt="demianmnave"/><br /><sub><b>demianmnave</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Ademianmnave" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/eswsalesapgcgemea"><img src="https://avatars3.githubusercontent.com/u/37366579?v=4?s=100" width="100px;" alt="eswsalesapgcgemea"/><br /><sub><b>eswsalesapgcgemea</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Aeswsalesapgcgemea" title="Bug reports">🐛</a> <a href="#ideas-eswsalesapgcgemea" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://about.me/camthegeek"><img src="https://avatars0.githubusercontent.com/u/137648?v=4?s=100" width="100px;" alt="Cam Soper"/><br /><sub><b>Cam Soper</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3ACamSoper" title="Bug reports">🐛</a> <a href="#ideas-CamSoper" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/adamperlin"><img src="https://avatars3.githubusercontent.com/u/10533886?v=4?s=100" width="100px;" alt="Adam Perlin"/><br /><sub><b>Adam Perlin</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=adamperlin" title="Code">💻</a></td>
    </tr>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://hazelnotes.org"><img src="https://avatars1.githubusercontent.com/u/158141?v=4?s=100" width="100px;" alt="Ryan Betts"/><br /><sub><b>Ryan Betts</b></sub></a><br /><a href="#ideas-rbetts" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://jamieW.io"><img src="https://avatars2.githubusercontent.com/u/30516128?v=4?s=100" width="100px;" alt="Jamie Woodmancy"/><br /><sub><b>Jamie Woodmancy</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=jamie29w" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/eragon512"><img src="https://avatars2.githubusercontent.com/u/9765685?v=4?s=100" width="100px;" alt="Anirud Samala"/><br /><sub><b>Anirud Samala</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=eragon512" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://www.paulvogel.me"><img src="https://avatars3.githubusercontent.com/u/4786628?v=4?s=100" width="100px;" alt="Paul Vogel"/><br /><sub><b>Paul Vogel</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Apavog" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/justinneff"><img src="https://avatars3.githubusercontent.com/u/8649832?v=4?s=100" width="100px;" alt="Justin Neff"/><br /><sub><b>Justin Neff</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/pulls?q=is%3Apr+reviewed-by%3Ajustinneff" title="Reviewed Pull Requests">👀</a> <a href="#ideas-justinneff" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/mcnewbk"><img src="https://avatars1.githubusercontent.com/u/4582269?v=4?s=100" width="100px;" alt="Brandon McNew"/><br /><sub><b>Brandon McNew</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/pulls?q=is%3Apr+reviewed-by%3Amcnewbk" title="Reviewed Pull Requests">👀</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://www.linkedin.com/in/juliawillson/"><img src="https://avatars2.githubusercontent.com/u/1253399?v=4?s=100" width="100px;" alt="Julia"/><br /><sub><b>Julia</b></sub></a><br /><a href="#ideas-fuzzyweapon" title="Ideas, Planning, & Feedback">🤔</a></td>
    </tr>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="http://schouten-lebbing.nl"><img src="https://avatars2.githubusercontent.com/u/7613738?v=4?s=100" width="100px;" alt="Kjeld Schouten"/><br /><sub><b>Kjeld Schouten</b></sub></a><br /><a href="#ideas-Ornias1993" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/SteffanoP"><img src="https://avatars1.githubusercontent.com/u/26782009?v=4?s=100" width="100px;" alt="Steffano Pereira"/><br /><sub><b>Steffano Pereira</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3ASteffanoP" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://www.linkedin.com/in/emfinger"><img src="https://avatars0.githubusercontent.com/u/213467?v=4?s=100" width="100px;" alt="William Emfinger"/><br /><sub><b>William Emfinger</b></sub></a><br /><a href="#ideas-finger563" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/jmah-cc"><img src="https://avatars2.githubusercontent.com/u/57732952?v=4?s=100" width="100px;" alt="Jay Mahendru"/><br /><sub><b>Jay Mahendru</b></sub></a><br /><a href="#ideas-jmah-cc" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/sjsaha"><img src="https://avatars0.githubusercontent.com/u/7125423?v=4?s=100" width="100px;" alt="sjsaha"/><br /><sub><b>sjsaha</b></sub></a><br /><a href="#ideas-sjsaha" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/knutwannheden"><img src="https://avatars3.githubusercontent.com/u/408765?v=4?s=100" width="100px;" alt="Knut Wannheden"/><br /><sub><b>Knut Wannheden</b></sub></a><br /><a href="#ideas-knutwannheden" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/jlczuk"><img src="https://avatars2.githubusercontent.com/u/8922067?v=4?s=100" width="100px;" alt="John L. Czukkermann"/><br /><sub><b>John L. Czukkermann</b></sub></a><br /><a href="#ideas-jlczuk" title="Ideas, Planning, & Feedback">🤔</a></td>
    </tr>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="http://www.marcoagerosa.com"><img src="https://avatars0.githubusercontent.com/u/1161086?v=4?s=100" width="100px;" alt="Marco Aurelio Gerosa"/><br /><sub><b>Marco Aurelio Gerosa</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=marcogerosa" title="Documentation">📖</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://fred.dev"><img src="https://avatars3.githubusercontent.com/u/1170989?v=4?s=100" width="100px;" alt="Frédéric Harper"/><br /><sub><b>Frédéric Harper</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Afharper" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://maciejwalkowiak.com"><img src="https://avatars.githubusercontent.com/u/1357927?v=4?s=100" width="100px;" alt="Maciej Walkowiak"/><br /><sub><b>Maciej Walkowiak</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=maciejwalkowiak" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/NathanWaddell121107"><img src="https://avatars.githubusercontent.com/u/45477581?v=4?s=100" width="100px;" alt="Nathan Waddell"/><br /><sub><b>Nathan Waddell</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=NathanWaddell121107" title="Code">💻</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://daksh.eu.org"><img src="https://avatars.githubusercontent.com/u/43648146?v=4?s=100" width="100px;" alt="Daksh P. Jain"/><br /><sub><b>Daksh P. Jain</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=Daksh777" title="Documentation">📖</a> <a href="#ideas-Daksh777" title="Ideas, Planning, & Feedback">🤔</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/HolgerSin"><img src="https://avatars.githubusercontent.com/u/86824184?v=4?s=100" width="100px;" alt="Holger"/><br /><sub><b>Holger</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3AHolgerSin" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://email.thomas694 AT gmail DOT com"><img src="https://avatars.githubusercontent.com/u/71355143?v=4?s=100" width="100px;" alt="Thomas"/><br /><sub><b>Thomas</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=thomas694" title="Code">💻</a> <a href="https://github.com/gatewayapps/kamino/issues?q=author%3Athomas694" title="Bug reports">🐛</a></td>
    </tr>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/msrj14"><img src="https://avatars.githubusercontent.com/u/148959961?v=4?s=100" width="100px;" alt="msrj14"/><br /><sub><b>msrj14</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Amsrj14" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="http://www.liquidcms.ca"><img src="https://avatars.githubusercontent.com/u/355815?v=4?s=100" width="100px;" alt="Peter Lindstrom"/><br /><sub><b>Peter Lindstrom</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Aliquidcms" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://www.splintered.co.uk"><img src="https://avatars.githubusercontent.com/u/895831?v=4?s=100" width="100px;" alt="Patrick H. Lauke"/><br /><sub><b>Patrick H. Lauke</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Apatrickhlauke" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://kiwix.org"><img src="https://avatars.githubusercontent.com/u/1029718?v=4?s=100" width="100px;" alt="Kelson"/><br /><sub><b>Kelson</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3Akelson42" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://mohammadlotfi.com"><img src="https://avatars.githubusercontent.com/u/87372623?v=4?s=100" width="100px;" alt="Mohammad Lotfi Akbarabadi"/><br /><sub><b>Mohammad Lotfi Akbarabadi</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/issues?q=author%3AMohammadLotfiA" title="Bug reports">🐛</a></td>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/brandonadams5"><img src="https://avatars.githubusercontent.com/u/126356161?v=4?s=100" width="100px;" alt="brandonadams5"/><br /><sub><b>brandonadams5</b></sub></a><br /><a href="https://github.com/gatewayapps/kamino/commits?author=brandonadams5" title="Code">💻</a></td>
    </tr>
  </tbody>
</table>

<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->

<!-- ALL-CONTRIBUTORS-LIST:END -->

This project follows the [all-contributors](https://github.com/all-contributors/all-contributors) specification. Contributions of any kind welcome!
