# Folio

[简体中文](README.md) · English

Read slides and code side by side with the explanation. Select a page citation or a line number to return to the source. Folio runs on your computer. You do not need a Folio account or a hosted Folio server.

## Run it

**Mac app** — If you have an app archive, unzip it and drag Folio.app into Applications. It includes the runtime. The test build uses an ad hoc signature and has no Apple notarization. If macOS blocks it, keep system protections enabled and use the source option below.

**From source** — Install [Node.js](https://nodejs.org/) 22.13 or later. Run this from the extracted project folder. No npm install is required.

```sh
node start.mjs --browser
```

The service listens on a random port on `127.0.0.1`. Keep the session URL private. Stop the server with Control + C.

## Try a task

1. Choose English at the top right. Use **Try a lecture** or **Try code** for built-in examples with prepared answers. Neither needs a model.
2. Open a PPTX or PDF to summarize a range, explain a figure or create a quiz. For a project, import a source ZIP or a public GitHub URL and follow the reading route or execution walkthrough.
3. Import or export a `.folio-skill` under Quick actions. Inspect the full prompt before saving or sharing. An import does not run code or contact a model.

## Where data goes

- For offline reading, download a local [Ollama](https://ollama.com/) model first, choose it in Folio, use local files or source ZIPs, and leave usage reporting off. Folio contacts Ollama at `127.0.0.1:11434`. It rejects remote models and does not fall back to a cloud service.
- GitHub URL imports contact GitHub. Local ZIPs do not. Folio reads source without running repository code.
- ChatGPT is optional. An eligible user can authorize their own plan. Selected content, prompts, images and necessary context go directly to OpenAI when generating. Availability and limits depend on the user’s account and region.
- Preferences, custom prompts and history are kept under `~/.folio-workbench/`. Disable or clear history in the app. The Mac app protects credentials with Keychain. The standalone web launcher uses a local account file until desktop migration, then uses separate in-memory sessions.
- Usage reporting is off by default. This source tree ships without a reporting token. Feedback opens a separate Tally form. Signed releases may check GitHub for updates. Test builds skip update checks.

For problems, report the app version and reproduction steps with synthetic materials. Keep private files, repository URLs, session links, access tokens, account files and personal data out of public issues. Third-party notices are in [licenses](licenses/) and [the PDF resources](client/vendor/pdf/).
