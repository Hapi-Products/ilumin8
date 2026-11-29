# Ilumin8

Offline worship presentation software for macOS and Windows from Hapi Products, Ciani01 Organization.

## Run

Install Node.js 24 or later and npm on a Mac or Windows computer. Mac builds use the Xcode Command Line Tools and Node-API headers. Build with the macOS 26 SDK or later to include the native Liquid Glass toolbar. From this folder, run:

```sh
npm ci
npm start
```

Ilumin8 opens with a practice schedule and public-domain songs. Choose a song, select a cue in Preview, and click **Go Live** next to the title. Ilumin8 empties Preview so you can prepare the next song. The Live cue list changes the current presentation directly. If Preview is empty, **Return Live to Preview** unloads the live cue and queues it again.

Use **Library** and **Schedule** in the toolbar to show each panel. The **View** menu moves the library above or below the schedule. Pop out Songs, Scripture, or Media from the library header. Click the X in the detached panel to dock it, minimize the panel, drop it back onto the operator window, or make the operator window fullscreen. **Save workspace layout** keeps those settings on this computer for the connected account.

Open Settings with the gear or **Command–Comma** on Mac. On macOS 26 and later, the native toolbar, library switcher, presentation commands and Settings actions use Liquid Glass. On macOS 27 Golden Gate the toolbar uses interactive AppKit glass. Settings has a searchable SwiftUI sidebar and access to installed fonts. Under **Appearance & language → Accent color**, choose **Automatic** to follow the computer’s accent or select a color for Ilumin8. The workspace and Settings update together. Ilumin8 follows Reduce Transparency. Windows uses Fluent controls and follows Windows contrast themes.

In Settings, search for a control such as **Accent color**, **Phone clicker**, or **Create backup**. Click a result or press Return to jump to and highlight the setting. Results include the section name, and search accepts partial words and Romanian queries typed without accents.

Extend your desktop in the operating system and open **Settings → Displays**. Assign each external screen to **Audience**, **Online**, or **Stage**. Click **Save setup** to keep the assignments or **Start displays** to use them now. Online shows up to two lines of a song at a time. **Next** and **Previous** step through those lines, which are highlighted in the desktop Live list, Stage, and the paired phone view. Escape closes all outputs. Stage supports a clock with seconds, next cue, and countdown. Additional projector displays can share the Audience role.

During setup, click **Identify** beside a display to briefly show its name and selected role on that screen. Identify works with unsaved assignments. It is available while presentation displays are stopped.

- **Clear** unloads Live. The red dot beside **Ilumin8** blinks while a song is live and stays steady when Reduce Motion is enabled. **Black** and **Logo** temporarily cover the live cue. Toggle either again to return to the cue.
- **Songs**, **Scripture**, and **Media** switch the library. Media includes a grid of image and video thumbnails.
- Look up scripture by book, chapter, or verse reference. Enter `Gen 1` to open the chapter above the Live monitor. Click a verse, or enter `Gen 1 1` and press Return to send it live. The current verse centers in the Live list as you advance. English and Romanian book names are accepted.
- Choose **Scripture picker** under **Settings → Bibles** to switch between compact dropdowns and scrollable Book, Chapter, and Verse number columns. Picking a verse centers it for the operator. The Live list displays its verse number above the text.
- Ilumin8 keeps the last five verse references from searches and Live until you quit. Select a recent reference to center it in the verse list without changing the audience display. To schedule a passage within one chapter, enter a range such as `Genesis 1:3-5` and choose **Add passage to schedule**. When taken live from the schedule, the passage starts at its first verse and advances through its last verse.

## Preparing a service

Ilumin8 starts with **Sunday Morning** and **Sunday Evening** service profiles and schedules. Click the current schedule name in the sidebar to switch schedules and service profiles, create or rename a schedule, or import and export a schedule. Create and rename service profiles under **Settings → Service profiles**. Select a schedule there to set its date, time, and date format. Schedule entries hold copies of their content so a saved service stays reproducible as the song library changes. Use **Edit item** on a scheduled entry to update only that scheduled copy. You can also save it as a new library copy. Library edits apply to new schedule additions.

On a trackpad, swipe left on a row to reveal **Remove** in the schedule or **Delete** in the library. Library deletion requires confirmation. Swipe right to reveal **Edit** in the schedule or **Add** in the library.

Click the plus in **Songs** to add a title and lyrics. Blank lines divide the lyrics into slides. Use **File → Import Songs** to import TXT, JSON, JPEG, PNG, or PDF. Scans open as a draft with editable lyrics, slide preview, and an option to add the song to the current schedule. In text files, label sections with lines such as `[Verse 1]`, `[Chorus]`, and `[Bridge]`. A single labeled chorus repeats after labeled verses unless the song has a custom order. JSON songs accept `title`, `language`, `author`, `tags`, and a `slides` array of `{ "label": "Verse 1", "text": "…" }` objects. To import a custom order in JSON, supply IDs on the slides and list those IDs in `order`.

