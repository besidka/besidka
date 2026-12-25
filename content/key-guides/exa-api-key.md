---
title: How to get an Exa API key
shortTitle: Exa
description: Create an Exa API key and add it to Besidka for web search in chat. Free tier needs no card.
provider: exa
keyUrl: https://dashboard.exa.ai/api-keys
keyUrlLabel: Open Exa API keys page
updatedAt: '2026-12-25'
checkedAt: '2026-10-20'
summary: The free tier needs no card. Create a key and add web search to your chats.
video:
  src: /videos/key-guide-exa.mp4?v=5
  poster: /key-guides/exa.webp?v=5
  duration: PT39S
  uploadDate: '2026-11-30'
  alt: Screen recording of the Exa dashboard. The API Keys page, the Create a Key dialog with a name, the new key, then the key pasted into Besidka. In a new chat the web search menu in the chat input is opened, Exa is chosen, and the answer is marked Searched with Exa.
  qualities:
    - src: /videos/key-guide-exa-1080.mp4?v=5
      size: 1080
    - src: /videos/key-guide-exa.mp4?v=5
      size: 720
    - src: /videos/key-guide-exa-360.mp4?v=5
      size: 360
  markers:
    - time: "0:00"
      label: Get an Exa API key
    - time: "0:03"
      label: Open the console
    - time: "0:06"
      label: Name the key
    - time: "0:12"
      label: Copy your key
    - time: "0:18"
      label: Paste into Besidka
    - time: "0:24"
      label: Turn on web search
    - time: "0:27"
      label: First answer
    - time: "0:35"
      label: Done
requirements:
  card: false
  cardNote: Not for the free tier. No payment method needed.
  minimumTopUp: No minimum for one-time purchases. If you buy credits, buy $5.
  freeTier: Yes. $10 of free credit every month, plus a one-time $10 bonus.
  sources:
    - label: Exa pricing
      url: https://exa.ai/pricing
    - label: Exa billing
      url: https://exa.ai/docs/reference/billing
---

1. Open the [Exa API keys page](https://dashboard.exa.ai/api-keys) and sign in.
2. Click **Create Key**.
3. Type an **API key name** such as `Besidka` and click **Create a Key**.
4. Copy the key, then click **Done**.
5. In Besidka, go to **Profile**, **API Keys**, **Search Providers**, then the **Exa** card. Paste the key into **API Key** and click **Save**.
6. Start a new chat and click the globe icon in the chat input to open the **Web search** menu. **Model's built-in search** is the default, so choose **Exa** instead. **Off** turns web search off.
7. Ask a question that needs current information. The answer shows **Searched with Exa**.

**Costs.** The free tier gives $10 every month, and the allowance resets monthly. A one-time $10 bonus comes on top. After that, search starts at $4 per 1,000 requests.

**Deep research.** The same key also powers deep research on almost any chat model: switch it on in Labs, then turn it on in the **+** menu. With an Exa key, the model searches and also reads full pages. You see an estimate and set a cost limit before it starts.
