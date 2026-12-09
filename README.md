# AHS-chat
This is a website designed for students by a student for a very specific highschool. IF you would like to use this project for your own school, hit me up on gmail or outlook or discord. 
Gmail: codecoems@gmail.com 
Outlook: codecoems@outlook.com
Discord: CodeCoems

Members can send friend requests from the member list. Pending requests remain visible after refresh; accepting a request adds that person to the persistent Friends list and opens a direct-message conversation. The sender can cancel a pending request. Accepted direct messages support replies with quoted message previews.

Accepted friends can be given a private nickname that only the person who set it can see. You can also create named group chats with at least two accepted friends; group messages are available to every group member, and the group creator can change its name or picture and delete the group.

Use **Your notes** in the chat sidebar to open a private direct-message conversation with yourself for notes and reminders.

Open the custom Scramjet browser from the chat sidebar, beside Appearance, to search the web or enter a URL. DuckDuckGo Lite at `https://lite.duckduckgo.com/` is the default home page and search engine for address-bar searches. Links that open a separate window are opened as tabs inside the proxy. Background tabs load their pages when selected to reduce startup time and resource use. The proxy enables gamepad and pointer-lock support for compatible web games and allows up to 10 parallel connections per host, within the server's existing limits. Use the in-browser tabs to keep multiple sites open, or use the new-tab menu for a full-screen browser view in a regular tab or an about:blank tab. Some websites block proxy traffic or depend on browser features the in-app proxy cannot support. Scramjet and its libcurl transport are served by AHS Chat and connect over the app's Wisp WebSocket; using the browser requires a signed-in account. The Wisp server permits TCP on ports 80 and 443 only, disables UDP and direct-IP connections, and blocks private and loopback IPs. Production requires HTTPS and a deployment that supports WebSocket upgrades. Scramjet core and controller are AGPL-3.0-only; review and meet their source and license obligations when distributing or operating this application.

Chat attachments support any file type up to 8 MB. GIF, JPG, PNG, and WEBP attachments keep their existing inline previews; other types appear as downloadable files. Click a displayed image to open a larger preview, scroll over it to zoom toward the pointer, and use the preview's download button to save it.

Signed-in chat routes use `/server/<channel>` for channels, `/dms/<username>` for direct messages, and `/groups/<id>` for group chats. The root route redirects to the default channel.

Anyone can view `/features` for the feature list and dated patch notes. Add new releases at the top of the releases list in `client/src/pages/features.tsx`.

The `/contribute` page links to contribution options, including the Suggest rules card at `/contribute/rules`. Signed-in members can suggest rules and view their submission statuses. Owners can approve suggestions, approve edited wording, or deny them with a required reason. Approved rules are automatically published in the read-only `#rules` channel without the submitter's name. Owners can unapprove a published suggested rule from the Rules tab in Server settings; it is removed from `#rules`, marked unapproved, and does not return to the pending queue. Owners can also add, edit, and remove published rules. Submitters receive a popup for each decision and can review the reason and any approved edits.

The Contribute page also links to `/contribute/suggestions`, where signed-in members can send website or feature ideas and track their status. The site owner can approve or deny a suggestion with a required reason, which is shown to the submitter in their suggestion list and a decision popup.

Owners can create custom member roles in Server settings under Roles, set each role's display color, and assign roles to members. Custom roles are labels only and do not grant permissions.

Admins can create dedicated voice channels from Server settings. Members can join voice, mute, turn on their camera, or share a screen; the call stays connected while navigating elsewhere in chat until they choose Leave. Voice rooms support up to eight people and do not include soundboards. Calls use peer-to-peer WebRTC with STUN by default; some networks require TURN relay support. Configure `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` as build environment variables to use a TURN server. These values are included in the client bundle, so use short-lived TURN credentials where possible.

The app stays on the host you opened, including `https://ahs-chat.onrender.com` and `https://ahs-chat-2d9a.onrender.com`. Sign-in cookies are host-specific. For Google sign-in on a deployment with a different host, set `GOOGLE_CALLBACK_URL` to that deployment's `/api/auth/google/callback` URL and add it to the Google OAuth client's authorized redirect URIs.

