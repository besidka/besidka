---
title: Google Drive, Gmail and Calendar
order: 5
description: Attach Drive files, or let the model read Gmail and Calendar and write drafts, through connections you control.
updatedAt: '2026-11-30'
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
- Each Google tool asks first. **Always allow** exists only for tools on your own client.
- Your own client needs a verified email.
- To disconnect or delete, see [Manage and delete your Google data](#google-data).
