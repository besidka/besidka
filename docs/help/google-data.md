# Manage and delete your Google data

This is help content for the future `/help` page (BES-514). It is written to be
dropped in as one section: the heading below is the section title, and every
link is a site path. It repeats, in plain words, what the Privacy Policy says
under "Managing and deleting your Google data" and must be kept in step with it
(`content/legal/privacy-policy.md`, anchor `#managing-and-deleting-your-google-data`).
Google's Workspace user data policy asks for help documentation that explains
how users manage and delete their data; this is that documentation.

---

## Manage and delete your Google data

You can connect Google to Besidka in two ways. **Besidka's Google connection**
lets you attach Google Drive files you pick in Google's file picker. **Your own
Google client** is a Google Cloud project you made yourself; it lets the
assistant search and read your Gmail and Drive, write Gmail drafts, add
Calendar events without guests, and create, rename and move files in your
Drive. Nothing is read until you connect. Besidka never sends email.

### See what is connected

Open **Connectors** in Besidka. Each Google service shows how you connected
it, what Google granted and which tools the assistant can use. Google tools
have the settings Blocked and Needs approval. Always allow is offered only for
tools that run on your own Google client.

### Disconnect

On the Connectors page, choose **Disconnect** on the Google service.

- Besidka asks Google to revoke its access, tells you whether Google
  confirmed it, deletes the tokens and then the connection.
- Disconnecting **Besidka's Google connection** also deletes the copies of
  your Google Drive files, because they came through it.
- Disconnecting **only your own client** keeps those copies while Besidka's
  Google connection stays connected.
- To delete your own client as well, use **Delete** on its card (API Keys, Google tab), or turn off
  **Your own Google client** or **Google Drive** in Labs. This revokes its
  access at Google and deletes the client id and secret Besidka stored. Saving
  a different client, or a new secret, ends the connection made with the old
  one first.

### Revoke access at Google

You can also remove Besidka, or your own client, yourself at
[myaccount.google.com/connections](https://myaccount.google.com/connections).
Whenever Google access ends, by a disconnect, by a revoke at Google or because
Google stops accepting the token, Besidka deletes the tokens, usually within a
day or two, and the copies of your Google Drive files once the connection
through Besidka's Google client is no longer active.

### Copies of Google Drive files

When you pick a Drive file, Besidka stores a copy with your other files. You
can see the copies on the **Google Drive** tab of the file manager and under
**Google Drive copies** on the **Storage** page, and delete them there. A
copy also expires with your file retention setting, 30 days unless you chose
another period in your settings.

A Google Doc, Sheet or Slides file is copied as a Word, Excel or PowerPoint
file that Google exports; only if that export is not possible (it is too
large, Google's 10 MB limit or the storage you have left; Google refuses it;
it is not a valid Office file; or Office attachments are not available to your
account) is it copied as text.
If you turn on **Run code** for a message, only the Drive files attached to
that message go to the code sandbox of your chat's AI provider (Anthropic and
OpenAI receive an upload, Google receives them inline). Run code is not
offered once a Google tool has returned content in the chat (listing or
reading a Drive file you picked in Besidka, in this chat or another, does not
count), and a Besidka read of a file or artifact marked as made from Google
content turns it off for the later steps of that message (not with a direct
Anthropic model, and not into a new round of a long task). The
[Privacy Policy](/privacy-policy#running-code) says what is deleted afterwards
and what stays at the provider.

### What stays in your chats

A chat keeps references to what the Google tools read, the requests you
approved, and the assistant's replies. Items the assistant made from Google
content are marked as made from it. They stay until you delete them: delete a
chat, or an individual file or artifact, the way you delete anything else in
Besidka. Deleting a chat does not delete its artifacts.

### What stays in your Google account

Drafts, events, files and folders that Besidka created in your Google account
stay there until you remove them in Google. Besidka cannot delete them for you.
A file the model saves with your approval can become a Google Sheet, Doc or
Slides file (the **Save to Google Drive** button saves the file as it is), and
it can be put in the same Drive folder as a Google file you picked in Besidka,
but only when that folder is your own and not shared with anyone; otherwise it
goes to My Drive. To decide that, Besidka reads that folder's owner and
sharing state from Drive and stores nothing of it. It is always a new file; Besidka does not
overwrite or share files in your Drive.

### Delete everything

Deleting your Besidka account revokes every Google grant, deletes the
connections, your own client and the copies of your Drive files. If Google was
slow to answer, check [myaccount.google.com/connections](https://myaccount.google.com/connections)
and remove Besidka there yourself. See
[Deleting your account](/privacy-policy#deleting-your-account).

### Get a copy of your data

Besidka has no one-click export for Google references in chats. Write to the
privacy address on the [Privacy Policy](/privacy-policy#getting-a-copy-of-your-data)
page and you will receive your data, including your chats and file list, in a
machine-readable format.

### How Besidka uses Google data

The use of information received from Google Workspace scopes will adhere to the
[Google User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. More in the
[Privacy Policy](/privacy-policy#limited-use).
