# Astra iOS app plan

**Status:** planned, nothing built yet · written 2026-12-26

Put Astra on the iPhone as a real app: notifications, Live Activities, haptics, and Approve/Deny without opening the app.

This repo is public. Keep internal addresses, hostnames, Apple keys and Expo credentials out of it. Deployment details live in the private HomelabArgoCD repo.

## The three stages

| Stage | Goal | Move on when |
| --- | --- | --- |
| 1. Prove it | Approve/Deny buttons work on a real iPhone | A tap reaches a test server with the phone locked and the app force-closed |
| 2. Get Astra ready | HTTPS, storage and Apple credentials in place | The iPhone opens Astra over trusted HTTPS, and Astra's data survives a pod replacement |
| 3. Build it | Shell, push, Live Activities, approvals, extras | Each step's own check below |

Stage 1 comes first because it is the only part that might not work. Live Astra is not touched until stage 2.

## Decisions made

| Decision | Reason |
| --- | --- |
| Native shell around the existing site, not a rebuilt UI | The site already feels like an app. Mantine renders browser elements and cannot be used in React Native views |
| Expo / React Native for the shell | There is no Mac. EAS builds and signs iOS apps in the cloud |
| Lives in this repo under `mobile/` | The site, shell and backend share one message contract, so one commit can change all three |
| Astra sends pushes directly to Apple (APNs) | No third-party push relay sees the content |
| VPN only, no public exposure | WireGuard is turned on manually. Buttons and the app need it; notifications arrive without it |
| Web changes ship with Astra | Only native changes need an app build |
| TestFlight internal testing, not the App Store | Avoids full App Review, which can reject wrapped websites. Builds expire after 90 days |

**Target device:** iPhone 18 Pro Max on the latest iOS.

## How it fits together

```text
Hermes turn / cron job
        │
        ▼
Astra backend ── push ──► Apple (APNs) ──► iPhone: notification / Live Activity
        ▲                                         │
        └──────── Approve / Deny over VPN ◄───────┘

App shell: full-screen web view showing Astra
  site  → shell: haptic, share, badge, open external link
  shell → site:  open this bot and chat, app resumed
```

- **Web view:** loads the live site and uses the normal Astra login.
- **Native code:** has its own revocable device token, used for device registration and button taps.
- **Bridge:** a small, versioned set of messages. The shell accepts them only from Astra's own origin and ignores unknown ones. In a normal browser the site's bridge calls do nothing.

## Stage 1: prove the buttons

### Why this is a risk

Expo's built-in pieces do not fully cover this (checked against the SDK 58 docs and source):

- **Live Activity buttons:** `expo-widgets` passes the tap to the app's JavaScript and returns immediately. Its docs say that listener only fires while the app process is alive.
- **Notification buttons:** `expo-notifications` documents running a background task for a button tap on Android only.

The fix is a small local Swift module that sends the request to the server itself. EAS compiles it, so it still needs no Mac.

### Build

- A bare Expo app in `mobile/` that grows into the real one.
- One notification with Approve and Deny.
- One Live Activity with Approve and Deny, started and updated by push.
- The Swift module handling both kinds of tap. It waits for the server's reply before showing a result.
- A throwaway test server on the dev machine that sends the pushes and logs each tap. It never touches Hermes or live Astra.
- A temporary iOS exception for plain `http`, limited to the prototype.

### Needed first

- [ ] Expo account; Expo login and Apple sign-in done by the account owner
- [ ] Bundle identifier chosen
- [ ] Apple push key (`.p8`), stored outside the repo
- [ ] iPhone registered for development builds
- [ ] iPhone can reach the dev machine over WireGuard

### Test matrix

Run each case for both the notification and the Live Activity:

| Case | Expected |
| --- | --- |
| App open | Server receives the right action and request ID |
| App in background | Same |
| App force-closed | Same |
| Phone locked | Same, after Face ID if the action requires it |
| VPN off | Clear failure, never a false success |
| Same button tapped twice | Handled once |
| Request already expired | Shows expired |

