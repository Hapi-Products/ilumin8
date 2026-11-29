# Ilumin8 SDK

A Node.js 22+ client for Ilumin8's desktop REST API and WebSocket events. Enable the API under **Settings → Integrations**, create a pairing code with the required permissions, then pair from your integration.

```typescript
import { Ilumin8Client } from '@ciani01/ilumin8-sdk';

const address = 'http://127.0.0.1:4778';
const pairing = await new Ilumin8Client(address).pair(process.env.ILUMIN8_PAIRING_CODE!);
// Store pairing.token securely. Subsequent launches use the saved token.
const client = new Ilumin8Client(address, pairing.token);
console.log(await client.status());

const disconnect = client.events({
  event: event => console.log(event),
  error: error => console.error(error.message),
  closed: code => console.log('Disconnected', code),
});
process.once('SIGINT', disconnect);
```

Use the exact address displayed by Ilumin8. Network integrations use HTTPS/WSS and a trusted certificate. Set `NODE_EXTRA_CA_CERTS` before starting Node if your church uses its own CA. Browser clients can connect through their own trusted server-side integration.

The API serves its OpenAPI contract at `/v1/openapi.json` while enabled. Permissions are independent. For example, going live requires `live:control` and observing the live state requires `status:read`.

## Apple Shortcuts and Elgato Stream Deck

The SDK includes the `ilumin8-control` command. Pair it once, then use commands such as `ilumin8-control take` and `ilumin8-control next` from the same user account. Run `ilumin8-control launchers <folder>` to make command files for the Shortcuts **Run Shell Script** and Stream Deck **System → Open** actions. The launchers reuse the saved pairing without embedding credentials. See the [operator automation guide](../docs/operator-automation.md).
