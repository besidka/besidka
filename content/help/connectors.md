---
title: Connectors
order: 4
description: Connect a remote MCP server so the model can use its tools, and decide which tools may run.
updatedAt: '2026-11-30'
---
A connector links a remote MCP server to your chats. The model can then use that server's tools, for example to search your notes.

**Use it**

1. Open **Connectors** from the search popup or from the tabs on your history pages.
2. Open **Discover** to search the directory, or press **Add by URL** and enter the server's https address.
3. Read the consent and press **Agree and continue**. Then press **Sign in**, or paste an API key and press **Save and connect**.
4. Review the tools and press **Turn on these tools**.
5. Set each tool to **Blocked**, **Needs approval** or **Always allow**.
6. In a chat, press **+**, choose **Connectors** and turn on the connectors that chat may use.

**Good to know**

- When a tool needs approval, the chat shows "Waiting for your approval". Choose **Allow once**, **Allow in this chat**, **Always allow** or **Deny**.
- Read-only tools start as **Always allow**. Other tools start as **Needs approval**. A tool that changes is hidden until you review it again.
- **How the model gets its tools** sets the connector to **Manual** (only chats where you turn it on), **Auto** (any chat, when needed) or **Always on**.
- Switch **Use in chats** off to pause a connector everywhere. You can add up to 20.
- The server receives what the model writes into each call. See [Connectors you add](/privacy-policy#connectors-you-add).
- Connectors are on for everyone. You do not need Labs.