Also check that a Live Activity can be **started by push while the app is force-closed**, and that the server receives the token it needs for later updates.

**If it fails:** the fallback is buttons that open the app at the approval. Decide whether that is good enough before starting stage 2.

## Stage 2: get Astra ready

### 2.1 HTTPS

Astra is served over plain `http` today. HTTPS protects the login and device tokens on the LAN, enables browser features that need a secure page (including the clipboard access used by the copy buttons), and removes the need for an iOS exception.

- Internal hostname resolving to a private IP. No public route.
- cert-manager gets a Let's Encrypt certificate through a DNS challenge and stores it as a Kubernetes Secret.
- Traefik serves HTTPS with that Secret and routes to Astra.
- Confirm that chat streaming, long turns and uploads work through Traefik.
- Set `ASTRA_COOKIE_SECURE=true` last, once HTTPS works. Logging in at the old `http` address stops working from then on.

**Why cert-manager and not Traefik's own certificates:** Traefik runs two replicas, and its built-in feature stores certificates in a local file that replicas cannot share. Each would request its own, and without persistence would request again on restart, risking Let's Encrypt's duplicate limits. With cert-manager both replicas read one Secret.

The hostname will appear in public certificate transparency logs.

### 2.2 Storage

`ASTRA_DATA_DIR` is not set in the deployment. As a result:

- Login revocations and connected tasks default to `$HERMES_HOME/astra-ui`, against the rule in `CLAUDE.md`.
- Chat turn records and checkpoints go to `~/.local/state`, which is lost when the container is replaced.

Do increment 0 in `ROADMAP.md` (storage foundation) first. Device registrations then live at the root of `ASTRA_DATA_DIR`, because one phone covers every bot profile. Back up the new volume.

### 2.3 Apple credentials

- APNs key, key ID and team ID go through Key Vault and External Secrets, like Astra's other secrets.
- Astra starts normally without them, with push turned off.
- Confirm that the Astra container can reach Apple's push servers.

### 2.4 Build pipeline

- `container.yml` currently runs on every push to `main`. Skip it for changes only under `mobile/`.
- Add `mobile/` to `.dockerignore`.

**Stage 2 is done when:** the iPhone opens Astra over HTTPS with no warning, login persists, a chat streams to the end, and replacing the pod loses no Astra data.

## Stage 3: build the app

### 3.1 Shell

- Full-screen Astra with correct safe areas, keyboard behaviour and back swipe.
- Theme-matched launch screen and icon.
- "Can't reach Astra, is the VPN on?" screen with retry.
- Recovers the current chat after being in the background.
- Haptics for send, turn finished, needs you and errors.
- External links open outside the app; file uploads, camera and downloads work.
- Any visible site change follows `DESIGN.md`.

**Done when:** it replaces the home screen shortcut for a week without a reason to go back.

### 3.2 Push notifications

Backend:

- Endpoints to register, list and revoke devices. Settings shows registered devices.
- Device tokens are stored hashed, limited to device and approval actions, and separate from the 30-day web login.
- An APNs sender. It needs HTTP/2 and signed tokens, so new Python dependencies.
- Chat events hook in at `_emit` in `chat.py`. That code holds a lock, so it only queues; sending happens elsewhere and can never slow or fail a turn.
- Non-default bot profiles run in separate worker processes with a stripped environment. They relay events to the main process, which alone holds the Apple key.
- Cron results need their own hook: `cron_events.py` only says that the jobs file changed, not which job failed.
- Tokens Apple reports as invalid are removed.

App:

- Asks for permission in context, not at first launch.
- Tapping a notification opens the right bot and chat, including `/p/<profile>` paths.
- Handled requests clear their notification and update the badge.
- The existing browser notifications (`useTurnNotifications.ts`) are off inside the app, so nothing arrives twice.

**Done when:** each chosen event arrives exactly once, for a default and a non-default bot, with the app closed.

