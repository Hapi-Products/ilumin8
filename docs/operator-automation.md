# Ilumin8 with Apple Shortcuts and Stream Deck

Ilumin8 Control sends presentation commands through Ilumin8’s paired-device API. Put Ilumin8 in a rehearsal workspace to check your controls before using them during a service.

## Pair your computer

1. Prepare the SDK with `npm run pack:sdk` from the Ilumin8 source folder. Install the generated tarball on the operator computer with `npm install --global /path/to/ciani01-ilumin8-sdk-0.1.0.tgz`. It requires Node.js 22 or later.
2. In Ilumin8, open **Settings → Integrations → Developer API**. Start **This computer only** and copy its address. Create a pairing code for **Operator controls** with **Control live presentation**. Add **Read presentation status** if the integration needs the `status` command.
3. In Terminal or PowerShell, run `ilumin8-control pair http://127.0.0.1:4778` with the actual address shown in Settings. Paste the one-time code when prompted. Future commands reuse the saved pairing.

The bridge keeps the pairing file under your user profile with user-only file permissions on macOS. Keep the file out of shared folders and backups that other people can access. On Windows it uses the permissions inherited from your local user profile. **Revoke** under **Paired devices** immediately removes the bridge’s access. Revoke the old record before re-pairing with a different scope or account. A separate computer requires an HTTPS address and certificate trust in its Node.js runtime.

## Apple Shortcuts on Mac

1. Run `ilumin8-control launchers "$HOME/Ilumin8 Controls"` in Terminal. This creates one executable file per command. The files contain no pairing codes or tokens.
2. In Shortcuts, create a shortcut such as **Ilumin8 Next Slide**. Add **Run Shell Script** and use the full path printed for the launchers folder. For example, use `"/Users/yourname/Ilumin8 Controls/next.sh"`.
3. Run the shortcut once with Ilumin8 open. You can add it to the Shortcuts menu bar or assign it a keyboard shortcut. Add successive shell actions for a sequence. [Apple Shortcuts guide](https://support.apple.com/guide/shortcuts-mac/apd163eb9f95/mac)

## Elgato Stream Deck

1. Run `ilumin8-control launchers "$HOME/Ilumin8 Controls"`. The command creates `.sh` files on macOS and `.cmd` files on Windows.
2. Drag **System → Open** onto a key. Choose a generated command file such as `next.sh` or `next.cmd` and label the key **Next slide**. Add other commands individually. [Elgato System Actions](https://help.elgato.com/hc/en-us/articles/360028234471-Elgato-Stream-Deck-System-Actions-Hotkey-Open-Website-Multimedia)
3. If you move the SDK or Node.js installation, generate a new set of launchers in a fresh folder and reselect the files in Stream Deck. The generator preserves files already present in its destination.

## Commands

| Command | Behavior |
| --- | --- |
| `take` | Sends the prepared Preview cue live. |
| `next`, `previous` | Advance or go back one slide. |
| `next-part`, `previous-part` | Advance or go back one lyric segment when a lower-third output uses segmented lyrics. |
| `jump 3` | Go to the third live slide. |
| `black`, `logo`, `payment` | Show the selected cover. Configure the payment image under Appearance before using `payment`. |
| `resume` | Return to the live slide. |
| `clear` | Unload the live deck. |
| `status` | Print JSON with the output mode, live title, slide number, and slide count. Requires **Read presentation status**. |

The computer operator starts and stops the presentation displays from Ilumin8. With the app open and its API enabled, the paired commands run without keyboard focus in Ilumin8.
