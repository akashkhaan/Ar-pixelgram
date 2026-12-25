# Development rules

- Keep phone model capture, name resolution and display fallbacks in the browser-safe deviceNames service, shared by login activity, Access Token and Admin Visitors, so every screen identifies the same device without changing authentication behavior.

- Keep story tap-region logic in a browser-safe pure module next to the story viewer, with Node test coverage, so navigation can be checked without account credentials.
- Use the existing dropdown-menu and Button components for story actions, above the viewer stacking layer, so controls remain accessible without triggering media navigation.
- Test the shared music picker's closed mount and open/close lifecycle, including the Notes caller, because its effects run even when the picker is hidden and can crash all composers.

- Keep music availability and recording deduplication in the shared browser-safe musicAvailability module; distinguish preview sources from complete audio and isolate catalog failures so every composer keeps available full tracks.

- Publish playable reel rows before optional likes finish, preload only the active and next video, and release the Android splash after the resolved route paints to avoid startup flashes and serial feed delays.
- After sign-in, lib/screenPrewarm preloads Reels/Videos/Chat/People code and seeds their screen caches so those screens open without a loading state, like the home feed.
- Lazy-load route pages behind the existing router suspense boundary so unrelated composers and admin tools do not block startup.
- Bound each inbox/profile loading phase; publish inbox rows before optional presence and calls, and fetch only the newest message for inbox summaries while preserving full conversation history.
- Keep reel like decoration best-effort: optional session/like failures must not discard successfully loaded feed rows.
- Notification surfaces and text use global theme tokens so light/dark changes apply consistently.
- Put optional search actions in GlassSearch's expanded-only trailingAction slot; keep focus transitions inside the control open so voice and clear actions remain usable.

- Android background uploads use the locally registered BackgroundUpload Capacitor plugin and a dataSync foreground service, owning private file bytes and final publishing; never rely on WebView timers or keep-alive tricks.
- Native publishing uses a stable record UUID and read-back before retry; reconcile native-owned jobs before browser recovery to avoid duplicate uploads after reopening.
- Profile cover photos live at a fixed path per user in the avatars bucket (services/profileCover), so covers need no profiles column; professional dashboard numbers come from the pure, Node-tested professionalStats module.
- Translate the whole UI at runtime only from source-extracted strings (scripts/extract-ui-strings.mjs → src/lib/i18n/uiStrings.json, regenerated on build) so user content like names, bios, posts and messages is never translated.
- Pages that should draw behind the Android status bar call useStatusBarOverlay and offset top controls with the --pg-status-bar CSS variable.
- Keep the non-overlay story editor's top controls at one toolbar gap inside the native WebView; use CSS safe-area padding only in browsers because Android already insets this editor below the status bar.
- Shared reel/video stories carry the original media URL and resolve it again when viewed, so older shares also play and creator names stay current; never mistake a photo post thumbnail for video.
- Chat text is end-to-end encrypted in services/e2ee (core in lib/e2ee/core.js, Node-tested): encrypt on send, decrypt at every read point, and keep push/notification previews generic so plaintext never reaches the server.
- Pixelgram AI has no floating button: it opens only by voice ("AI" or "hello pixelgram") through the wake listener while the app is visible, because the owner wants nothing on screen until it is called.
- The AI wake word on Android uses the offline Vosk engine (local WakeWord plugin, Hindi small model with the WakeModelStore grammar plus look-alike decoy words, model downloaded once) because Google SpeechRecognizer beeps on every restart; Google recognition is used only after the sheet opens. QuietMic stays registered so volumes muted by older builds are restored on launch.
- Keep active assistant question-listening retries in the browser-safe questionListener module, shared by initial and follow-up questions; silence restarts recognition, while stop cancels retries before AI speech or closing.
- While the Pixelgram AI sheet is open the screen stays awake through the local ScreenAwake plugin (never cleared during a call, which owns the same window flag); question listening ends after a short silence so replies start right after the user stops speaking, but after the phone reports end of speech it waits for the final result (src/lib/pixelgram-ai/nativeListen.js) because many phones send the words only then.

- Scope supplied authentication palette tokens and overrides only to the mobile auth wrapper; leave desktop auth styles independent so mobile color updates cannot change desktop or signed-in screens.

- Keep the native assistant question-listening session quiet across silent retries using QuietMic; restore sound before AI speech and on close/unmount so recognition beeps do not interrupt the conversation or leave device audio muted.

- Keep the replacement mobile sign-in presentation in its own wrapper-scoped stylesheet; reuse existing authentication handlers and contact selection so the HTML reference changes appearance without changing accounts or desktop auth.

- Keep the story viewer account and position in router history; push on open, replace on playback advance, and preserve the entry when opening linked screens so Back retraces the actual visited screens.

- Reels, posts, stories, videos and chat media upload to the private Backblaze B2 bucket through the Supabase b2-media function (services/b2Upload; Android BackgroundUpload signs multipart parts the same way); saved URLs are <SUPABASE_URL>/functions/v1/b2-media/<key>, which redirect to short-lived signed links. Accounts, profiles and avatars stay in Supabase; Supabase storage is only an upload fallback.

- Story uploads show progress only in StoryUploadBubbles beside the story plus; animate toward reported progress and allow 100 only after publishing succeeds, so fast uploads remain visible without delaying the upload. Other upload kinds retain their floating banner.

- Keep video presentation refinements scoped to pgv styles and list spacing; preserve existing playback, action handlers and assistant behavior.

- Pixelgram Games use coins only: no real money in or out. All results and coin balances are decided server-side in Supabase RPCs (game_* functions); 5000 coins buy a Blue Tick request in coin_verification_requests, reviewed in its own admin page separate from written verification requests, with a refund on reject.
- Games v2 (Daman-style lobby at /games, each game at /games/:gameId): Win Go/K3/5D/MotoRace are shared timed periods (lottery_state/lottery_bet, results only after a period ends, last 5s locked); Aviator is one shared live round (aviator_state/bet/cancel/cashout, multiplier e^(0.00006*ms)); Dice/Limbo/Plinko/Dragon Tiger/Andar Bahar/Money Coming/Vortex use game_play_v2; Chicken Road uses game_chicken_*. Migration 20261225090000_daman_style_games.sql.
