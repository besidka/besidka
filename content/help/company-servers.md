---
title: Servers your company hosts
order: 10
description: Connect an MCP server that your company runs, such as self-managed GitLab or Jira Data Center.
updatedAt: '2026-12-28'
---
Besidka connects to a server from the internet. It cannot enter a private network or a VPN.

**What the address needs**

- A public name with `https` and a certificate that browsers trust.
- Port 443 or 8443. An IP address, `localhost` or an internal name such as `mcp.corp.internal` does not work.
- No list of allowed IP addresses in front of it. Besidka has no fixed address.

**GitLab, self-managed**

- The MCP server is part of GitLab: every plan since version 19.2, Premium and Ultimate since 18.6. Its address is `https://gitlab.example.com/api/v4/mcp`.
- Add the address and press **Sign in**. You sign in to your own GitLab.
- When that fails, ask the administrator to turn on **MCP client access** in the admin area, under **Settings**, **General**, **Visibility and access controls**, and to keep OAuth dynamic client registration on.
- A key instead of a sign-in must be a fine-grained personal access token with the **Execute** permission for the MCP tool, plus the permissions of the tools you use. GitLab refuses every other kind of access token.

**GitHub Enterprise Server**

- Run [GitHub's MCP server](https://github.com/github/github-mcp-server) in HTTP mode, for example `github-mcp-server http --gh-host https://github.example.com --base-url https://mcp.example.com`.
- Paste your own personal access token when Besidka asks for a key.
- An answer "invalid Host header" means that the proxy reaches the server through `localhost`. Use the address of the machine instead.

**Jira and Confluence Data Center**

- Atlassian has no MCP server for Data Center. [mcp-atlassian](https://github.com/sooperset/mcp-atlassian) is a community project under the MIT license. Atlassian does not make or support it.
- Run it with `--transport streamable-http`. The address for Besidka ends in `/mcp`.
- For Jira, set `JIRA_URL` to its address and `JIRA_PERSONAL_TOKEN` to the word `unused`. Without the second one the server offers no tools. For Confluence, do the same with `CONFLUENCE_URL` and `CONFLUENCE_PERSONAL_TOKEN`.
- Set `MCP_ALLOWED_URL_DOMAINS` to the host names of your Jira and Confluence, so that nobody can point the server at another address.
- Choose **Custom header**, enter the name `Authorization` and the value `Token`, a space and your personal access token.