Titan Bot is available in every signed-in user's DMs. It uses Groq's chat completions API. Configure numbered server environment variables (`GROQ_API_KEY_1`, `GROQ_API_KEY_2`, etc.) to enable automatic key failover; values are tried in numeric order, and up to nine keys are tried per message. All keys use the same model, configured once with `GROQ_MODEL` (default: `openai/gpt-oss-20b`). Numbered model settings (`GROQ_MODEL_1`, `GROQ_MODEL_2`, etc.) and the comma- or newline-separated `GROQ_MODELS` setting remain accepted, but only the first active model is used for every key. The comma- or newline-separated `GROQ_API_KEYS` setting and original singular `GROQ_API_KEY` setting are also supported. Retired Llama model overrides are ignored. Messages sent to Titan Bot are sent to Groq to generate replies, so users should not share passwords or private information.

New accounts must provide a real first and last name and a PISD email ending in `.number@mypisd.net` or `@pisd.edu`. Signed-in users without an email are prompted to add one before using the server. Real names and email addresses are visible only to the account holder and owner-role accounts; users missing a name must complete the setup step before using the server. Member rows show display names when set (otherwise usernames) and online status; clicking a member opens their profile details where permitted.

The login page supports Google sign-in for existing accounts when configured. In Google Cloud, create a Web application OAuth client and add `https://ahs-chat.onrender.com/api/auth/google/callback` as an authorized redirect URI. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the web service environment; optionally set `GOOGLE_CALLBACK_URL` when using a different deployment host. Google sign-in requires a verified PISD email that already belongs to an AHS Chat account; it does not create or automatically link accounts.

Usernames accept 3-20 Unicode letters or numbers from any language, plus underscores.

Messages, including private messages and polls, support emoji reactions. Each person can add up to 10 distinct emoji reactions to a message and remove them by selecting them again.

Hover over a message's reactions to see who reacted with each emoji. The searchable emoji picker includes the full emoji menu and puts frequently used emoji first. Press `/` outside a text field to focus the message composer. Click a reply preview to jump to the original message; older history is loaded when needed.

Channel message archives keep Neon database usage bounded. Each channel retains its newest 500 message records in Neon; older messages, reaction details, poll votes, and channel attachment files are archived to disk and remain visible in channel history. Archived polls and reactions are read-only. Direct messages and profile avatars are not archived.

On Render, attach a Persistent Disk mounted at `/var/data` and set `MESSAGE_ARCHIVE_DIR=/var/data/message-archives` in the web service environment. The application archives existing overflow at startup and moves the oldest channel messages to disk as new messages arrive. Without this setting, the app keeps the existing database data and rejects new channel messages once a channel reaches 500 database records rather than writing archives to ephemeral storage.

Audit events use a separate PostgreSQL database configured with the `AUDIT_DATABASE_URL` environment variable in Render. Set it to the connection URL for a second database; if it is missing or matches `DATABASE_URL`, the app warns and temporarily uses the main database. On startup, existing audit records in the main database and legacy `logs.json` / `staff-audit-logs.jsonl` files are copied into the audit database; old copies are removed only after the destination write succeeds. The log includes message deletions and reactions, admin messages and polls, channel changes, admin/owner permission changes, member renames and bans, and group-chat management. Both the private `#staff` channel and the dedicated admin-only, read-only `#audit-log` channel show the full history and event details.

Users can personalize the app accent and their username display color independently from the Appearance settings. A local website background can be an image or MP4 video; it is stored only in that browser with no app-imposed file size limit, subject to the browser's available storage quota.

Set a public display name of up to 40 characters from Appearance settings. Display names appear in member lists, channel messages, direct messages, group chats, mentions, and poll voter lists. Leave it blank to show your username; your private friend nickname remains visible only to you.

CodeCoems can open YouTube from Appearance and play a video using YouTube's official embedded player by entering its URL or video ID.

The site owner can reset a member's password from Server settings under Members. Password resets invalidate that member's active sessions.

Owners can appoint or remove admins. Only CodeCoems can appoint or remove owners; admins cannot delegate admin access.

The server creates the friend nickname and group-chat tables and indexes at startup if they are missing. The Render build may also run `npm run db:push`, which is limited to these tables to avoid Drizzle's interactive rename prompt for unrelated legacy tables in a non-interactive build. For a reviewed, full-schema sync from an interactive shell, use `npm run db:push:all`.