Library searches on the computer and paired phone list songs whose opening lyric line matches first. They use the opening line from the song's presentation order. Title, author, tag and later lyric matches also appear.

Consecutive identical lyric slides appear as one cue with a repeat count in Preview and Live. The stage display and paired follow view show the current pass and the next distinct cue. Each pass still advances through its own lyrics, and recurring sections separated by other slides stay in order.

Type a song title in **Search songs**. Local songs appear first, followed by Resurse Creștine results. Ilumin8 downloads the site's OpenSong export and opens a whole-song draft with its original cue order. Review the words and click **Save**, then select the song in your library to preview it. The saved song works offline. **Edit whole song** is also available for existing songs. Use headers like `[Verse 1]`, `Chorus:`, or `Refren:` on separate lines, then switch to **Edit individual slides** to edit styling, media, or presentation order.

Turn off Resurse Creștine lookup in **Settings → Features**. Under **Settings → Appearance & language**, change or disable the highlight for song section labels in Preview and Live. Turning lookup off keeps previously saved songs. Resurse Creștine’s [terms](https://www.resursecrestine.ro/index.php/termeni-si-conditii) specify noncommercial use with attribution and share-alike. Ilumin8 retains the author, source page, and applicable notice. Workspace exports and Ilumin8 shared folders keep this credit. The Stați catalog sync skips songs from this source because its format cannot carry their attribution.

**File → Import Media** accepts PNG, JPEG, WebP, GIF, AVIF, MP4, WebM, MOV, and M4V files. Playback depends on the codecs in the file. H.264/AAC MP4 is a practical format to rehearse on the target computer. The slide editor supports announcements, custom text, fonts, backgrounds, foreground media, and cut or fade transitions. Foreground video audio plays from the audience window through the computer's configured audio device.

**Wallpapers** in the app toolbar opens the background picker. Import images or videos directly, or drop files into the folder opened by **Open Wallpapers folder** to import them automatically. Pick a tile to update inherited backgrounds in Preview, Live, and the audience and stream outputs immediately. Solid black is the default. Background videos loop silently. Use **Slide appearance** in the editor to set an individual slide’s background. You can also manage wallpapers in **Settings → Backgrounds**.

Under **Settings → Appearance & language**, **Song text effects** and **Scripture text effects** each have their own **Text shadow** and **Text outline** switches. Changes appear immediately in Preview, Live, and the presentation outputs. Set the church logo, Ilumin8 logo, or a background alone in the same panel. Choose the payment image here to enable the toolbar’s **Payment slide** button.

**Settings → Service profiles** keeps each service’s language and font. Choose its primary and optional second translation under **Bibles**. **Backgrounds** previews the selected image or video behind sample slide text. The slide editor includes advanced appearance options. Choose **Help → Ilumin8 Help** for a walkthrough of Preview, display setup, backups, and integrations.

Keyboard shortcuts start off. In **Settings → Controls**, click a key to choose a replacement. Press Escape while editing to unassign that action. **Reset shortcuts** restores the defaults. By default, Left and Right move by full slide. Up and Down move by lyric segment for songs on a lower-third output and by full slide otherwise. Pair a keyboard-style Bluetooth presenter with the computer, then turn on **Settings → Controls → Enable presentation remote** to use Page Up and Page Down with the Ilumin8 operator window active.

## Phone clicker

Open **File → Phone Clicker** or **Settings → Controls**. For the first setup, start **Network with TLS** in **Integrations** using the computer’s local IP address and a certificate trusted by the phone. If the certificate is for a DNS name, enter that name under **Certificate hostname** and make sure it resolves to this computer on the church network. Ilumin8 remembers the network settings and starts with network access off at the next launch. Use the play icon in Controls to restart the saved connection.

Select the QR icon, scan the code with the phone’s Camera app, and open the link. Approve the waiting phone on the operator computer. After approval, the browser shows the current and upcoming cues with large Previous and Next controls. A QR code is single use and expires in two minutes. The stop icon disconnects phones and cancels pending requests. The clicker runs over the local network while Ilumin8 is open. [Apple camera guide](https://support.apple.com/en-us/102680) · [Samsung camera guide](https://www.samsung.com/us/support/answer/ANS10001925/)

### Add songs from a phone

In **Settings → Controls**, select **Allow the next phone to add songs to the active schedule**, then create a QR code and approve the phone. The phone’s **Songs** tab searches the local library and adds results to the active service. **Add song** opens a draft that supports a live camera guide, a photo, or an existing scanned PDF. Auto capture waits for a steady, sharp frame. Use the shutter for a manual capture.

Ilumin8 bundles Tesseract’s Romanian and English models. Recognition runs in the phone browser. Photos and PDFs stay on the phone. Save sends the reviewed song text to the desktop, which saves the song and adds it to the active schedule. Android and iPhone browsers can use the guided camera on a trusted HTTPS connection. You can also choose a PDF saved by **Scan Documents** in iPhone Notes or Files.

**Export schedule** creates a portable JSON file with embedded referenced media up to 96 MB. **Open exported schedule** imports a copy into the active profile. Use **Settings → Backup & restore** for the full local SQLite workspace and media, including larger files. Backup folders omit integration credentials and device-specific song folder connections. A restore switches to a new workspace directory, preserves the old workspace directory, and restarts the app. Data lives under Electron's OS-specific user-data directory.

## Sharing a song library

Sign in to iCloud Drive on Mac or mount OneDrive, Google Drive, or Dropbox through its desktop app. In **Settings → Libraries**, choose the detected provider or choose a synced folder. Ilumin8 creates an `Ilumin8/Songs` folder in the selected location and writes portable song files there. For one Mac-and-Windows library, use the same OneDrive library on both computers. Each computer keeps a local copy so you can search and present offline.

Your cloud provider handles uploads and downloads. Once the provider finishes uploading, the song files are accessible through that account even when the presentation computer is off. Use **Check for changes** to read files delivered to this computer. Ilumin8 keeps concurrent song edits as conflict copies. The shared folder carries lyrics, slide order, and text styling. Media files, Bible translations, and schedules are managed through exports and backups. **Disconnect** keeps the library on the computer and leaves the song files in the folder.

Under **Song import folder**, choose a dedicated directory for automatic import. It keeps each successfully imported source in place and puts unsupported files in **Incompatible Files**. An optional **Features** setting requires a filename marker such as `NV` and replaces a uniquely matching song.

## Bibles

Under **Settings → Bibles**, enter the translation's language code, confirm your permission to use it, and choose the local file. Choose the primary and optional second translation, review the sample slide, and click the checkmark to save the selection. In the Scripture library, use the combined book names, the scripture picker, or quick lookup. Take one verse at a time, or add one to a schedule using its plus action. Bilingual slides use a single heading and stack the primary translation above the second. The app matches book, chapter, and verse numbers. Translations with different versification can yield gaps or different text boundaries, so check the passage before projecting.

The [VerseVIEW desktop download page](https://verseview.com/home/bible-database) links to current SQLite databases. Ilumin8 inspected and tested the [KJV SQLite file](https://www.verseview.com/downloads/bibledb/kjv.db) and [Romanian SQLite file](https://www.verseview.com/downloads/bibledb/romanian.db). Both use a `configuration` table for attribution and book labels and a `words` table with one row per numbered verse. The importer also handles [legacy VerseVIEW XML](https://verseview.info/verseview/?p=97) and standard numbered [Zefania XML](https://verseview.info/verseview/?p=951). Extract ZIP downloads before importing. This release imports one translation from each file. Precombined bilingual databases and Bible databases with other schemas are outside the supported formats.

Confirm the rights for your translation, territory, and intended use with the rights holder or your church's license terms. Check presentation, streaming, and distribution separately. Ilumin8 retains the imported publisher notice and shows applicable credit on scripture slides. Add an optional church name in **Settings → Bibles**. Choose each translation’s font, color, bold, and italics under its appearance settings. Review the slide preview and click the checkmark to save the appearance. Take the revised passage when you are ready to use the new style. The audience sees the two verses stacked under a single heading such as **Geneza (Genesis) 1:1**. See [Biblica's permissions guidance](https://www.biblica.com/permissions/) for an example of a publisher's acknowledgment conditions.

## Connect Stați

Open **Settings → Integrations → Stați account**. **Get Stați** opens the existing release downloads. Connect the Ilumin8 computer using **Add computer** in the signed-in Stați app or open the pairing page in your browser. Approve the connection in Stați using your account. Ilumin8 stores the computer’s connection credential using the operating system’s secure storage. Your verified name and photo then appear at the top of the Settings sidebar and open the account controls when selected.

Choose an existing library under **Import from Stați**. Enable **Publish songs to Stați** to share this computer’s songs with approved worship users. You can turn either direction off separately. Ilumin8 keeps imported songs locally. If both copies of a song change, Ilumin8 keeps a separate copy so you can review them. Imported lyrics and published cue order cross the connection. Media files stay with their local libraries.

Stați can open Ilumin8’s QR companion for live control. Start the Phone clicker from Ilumin8 Controls and approve the pairing from the operator computer. When the computer is linked to Stați, use its signed-in scanner to pair with your account. Approved capabilities can include slide control, sending songs, and setting the stage timer. Songs sent with a verified profile show who added them. Use the roster below the schedule name to set a participant to View only or block them for the current service. The desktop can explicitly permit guest pairing where needed.

The companion’s **Service** section follows the active Ilumin8 schedule. On a Stați iPad, open **Service → Follow Ilumin8 service** and scan the linked computer’s code. A verified pastor with permission to add to the schedule can select a Bible passage and add it without changing Live. Mixer accounts use the Stați phone scanner. When the operator grants slide control, Mixers can take a scheduled song or passage live from its first cue. Stați blocks Mixer accounts from its iPad workspace.

## Integrations

The API starts disabled on every launch. In **Settings → Integrations**, enable **This computer only** to bind to `127.0.0.1`, or explicitly select **Network with TLS** and supply a specific interface IP, port, certificate chain, and private key in PEM format. The certificate must be trusted by clients and include the IP or configured hostname in its Subject Alternative Names. The desktop process must remain open. Integrations use device tokens, and permissions can be revoked from the same panel.

- [Integration guide](docs/integrations.md)
- [OpenAPI 3.1 contract](docs/openapi.json)
- [TypeScript SDK](sdk/README.md)
- [Apple Shortcuts and Stream Deck](docs/operator-automation.md)

## Build and distribute

```sh
npm ci
npm test
npm run test:desktop
npm run build
npm run pack:sdk
```

The native end-to-end test requires a graphical desktop. It creates its own workspace and synthetic Bible fixtures. The optional `ILUMIN8_TEST_KJV` and `ILUMIN8_TEST_RO` environment variables point to authorized local VerseVIEW samples for compatibility testing.

Build installers on the target operating system. Output is written to `release/`.

| Platform | Command | Release preparation |
| --- | --- | --- |
| macOS | `npm run package:mac -- --arm64` or `npm run package:mac -- --x64` | Use a Developer ID Application certificate and notarize before public distribution. |
| Windows | `npm run package:win -- --x64` or `npm run package:win -- --arm64` | Sign and timestamp the app and NSIS installer with your Windows publisher identity. |

Use [Electron Builder macOS signing guidance](https://www.electron.build/v26/docs/mac/) and [Windows signing guidance](https://www.electron.build/v26/docs/features/code-signing/code-signing-win/) for release credentials. For local Mac testing, use `npm run package:mac -- --arm64 -c.mac.identity=- -c.mac.hardenedRuntime=false -c.mac.notarize=false`. When working in iCloud Drive, add `-c.directories.output=/tmp/ilumin8-preview` to stage the app outside the synced volume before signing. Ad-hoc Mac and unsigned Windows builds are previews. Rehearse installer launch, extended display routing, projector reconnect, and audio on the intended hardware before church use.

To prepare a signed update, set `ILUMIN8_GITHUB_OWNER` and `ILUMIN8_GITHUB_REPO` to the public Ilumin8 Releases repository. Configure signing credentials and run `npm run package:release` on each target operating system. Build both architectures together so they share the platform’s update manifest. Pass `-- arm64` or `-- x64` when distributing a single architecture. The script stages artifacts and update manifests locally. Attach the installers, update archives, block maps, and `latest*.yml` manifests to the same versioned GitHub release. **Settings → Updates** reports update failures. Signed builds check automatically, download verified updates, and install on quit. The operator can also choose **Restart and update** with the presentation outputs closed. [Electron Builder auto-update documentation](https://www.electron.build/v26/docs/features/auto-update/)

### Refresh the installed Mac preview

Quit Ilumin8, verify the new local build, then pass its app bundle to the installer. The installer checks the bundle ID and signature, places the app in `/Applications`, and keeps the previous bundle in `~/Library/Application Support/Ilumin8 Install Backups`. Workspace data lives separately.

```sh
npm run install:mac -- '/path/to/Ilumin8.app'
```

Unattended updates require a new Developer ID–signed and notarized installation and a trusted update feed. The ad-hoc preview uses the local refresh workflow.

Mac packaging uses Xcode 26 or later to compile `native/Ilumin8.icon` into the app bundle. macOS generates its supported Dock icon appearances from those layers. Windows packaging uses `build/icon.png`. To refresh the source-derived accent colors, run `node scripts/brand.mjs native/Ilumin8.icon/icon.json` and update the in-app and Windows PNGs if the artwork changed.
