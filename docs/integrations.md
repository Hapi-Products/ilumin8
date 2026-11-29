# Ilumin8 integration guide

## Connect and pair

1. Enable the API under **Settings → Integrations**. Copy the displayed base address.
2. Enter a device name and select the permissions it needs. Create a pairing code and transfer it to your integration.
3. Send `POST /v1/pair` with `Content-Type: application/json` and the body `{"code":"YOUR_CODE"}`. Pairing codes expire after five minutes and can be used once. Creating a new code replaces any outstanding code.
4. Store the returned `token` as a secret on the integration device. Add `Authorization: Bearer TOKEN` to each request and WebSocket upgrade.
5. Use **Revoke** in Settings to invalidate a device. To change its grants, revoke it and pair it again with the new scope list.

The API accepts HTTP only on its loopback listener. Use HTTPS and WSS for network access. Hostname validation uses the displayed address, and browser-origin requests are rejected. Use Node.js, another desktop client, or a server-side bridge. Configure your LAN firewall and certificate trust as part of your integration deployment. See [OpenAPI](openapi.json) for request and response fields.

| Permission | Access |
| --- | --- |
| `library:read` | Search the song library, including lyrics and section order. |
| `bible:read` | Read imported translations, chapter numbers, verses, and attribution. |
| `schedule:read` | Read profiles and saved schedules, including their content snapshots. |
| `schedule:write` | Create, replace, and delete schedules. |
| `status:read` | Read the live deck, mode, and current slide. |
| `preview:read` | Read the Preview deck and selected slide. |
| `displays:read` | Read connected display names, sizes, and routing. |
| `live:control` | Prepare Preview and operate audience content. Opening the audience window is local to the operator. |

Bible text and song lyrics may be included in allowed schedule, Preview, or live snapshots. Grant those scopes only to integrations permitted to receive that content. Imported media IDs are local references.

## Live commands and events

Send commands to `POST /v1/live`. Use `preview` with a deck to prepare it, or with `null` to clear Preview. Use `take` without a payload to put the current Preview deck live, or send a deck in `payload` to put it live atomically while retaining the operator's Preview. A deck contains a title, slides, and a zero-based index.

Use `next`, `previous`, or `jump` with an index to move within the live deck. `black`, `clear`, `logo`, and `payment` change audience visibility. `resume` restores the current live slide. Stepping while output is covered advances the underlying live index and leaves the cover in place.

Open `/v1/events` with a WebSocket client and the same authorization header. The server sends one JSON object per message. A subscriber with `status:read` or `preview:read` receives a `presentation` event on connection and when presentation state changes. Each event includes a session-local increasing revision and only the fields allowed by the device's grants. Changes to schedules, library, translations, profiles, and displays emit invalidation events to subscribers with the relevant read grant. Re-read the applicable REST data after an invalidation or a reconnect. Socket close code `1008` indicates revocation or a write attempted on the event channel.

## Use the SDK

Run `npm run pack:sdk` in the Ilumin8 source folder and install the resulting tarball in your integration with `npm install /path/to/ciani01-ilumin8-sdk-0.1.0.tgz`. Node.js 22 or later is required. The [SDK guide](../sdk/README.md) includes a pairing and subscription example. Other languages can use the transport directly with the OpenAPI schema and WebSocket message definitions.

The SDK ships `ilumin8-control` for operating live cues from Apple Shortcuts on Mac or the Elgato Stream Deck **Open** action. The [operator automation guide](operator-automation.md) includes pairing, permissions, and launcher setup.

For no-code controls on the operator computer, use the paired command launchers with [Apple Shortcuts or Elgato Stream Deck](operator-automation.md).
