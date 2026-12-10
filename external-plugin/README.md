# Spotler external plugin

A first version of the Spotler plugin as a Valtimo **external plugin** (Wasm, run by a Valtimo plugin
host). It sends e-mail through Spotler Transactional (Flowmailer): a Flowmailer *flow*, chosen by its
flow selector, renders its own template with the data you pass, or sends a subject and content that
were rendered before (contract operation `send-rendered`). It mirrors the classic `spotler` plugin in
`backend/` and `frontend/`.

- Plugin id: `ritense.spotler`, version `0.1.0`, kind: Wasm plugin
- Requires GZAC 13.56.0 or later
- Permissions: `http_request` to `login.flowmailer.net` and `api.flowmailer.net`, and `log`

## Build, test, pack

```bash
npm install
npm test               # vitest unit tests for the pure modules
npm run typecheck
npm run build:pack     # -> dist/ritense.spotler-0.1.0.zip
```

`npm test` also runs the `nl.gzac.mail@1` conformance kit of `@valtimo/plugin-contracts` against
both operations. `npm run sync-provides` rewrites `provides` in `manifest.json` from that package.
The contract is owned by the mail proxy plugin repository (`mail-plugin`). Until the package is
published, `npm install` expects that repository next to this one, with the tarball built there by
`npm run pack:contract`.

Upload the zip through **Admin > Plugins > Upload plugin**, or ship it with the plugin host.

## Configuration

| Property | Required | Description |
|---|---|---|
| `clientId` | yes | Client ID of the Flowmailer API credentials |
| `accountId` | yes | Flowmailer account ID (letters, digits, `.`, `_`, `-`) |
| `clientSecret` | yes | Client secret, stored encrypted (`x-secret`) |
| `defaultSenderEmail` | no | Sender used when the contract's `from` or the action's `senderEmail` is absent |
| `defaultSenderName` | no | Display name of the default sender; needs `defaultSenderEmail` |
| `renderedFlowSelector` | no | Flow selector of a Flowmailer flow **without a template**, used by `send-rendered`. Needed only for that operation |

An invalid default sender, or a default name without a default email, returns `INVALID_CONFIGURATION`.
A `send-rendered` call without `renderedFlowSelector` returns `INVALID_CONFIGURATION` with a message
that asks the administrator to set it. There is no fallback to another flow: the `send-template` flows
apply a template, which would replace the submitted content.

The token URL (`https://login.flowmailer.net/oauth/token`) and API URL (`https://api.flowmailer.net`)
are fixed, as in the classic plugin, so they are declared in `permissions.egress`.

## Direct action `send-mail`

All properties are strings, so GZAC generates the form. Value resolvers (`pv:`, `doc:`) work.

| Property | Required | Description |
|---|---|---|
| `to` | yes | Comma-separated recipients: `a@x.nl, Jan <b@y.nl>`. A JSON array or a `pv:` list also works |
| `cc`, `bcc` | no | Same format |
| `senderEmail` | no | Sender address. Empty: the configured default sender; neither set returns `INVALID_PAYLOAD` |
| `senderName` | no | Sender display name. Empty with the default sender: the default sender name |
| `flowSelector` | yes | Flow selector of the Flowmailer flow |
| `subject` | yes | Subject |
| `data` | no | JSON object string with the template data, e.g. `{"name": "Jan"}`, or a `pv:` object. Invalid JSON returns `INVALID_PAYLOAD` |

Output: `messageId` (see below).

## Contract `nl.gzac.mail@1`

Provides both operations, so a building block that needs `send-rendered` (like SMTP offers) can be
bound to Spotler as well.

### `send-template`

The Flowmailer flow renders its own template:

