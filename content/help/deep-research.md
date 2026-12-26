---
title: Deep research on any model
order: 1
description: Let a chat model search the web, read up to 200 sources and write a report with links, on your own API keys.
updatedAt: '2026-12-26'
---
Deep research gives a chat model a bigger task: it plans the work, searches many times, reads what it finds and writes a report with links to its sources.

**Use it**

1. Turn it on in Labs. Switch on **Deep research on any model**. For runs of up to 200 sources, also switch on **Deep research, up to 200 sources**.
2. Add an [Exa](/guides/exa-api-key) or [Brave Search](/guides/brave-search-api-key) key. With Exa, the model also reads full pages. You can skip this step for most models on a direct key: Claude, GPT, Gemini, Grok, DeepSeek, Kimi and Qwen search the web themselves. Through a gateway you need one of these keys.
3. Choose a model with the telescope icon. Press **+**, turn on **Deep research** and pick the number of sources.
4. Set **Reasoning** in the same menu if you want the model to think longer. The whole research uses this level. A higher level takes more time and costs more.
5. Send your question. In a chat, the model also reads the last messages before it, so you can ask about what you just discussed. The model may ask a few questions first: answer or skip them.
6. Check the estimate, set the **Cost limit** and press **Start research**.

**Good to know**

- It costs money on your AI key and your search key. The search stops before it reaches your limit. When Claude, GPT, Gemini, Grok or Qwen searches the web itself, the cost limit and the number of searches are approximate. The last request can end slightly above it, and the short request that prepares the questions is billed on top.
- A new Kimi account may send only a few requests a minute, one at a time, so parts of a report can be missing. Moonshot AI raises this limit as you top up the account.
- You can close the page. The run goes on in the background, and a push notification tells you when the report is ready, if you allowed them.
- **Write report now** ends the search and writes the report from what it has found. **Cancel** ends the run without a report.
- **Export report** under a finished report saves it as Word, PDF or an artifact.
- It does not start in a chat that holds Google data.
- More in [Deep research on a chat model](/privacy-policy#deep-research-on-a-chat-model).
