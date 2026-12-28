# LocalAI Toolkit

A traditional coding assistant for VS Code, powered by models on hardware you control. Write the code yourself; use inline suggestions, explicit coding questions, refactoring previews and commit-message drafts when you need them. No agent executes tools, stages or commits changes, or makes automatic edits.

## Install

Build locally with Node.js 20+ and VS Code 1.106 or later (native Secondary Side Bar contribution support):

```sh
npm ci
npm test
npm run package
code --install-extension localai-toolkit-0.9.0.vsix
```

Open a trusted workspace. Click **LocalAI** in VS Code’s Secondary Side Bar (normally on the right), press Cmd+Option+L / Ctrl+Alt+L, or click the LocalAI status bar item. Explorer and your file tree remain in the Primary Side Bar. If the Secondary Side Bar is hidden, use the keyboard shortcut or **LocalAI: Open Coding Assistant** in the Command Palette.

## Daily workflow

- **Coding model**: select a friendly name from the dropdown. The selected route is used only for deliberate chat, selection actions and staged commit drafts. Choosing a model does not load it or run inference.
- **Inline suggestions**: shows the independently configured model and on/off switch. Use a warm dedicated model; manual choices never change inline typing.
- **Ask**: enter a coding question, optionally attach explicitly selected editor code, then Ask or Cmd/Ctrl+Enter. Stop cancels the request. Copy answer and Clear are always available after a response. Recent conversation is memory-only, bounded to complete turns, and not forwarded when you switch coding models.
- **Selected code**: choose Explain, Refactor preview, Add comments or Write tests. Existing right-click actions remain available.
- **Source control**: draft a commit message for your staged changes. No code is staged or committed by LocalAI.
- **Settings and models** is collapsed at the bottom. It is not part of normal coding.

## Configure models

Run **LocalAI: Configure Model Profile** on macOS, Windows or Linux. There are three existing independently configurable profiles, plus any additional private manual profiles:

- **Local Machine**: a local OpenAI-compatible endpoint, e.g. LM Studio (`http://127.0.0.1:1234`), Ollama (`http://127.0.0.1:11434`) or llama.cpp (`http://127.0.0.1:8080`). Use the exact model identifier from the server.
- **Private Network**: another machine on your private network (Linux GPU server, Windows workstation, Mac or DGX Spark), for explicit coding questions and commit drafts. Use an authorized private IP or a local SSH tunnel and its exact model ID.
- **Inline suggestions**: a separate endpoint and model that is already warm. This separation avoids accidentally swapping a large model every time you type. On a router with automatic model loading, choose a resident model or dedicated endpoint; the extension cannot detect whether an arbitrary server silently loads a model or forwards requests.

Add a manual private route with **Settings and models → Add private profile**. A generic profile specifies a friendly name, exact private endpoint and exact allowed model IDs. Select it directly in the coding model picker. It is never used for automatic inline requests. For more control, use machine/user settings:

```json
{
  "localai.modelLabels": {
    "fast-model-id": "Fast coding model",
    "thinking-model-id": "Reasoning model"
  },
  "localai.privateProfiles": [{
    "id": "private-gpu",
    "label": "Private GPU",
    "endpoint": "http://127.0.0.1:8081",
    "models": [{"id":"exact-model-id","label":"Large coding model"}],
    "timeoutSeconds": 300
  }]
}
```

Labels are display-only; the request uses the exact model ID and configured private origin. Additional profiles support independent, origin-bound SecretStorage keys or owner-only key-file references (`keyFile` and `keyFileEndpoint`) even when multiple profiles share an origin. The sidebar never displays credential values or paths.

The extension accepts loopback, RFC1918 and Tailscale/CGNAT IPv4 addresses only (IPv6 loopback also supported). It deliberately refuses public API hosts, arbitrary DNS names, user-info and redirects. No provider fallback, telemetry or outbound web search is implemented. Your server must itself be configured not to forward model requests to cloud providers. If a shared gateway advertises both private and cloud-fallback models, set `localai.network.allowedModels` to the exact private aliases you intend to use; use a server-side scoped credential when available. Never use a paid-fallback alias for inline suggestions. Use TLS or a private encrypted network for remote connections. Endpoint/model configuration is user/machine scoped; a repository's settings cannot redirect requests.

If a private server needs a bearer key, use the profile configuration dialog to save the key in VS Code SecretStorage, bound to that endpoint origin. Alternatively, on Unix, set the profile's `keyFile` to an absolute regular file owned by your user, mode 600 or 400, and set the matching profile’s `keyFileEndpoint` to the exact origin authorized to use that file. Never commit a key or share it. Changing the key through the dialog to blank removes the stored key; clear the key-file and bound endpoint settings too if present.

### Inline suggestions

Set an exact model and backend, choose the protocol, then **LocalAI: Toggle Inline Suggestions**. Automatic suggestions start off on new installs; manual **Trigger Inline Suggestion** is also supported. Tab accepts suggestions with the native VS Code editor controls; Escape dismisses them. If other inline providers are installed, use VS Code extension/workspace settings to choose which should run.