| Contract field | Flowmailer |
|---|---|
| `templateId` | `flowSelector` |
| `placeholders` | `data` |
| `subject` | `subject` (empty when absent, like the classic plugin) |
| `from` | `senderAddress`, `headerFromAddress`, `headerFromName`. Absent: the configured default sender; neither set returns `INVALID_PAYLOAD` |
| `to`, `cc`, `bcc` | One submit per recipient, see below |
| `replyTo`, `attachments` | `UNSUPPORTED_FIELD` (an empty list is accepted) |
| `reference` | Not sent to Flowmailer; only included in log lines |

### `send-rendered`

Sends a subject and content that were rendered before, through the flow in `renderedFlowSelector`:

| Contract field | Flowmailer |
|---|---|
| (configuration) `renderedFlowSelector` | `flowSelector`; `data` is empty |
| `subject` | `subject` (required) |
| `html` | `html`, as-is. Absent: empty, like `send-template` |
| `text` | `text`, as-is; only sent when present. `html` and `text` together are accepted (multipart mail) |
| `from`, `to`, `cc`, `bcc` | As `send-template` |
| `replyTo`, `attachments`, `templateId`, `placeholders` | `UNSUPPORTED_FIELD` (an empty `replyTo`/`attachments` list is accepted) |
| `reference` | Not sent to Flowmailer; only included in log lines |

At least one of `html` and `text` must be non-empty, otherwise `INVALID_PAYLOAD`.

**Flow to create in Flowmailer.** Create a flow with its own flow selector (for example
`valtimo-rendered`) that does **not** apply a message template, so Flowmailer sends the submitted
subject, HTML and text as-is. Enter that selector as `renderedFlowSelector` in the plugin
configuration. A flow that applies a template would replace or wrap the submitted content.

> Not verified against a real Flowmailer account: that a flow without a template sends the submitted
> `subject`, `html` and `text` unchanged is based on Flowmailer's `SubmitMessage` API description,
> not on a test send. Check it with a test message before using it in production.

## Behaviour and error codes

- **One message per recipient.** Like the classic plugin, every `to`, `cc` and `bcc` recipient gets a
  separate Flowmailer message whose `To` header is that recipient. Cc and bcc recipients therefore do
  not appear as Cc/Bcc headers. At most 50 recipients in total per call.
- **Message id.** Taken from the last path segment of the `Location` header of each submit response.
  Several recipients give a comma-separated list of ids; no `Location` gives `null`.
- **Token per invocation.** The OAuth2 client-credentials token is fetched once per call and reused
  for all its submits. It is not cached in `kv` across calls in v1.
- **Partial sends and retries.** Submits are not transactional. When a submit fails after earlier
  recipients were submitted, those messages have already gone out; the error message says how many.
  Retrying the call (for example retrying the process incident, or a facade retrying the contract
  call) sends everything again, so recipients that already got the mail get it twice. Flowmailer is
  given no idempotency key, because the classic plugin sends none.
- Error codes: `INVALID_PAYLOAD`, `UNSUPPORTED_FIELD`, `INVALID_CONFIGURATION` (stored configuration
  unusable), `PROVIDER_AUTH_FAILED` (token 400/401/403, API 401/403), `PROVIDER_REJECTED` (other 4xx,
  with Flowmailer's own error message, never the body), `PROVIDER_UNAVAILABLE` (408, 429, 5xx, network).
- Logs never contain the token, the secret, addresses, template data or the message content. They
  contain the `reference`, the contract operation and the flow selector.

## Differences from the classic plugin

- Recipients are `to`/`cc`/`bcc` strings instead of a list of typed recipient rows; placeholders are a
  JSON object (`data`) instead of key/value rows, and values can be any JSON, not only strings.
- `senderName` is optional, and `senderEmail` may be left empty when the configuration has a default
  sender (the classic plugin has no default sender).
- No attachments (the classic action has none either), so no `attachmentIds`/`contentId` from temporary
  storage. Contract payloads are capped at 256 KiB.
- The classic plugin fetches a token per recipient; this plugin fetches one per call.
- A call must finish within the plugin host's Wasm timeout (30 s by default), which limits how many
  recipients one call can handle.