### 3.3 Live Activities

- Shows bot, current step, elapsed time and whether it needs you, on the Lock Screen and in the Dynamic Island.
- Started by push, so work begun on the computer appears on the phone.
- Updates on step changes, never per token. Apple limits update volume. Elapsed time counts on the phone without pushes.
- Needing you is sent at high priority; ordinary progress at low priority.
- Ends on finish, failure or stop. After an Astra restart, activities for turns that no longer exist are ended.
- A stale date marks it out of date if updates stop.
- Check Apple's maximum duration (believed to be 8 hours, not confirmed) and decide what longer turns do.

**Done when:** a turn started on the computer appears, updates, asks for approval and ends correctly on a locked phone.

### 3.4 Approve and Deny

- Each button carries the exact bot, chat and request ID. Astra already refuses a request that is no longer pending, so an old notification cannot approve something new.
- Results are shown as approved, denied, expired or couldn't reach Astra.
- Answering anywhere updates every other place it is shown.
- Record the device, action, request and result, without the command text.
- Questions with short choices can use the same buttons; anything else opens the chat.
- Find out how long Hermes waits before an approval times out, and show that limit.

**Done when:** the stage 1 test matrix passes against real approvals, and a stale approval is refused.

### 3.5 Extras

Each is optional and independent:

- Home Screen and Lock Screen widgets: running and waiting chats
- Share sheet: send text, links, photos or files to a chat
- Siri and Shortcuts: ask Astra, open a bot
- App icon quick actions
- Later: Today and Daily Brief widgets, once those tracks in `ROADMAP.md` exist

## Security rules

- The app never holds model, Hermes or Apple push credentials.
- The device token lives in the iOS Keychain and can be revoked from Settings.
- Push text passes through Apple. Anything sent goes through Hermes' redaction first, and redaction can miss things.
- Opening a notification never approves anything.
- A failed or uncertain request is never shown as a success.

## Builds and cost

- **Expo free plan:** 15 iOS builds, at the time of writing. Batch native changes.
- **Development build:** used day to day; JavaScript changes in the shell reload without a new build.
- **TestFlight build:** for everyday use; rebuild before the 90 days run out.
- Development and TestFlight builds can use different Apple push environments. Store which one each device uses.

## Open decisions

Not settled. The suggestions are not yet agreed.

| # | Question | Suggestion | Needed by |
| --- | --- | --- | --- |
| 1 | Does an explicit Approve tap count as consent? `ROADMAP.md` says "a notification click or stale approval is never consent" | Yes for the button, no for opening. Update `ROADMAP.md` to match | 3.4 |
| 2 | Face ID for which actions? | Approve yes, Deny no | 3.4 |
| 3 | What does Approve allow? | That one request. "Session" and "always" stay in the app | 3.4 |
| 4 | Show the command on the Lock Screen? | Yes, redacted | 3.2 |
| 5 | Which events notify? | Approvals, questions, finished and failed chats, cron failures | 3.2 |
| 6 | Quiet hours? | None; use iOS Focus | 3.2 |
| 7 | Stay quiet while Astra is in use on the computer? | Yes, except approvals and questions | 3.2 |
| 8 | When does a Live Activity start? | Chats over 30 seconds or needing you; not cron | 3.3 |
| 9 | Support the iPad Air 4? | No, iPhone only | 3.1 |
| 10 | Where is the domain's DNS hosted, and what serves internal names? | Unknown; decides the certificate setup | 2.1 |
| 11 | App name and bundle identifier? | "Astra"; identifier to be chosen | 1 |

## References

- [Expo widgets and Live Activities](https://docs.expo.dev/versions/latest/sdk/widgets/)
- [Expo notifications](https://docs.expo.dev/versions/latest/sdk/notifications/)
- [Apple: Live Activities with push](https://developer.apple.com/documentation/activitykit/starting-and-updating-live-activities-with-activitykit-push-notifications)
- [Expo pricing](https://expo.dev/pricing)