- **Chat insertion**: compatible instruction models; asks for only the code that fills the cursor gap.
- **Qwen FIM**: `/v1/completions` using the Qwen-style fill-in-the-middle tokens; use only with a compatible model/tokenizer.
- **Native llama.cpp infill**: `/infill` using prefix/suffix; support depends on the model and server.

Inline requests debounce typing (350 ms default), send a bounded prefix/suffix from the current file, cancel stale requests, cap the output (64 tokens default), cache only the last short-lived result in memory, and fail quietly when the model is slow/unavailable. An explicit manual trigger can retry. No repository crawl or CodeGraph integration is implemented yet. Use actual FIM models for best latency.

Sensitive-looking paths and common credential patterns are excluded, but this is not an exhaustive secret detector. Only enable suggestions in trusted workspaces with a trusted server. The extension does not persist prompts.

### Git commit drafts

In Source Control, stage the exact work you want described, then choose **Draft Commit Message with LocalAI**. The message is inserted in the Git input box only after a successful response, and it never stages or commits. Existing text requires confirmation to replace; if the draft or staged diff changes during inference, the suggested text is left in the output panel instead. Choose conventional, descriptive or brief commit style in settings.

### Explicit coding help

- **Open Coding Assistant** (Cmd+Option+L / Ctrl+Alt+L): right-side chat with optional explicitly selected code. Review and copy the answer; nothing is automatically applied.
- Select code and right-click → **LocalAI Toolkit** for Explain Selection, Refactor, Add Comments, Write Tests, Translate or Custom Prompt.
- Code outputs open in a new editor beside the source; modifying an existing selection requires an explicit click, and only if that selection hasn't changed since the request.
- **Choose Coding Model** and **Model inventory** operate on manual requests, not inline suggestions. Inventory only queries the selected private server for available IDs; it never loads a model.

No hidden agentic actions or terminal access. All output is a draft for you to assess. The extension does not execute generated tests or code.

## Settings

|Setting|Default|
|---|---|
|`localai.backend`|`local` (or network / profile:<id>)|
|`localai.modelLabels`|empty; display names for exact IDs|
|`localai.privateProfiles`|empty; additional exact private manual model routes|
|`localai.endpoint`|`http://localhost:1234`|
|`localai.model`|server default|
|`localai.network.endpoint`, `localai.network.model`|empty; configure explicitly|
|`localai.inline.enabled`|false|
|`localai.inline.endpoint`, `localai.inline.model`|empty; configure independently|
|`localai.inline.protocol`|chat|
|`localai.inline.maxTokens`|64|
|`localai.inline.debounceMs`|350|
|`localai.keyFile`, `localai.network.keyFile`, `localai.inline.keyFile`|empty; optional owner-only Unix file|
|`localai.commitStyle`|conventional|
|`localai.maxTokens`|2048|
|`localai.temperature`|0.3|

## Migration from 0.7.x

The extension ID is unchanged; existing 0.8.0 local/network/inline model, endpoint, key and enabled settings remain usable. The new Secondary Side Bar view replaces the old primary Activity Bar tree without changing other editor layout. Past 0.7.x model and endpoint settings remain usable for the local profile. The old XML autonomous harness, auto-approve controls, web-fetch/shell tools and embedded webview have been removed. The prior playground command now opens explicit coding help. Old harness settings are ignored; remove them if desired. Native Explorer, command palette and Source Control shortcuts are no longer overridden. Inline suggestions require independent configuration before enabling. No existing editor extensions or source repositories are changed by installation.

## Development

- `npm test`: compile plus synthetic local HTTP, cancellation, FIM and privacy tests.
- `npm run lint`: TypeScript check.
- `npm run package`: produce the VSIX; no runtime dependencies.
- `src/extension.ts`: trusted workspace commands, native editor commands and SCM integration.
- `src/companion.ts`, `media/companion.js`, `media/companion.css`: native Secondary Side Bar webview with strict resource CSP and text-only model output.
- `src/profiles.ts`: machine-neutral profile/model labels and exact route inventory.
- `src/inline-provider.ts`: VS Code InlineCompletionItemProvider with cancellation and stale-response guards.
- `src/local-endpoint.ts`: private endpoint and model request/response protocol.
- `src/config.ts`: machine settings and credential access.
- `src/privacy.ts`, `src/prompts.ts`: bounded developer workflows and conservative privacy checks.

The synthetic extension host test uses `tests/host-runner.cjs` with a disposable Git workspace and local HTTP fixture; `tests/companion-ui.browser.mjs` exercises the real isolated VS Code webview via loopback debugging. Never point the test at a live user window.

Protocol references: [VS Code 1.106 Secondary Side Bar contribution](https://code.visualstudio.com/updates/v1_106), [VS Code extension API](https://code.visualstudio.com/api/references/vscode-api#InlineCompletionItemProvider), [llama.cpp server infill](https://github.com/ggml-org/llama.cpp/tree/master/tools/server).

MIT — Tommy @ Webface Media.
