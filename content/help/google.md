---
title: Google Drive, Gmail and Calendar
order: 5
description: Attach Drive files, or let the model read Gmail and Calendar and write drafts, through connections you control.
updatedAt: '2026-11-30'
---
There are two ways to connect Google. Besidka's own connection lets you pick Google Drive files and attach copies. Your own Google client is a Google Cloud project you set up. It also lets the model search Gmail and Drive, list Calendar events, write Gmail drafts and add events you approve.

**Use it**

1. Turn it on in Labs. Open **Labs** and switch on **Google Drive**.
2. For Drive files only: open **Connectors**, choose **Google Drive** and press **Connect Google Drive**. Then press **+**, choose **Google Drive** and pick files in Google's picker.
3. For Gmail or Calendar, switch on **Your own Google client** in Labs, then **Gmail** or **Google Calendar**.
4. Follow the [guide to your own Google client](/guides/google-oauth-client). On **API Keys**, open the **Google** tab, paste the client ID and secret, tick the confirmation and press **Save**.
5. On **Connectors**, press **Connect Gmail** or **Connect Google Calendar** and approve on Google's screen.
6. In a chat, press **+**, choose **Connectors** and turn on the Google service.

**Good to know**

- Nothing is read until you connect. Besidka never sends email and never invites anyone.
- Each Google tool asks first. You can set a tool to **Blocked**. **Always allow** exists only for tools on your own client.
- Your own client needs a verified email address on your account.
- A chat that holds Google data limits which models can answer. Memory, web search and **Run code** stay off in it.
- To disconnect or delete your data, see [Manage and delete your Google data](#google-data).
