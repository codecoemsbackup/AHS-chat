export const releases = [
  {
    date: "December 13, 2026",
    title: "Proxy recovery after screen sleep",
    features: [
      "The active proxy page reloads after the device or browser has been inactive for a while, helping it recover network requests when you return.",
    ],
  },
  {
    date: "December 9, 2026",
    title: "DuckDuckGo Lite default search",
    features: [
      "The browser opens DuckDuckGo Lite by default and sends address-bar searches to DuckDuckGo Lite.",
    ],
  },
  {
    date: "December 7, 2026",
    title: "Voice channels, cameras, and screen sharing",
    features: [
      "Admins can create dedicated voice channels. Calls stay connected when you navigate to another chat until you explicitly leave.",
      "Voice calls include microphone mute, camera, and screen-sharing controls. Soundboards are not included.",
      "TURN server settings can be supplied for networks that block direct peer-to-peer connections.",
    ],
  },
  {
    date: "December 3, 2026",
    title: "Game proxy performance",
    features: [
      "The Scramjet browser supports pointer-lock and gamepad features for compatible web games, uses more parallel connections per site, and initializes its controller alongside the network transport.",
    ],
  },
  {
    date: "December 3, 2026",
    title: "Proxy tabs and Bing search",
    features: [
      "Links that request a separate window now open in a new tab inside the proxy.",
      "Bing is the default search engine, inactive tabs load on selection, and browser startup work runs concurrently.",
    ],
  },
  {
    date: "December 3, 2026",
    title: "DuckDuckGo Lite browser home",
    features: [
      "The Scramjet browser now opens DuckDuckGo Lite by default, sends address-bar searches to Lite, and includes a Home button.",
      "Search providers may still restrict traffic from proxy connections.",
    ],
  },
  {
    date: "December 2, 2026",
    title: "Scramjet browser tabs",
    features: [
      "Open multiple sites in separate tabs inside the Scramjet browser; each tab keeps its own page and navigation history.",
      "Some websites may block proxy traffic or rely on browser features that the in-app proxy cannot support.",
    ],
  },
  {
    date: "December 2, 2026",
    title: "Owner YouTube player",
    features: [
      "CodeCoems can open YouTube from Appearance and play a video by pasting its YouTube URL or 11-character video ID into YouTube's official embedded player.",
    ],
  },
  {
    date: "December 2, 2026",
    title: "Owner password resets",
    features: [
      "The site owner can reset a member's password from Server settings under Members; only the owner can access the action.",
      "Resetting a password signs the member out of active sessions, and password values are never written to the staff audit log.",
    ],
  },
  {
    date: "December 2, 2026",
    title: "Scramjet browser new-tab mode",
    features: [
      "Open the Scramjet browser in a separate tab or inside an about:blank tab for a full-screen browsing view, with a button to return to chat.",
      "The embedded browser now fills nearly the entire screen while keeping its close button accessible.",
      "Search terms entered in the address bar use Bing by default.",
    ],
  },
  {
    date: "December 1, 2026",
    title: "Self-hosted Scramjet browser",
    features: [
      "Open the custom Scramjet browser from the chat sidebar beside Appearance, search the web, or enter a URL.",
      "Scramjet and its libcurl transport run on AHS Chat's server over Wisp; connections require a signed-in account.",
    ],
  },
  {
    date: "December 1, 2026",
    title: "Google sign-in",
    features: [
      "Sign in to an existing AHS Chat account with its verified PISD Google email.",
      "Google sign-in does not create accounts or link accounts by unverified or non-school email addresses.",
    ],
  },
  {
    date: "December 1, 2026",
    title: "Image preview zoom",
    features: [
      "Click a displayed image to open a larger preview, then scroll to zoom in or out toward the pointer.",
      "Download images from the preview using the download button beside the close button.",
    ],
  },
  {
    date: "November 30, 2026",
    title: "Personal display names",
    features: [
      "Set a public display name up to 40 characters from Appearance settings; leave it blank to show your username.",
      "Display names appear in member lists, channel messages, direct messages, group chats, mentions, and poll voter lists. Your private friend nickname remains visible only to you.",
    ],
  },
  {
    date: "November 30, 2026",
    title: "Separate audit database",
    features: [
      "Staff audit logs use the separate PostgreSQL database configured by AUDIT_DATABASE_URL and remain available across Render deploys.",
      "Existing audit database records and JSON audit files are imported before their old copies are removed.",
    ],
  },
  {
    date: "November 30, 2026",
    title: "Custom member roles",
    features: [
      "Owners can create and color custom roles in Server settings under Roles, then assign or remove those labels from members.",
      "Custom role labels appear in the member list and settings; they do not grant permissions.",
    ],
  },
  {
    date: "November 30, 2026",
    title: "Website suggestion box",
    features: [
      "Submit website and feature ideas from the Contribute page and track their review status.",
      "The site owner can approve or deny each suggestion with a required reason; submitters receive a decision notice.",
    ],
  },
  {
    date: "November 29, 2026",
    title: "Send any file type",
    features: [
      "Attach files of any type up to 8 MB in chat; supported GIF, JPG, PNG, and WEBP images keep their existing inline previews.",
      "Other files, including unsupported image formats, appear as downloadable attachments instead of being rendered in chat.",
    ],
  },
  {
    date: "November 29, 2026",
    title: "Personal notes in direct messages",
    features: [
      "Open Your notes from the chat sidebar to send private messages to yourself and keep notes in your DM history.",
      "Your notes are separate from friend requests and do not show friend nickname controls.",
    ],
  },
  {
    date: "November 29, 2026",
    title: "Rule suggestions and review",
    features: [
      "Open the Contribute page from the chat sidebar or home page to submit rule suggestions and track their review status.",
      "Approving a suggestion automatically publishes it in the read-only #rules channel; owners can approve, deny, or edit and approve suggestions with a required reason.",
      "Owners can unapprove a published suggested rule from Server settings; it is removed from #rules and marked unapproved rather than returned to the pending queue.",
      "Owners can add, edit, or remove published rules from the Rules tab in Server settings; published rule cards do not show who suggested them.",
      "Submitters receive a popup for each decision until they acknowledge it.",
    ],
  },
  {
    date: "November 29, 2026",
    title: "Contribute page",
    features: [
      "Open Contribute from the home page or chat sidebar, then choose the Suggest rules card to submit or review rule suggestions.",
    ],
  },
  {
    date: "November 29, 2026",
    title: "Multi-domain support",
    features: [
      "AHS Chat stays on the domain you opened instead of redirecting to another website.",
      "Sign-in cookies are host-specific; configure each deployment's Google OAuth callback URL separately.",
    ],
  },
  {
    date: "November 29, 2026",
    title: "Local image and video backgrounds",
    features: [
      "Set an MP4 video as your website background; it plays muted and loops on this device.",
      "Local image and video backgrounds have no app-imposed size limit and use the browser's available storage.",
    ],
  },
  {
    date: "November 28, 2026",
    title: "Titan Bot Groq failover",
    features: [
      "Configure up to nine numbered Groq API keys (GROQ_API_KEY_1, GROQ_API_KEY_2, etc.) for automatic failover; every key uses the same configured model.",
      "Comma- or newline-separated API key and model lists and the original GROQ_API_KEY and GROQ_MODEL settings remain supported.",
    ],
  },
  {
    date: "November 27, 2026",
    title: "Friend nickname display",
    features: [
      "Private friend nicknames now appear in direct message headers, message sender names, reply previews, and group chat member lists and messages; only you see your nicknames.",
    ],
  },
  {
    date: "November 27, 2026",
    title: "Favorite GIFs",
    features: [
      "Save GIFs from other members’ messages with the star that appears when you hover over a GIF.",
      "Manage favorite GIFs in the GIF picker and use them in channels and direct messages.",
      "Favorite GIFs are saved to your account and available across devices.",
    ],
  },
  {
    date: "November 27, 2026",
    title: "Site announcements and appearance updates",
    features: [
      "The site owner can publish or clear a global announcement from Server settings; visitors see a dismissible banner and a popup once per announcement.",
      "Announcement publishing and clearing are recorded in the staff audit history.",
      "Type “deltarune” in Appearance to open the linked page inside AHS Chat.",
      "Offline members now appear offline even when Do Not Disturb is enabled.",
    ],
  },
  {
    date: "November 23, 2026",
    title: "Titan Bot, security, and appearance updates",
    features: [
      "Chat with Titan Bot from a built-in direct message available to every signed-in member.",
      "Titan Bot keeps your personal conversation history and supports formatted messages, lists, code, and readable math.",
      "The Titans Academy “T” browser favicon and the Titan Bot avatar update with your selected accent color.",
      "Group chat creators can add accepted friends and remove members from group settings.",
      "Admin tools now record channel changes, message deletions, reactions, polls, member bans and renames, permission changes, and group-chat activity.",
      "Audit logs show the full event history and saved details, including deleted message text, sender names, attachment names, and poll details.",
      "Audit history is stored in the database; existing audit files are imported and removed from the persistent disk on startup.",
      "Login, sign-up, and Titan Bot requests include rate limits, security headers, safer session cookies, and protection against common web attacks.",
    ],
  },
  {
    date: "November 23, 2026",
    title: "Account updates",
    features: [
      "Sign in with either your username or your email address.",
      "The previous website now stays on its own domain instead of redirecting to the newer site.",
      "The landing page now shows the full feature list and a direct sign-up link.",
    ],
  },
  {
    date: "November 22, 2026",
    title: "Friend requests, group chats, and private nicknames",
    features: [
      "Send a friend request from a member profile; it stays under Friend requests until accepted, then they appear in your persistent Friends list.",
      "Create named group chats with at least two accepted friends and send real-time group messages.",
      "Set a private nickname for an accepted friend; only you see it, including in group chats.",
    ],
  },
  {
    date: "November 21, 2026",
    title: "Persistent channel navigation and staff audit log",
    features: [
      "Refreshing on a channel keeps that channel open and preserves the /server/<channel> address.",
      "Staff audit activity appears in a dedicated, admin-only, read-only #audit-log channel.",
      "The #staff channel and #audit-log channel show the full audit history.",
    ],
  },
  {
    date: "November 21, 2026",
    title: "Chat navigation, reactions, and message archiving",
    features: [
      "Press / outside a text field to focus the message composer.",
      "Click a reply preview to jump to its original message, loading older history when needed.",
      "Hover over reactions to see who reacted with each emoji, and browse the full searchable emoji picker with frequently used emoji first.",
      "Keep each channel's newest 500 messages in the database and archive older messages, reaction details, poll votes, and channel attachments to persistent files while keeping history visible.",
      "Archived polls and reactions are read-only. On Render, message archiving requires a Persistent Disk and the MESSAGE_ARCHIVE_DIR setting.",
    ],
  },
  {
    date: "October 7, 2026",
    title: "Mobile-friendly chat layout",
    features: [
      "Use a slide-out navigation drawer and member list overlay on smaller screens.",
      "Navigate between channels and direct messages with mobile header controls.",
      "Use a compact message composer with spacing for device safe areas.",
    ],
  },
  {
    date: "October 6, 2026",
    title: "Direct-message media and public feature notes",
    features: [
      "Send file attachments and GIFs in accepted direct-message conversations.",
      "Browse the feature and update history without signing in.",
      "Open the feature notes from the landing, sign-in, sign-up, and chat screens.",
    ],
  },
  {
    date: "October 5, 2026",
    title: "Shareable chat destinations",
    features: [
      "Open a channel directly with a /server/<channel> link.",
      "Open a direct message with a /dms/<username> link.",
      "The root chat route opens the default channel.",
    ],
  },
  {
    date: "Earlier updates",
    title: "Original feature set (exact release dates not recorded)",
    features: [
      "Community channels for general conversation, rules, announcements, polls, and staff.",
      "Real-time channel messages, typing indicators, online presence, and unread indicators.",
      "Message replies, member mentions, file attachments, GIFs, polls, and emoji reactions.",
      "Scroll back to load message history; admins can manage channels and remove messages.",
      "Private conversations with message requests, unread counts, and emoji reactions.",
      "Username and password accounts, profile pictures, and custom usernames.",
      "Required real-name and school-email setup; private profile details are visible only to their owner and owner-role accounts.",
      "Custom status, online status, Do Not Disturb, light and dark themes, and personalized accent and username colors.",
      "Admin tools for member management, bans, staff access, and everyone mentions.",
    ],
  },
];
