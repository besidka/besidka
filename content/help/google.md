---
title: Google Drive, Gmail and Calendar
order: 6
description: Attach Drive files, or let the model read Gmail and Calendar and write drafts, through connections you control.
updatedAt: '2026-12-25'
---
Besidka's own Google connection lets you pick Drive files to attach. Your own Google client is a Google Cloud project you set up. It also lets the model search Gmail and Drive, list Calendar events, write Gmail drafts and add events you approve.

**Use it**

1. Turn it on in Labs. Switch on **Google Drive**.
2. For Drive files, open **Connectors**, choose **Google Drive** and press **Connect Google Drive**. Then press **+**, choose **Google Drive** and pick files.
3. For Gmail or Calendar, also switch on **Your own Google client** and then **Gmail** or **Google Calendar**.
4. Follow the [own Google client guide](/guides/google-oauth-client). On **API Keys**, open the **Google** tab, paste the client ID and secret, tick the confirmation and press **Save**.
5. On **Connectors**, press **Connect Gmail** or **Connect Google Calendar**.
6. In a chat, press **+**, choose **Connectors** and turn on the Google service.

**Good to know**

- Nothing is read until you connect. Besidka never sends email or invites anyone.
- The model can change a Google Doc or Google Sheet you picked. You must own the file, and it must not be shared with anyone.
- In a Google Doc that is shared or belongs to someone else, the model can only add suggestions. You need permission to comment or edit. Other people see the suggestions with your name, so Besidka asks you every time.
- Changes to a Doc arrive as suggestions that you accept or reject in Google Docs. Replacing the whole Doc is a separate step with its own warning. Cells of a Sheet change at once. The earlier version stays in the file's version history.
- Each Google tool asks first. **Always allow** exists only for tools on your own client.
- Your own client needs a verified email.
- To disconnect or delete, see [Manage and delete your Google data](#google-data).
