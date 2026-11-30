---
title: Manage and delete your Google data
order: 6
description: See what Google access Besidka holds, disconnect it, delete the copies of your files and remove everything.
updatedAt: '2026-11-30'
---
You can connect Google in two ways. Besidka's Google connection lets you attach Drive files you pick. Your own Google client lets the model search and read Gmail and Drive, write Gmail drafts and add Calendar events without guests. Nothing is read until you connect. Besidka never sends email.

**See what is connected.** Open **Connectors**. Each Google service shows how you connected it, what Google granted and its tools. You can set a tool to **Blocked** or **Needs approval**. **Always allow** exists only for tools on your own Google client.

**Disconnect.** Press **Disconnect** on the Google service. Besidka asks Google to revoke its access, tells you whether Google confirmed it, then deletes the tokens and the connection.

- Disconnecting Besidka's Google connection also deletes the copies of your Drive files.
- Disconnecting only your own client keeps those copies.
- To delete your own client, press **Delete** on its card (**API Keys**, **Google** tab). Turning off **Your own Google client** or **Google Drive** in Labs does the same. Besidka revokes its access at Google and deletes the stored client ID and secret.

**Revoke at Google.** You can also remove Besidka or your own client at [myaccount.google.com/connections](https://myaccount.google.com/connections). When access ends for any reason, Besidka deletes the tokens, usually within a day or two.

**Copies of Drive files.** A file you pick is copied to your Besidka files. See and delete the copies on the **Google Drive** tab of the file manager or under **Google Drive copies** on the **Storage** page. A copy also expires with your file retention setting, 30 days unless you changed it.

**What stays in your chats.** A chat keeps references to what the Google tools read, the requests you approved and the assistant's replies. Items made from Google content are marked. They stay until you delete the chat, file or artifact. Deleting a chat does not delete its artifacts.

**What stays in your Google account.** Drafts and events that Besidka created stay there until you remove them in Google.

**Delete everything.** Deleting your Besidka account revokes every Google grant and deletes the connections, your own client and the copies. If Google is slow to answer, remove Besidka at myaccount.google.com/connections yourself. See [Deleting your account](/privacy-policy#deleting-your-account).

**Get a copy of your data.** There is no one-click export for Google references in chats. Write to the privacy address and you receive your data in a machine-readable format. See [Getting a copy of your data](/privacy-policy#getting-a-copy-of-your-data).

**How Besidka uses Google data.** Besidka's use of information from Google Workspace scopes follows the [Google User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. See [Limited Use](/privacy-policy#limited-use).
