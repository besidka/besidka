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
- When that fails, ask the administrator to check **Allow access to the MCP server** and to keep OAuth dynamic client registration on.

**GitHub Enterprise Server**

- Run [GitHub's MCP server](https://github.com/github/github-mcp-server) in HTTP mode, for example `github-mcp-server http --gh-host https://github.example.com --base-url https://mcp.example.com`.
- Paste your own personal access token when Besidka asks for a key.
- An answer "invalid Host header" means that the proxy reaches the server through `localhost`. Use the address of the machine instead.

**Jira and Confluence Data Center**

- Atlassian has no MCP server for Data Center. [mcp-atlassian](https://github.com/sooperset/mcp-atlassian) is a community project under the MIT license. Atlassian does not make or support it.
- Run it with `--transport streamable-http` and the address of your Jira in `JIRA_URL`. The address for Besidka ends in `/mcp`.
- Choose **Custom header**, enter the name `Authorization` and the value `Token`, a space and your personal access token.
