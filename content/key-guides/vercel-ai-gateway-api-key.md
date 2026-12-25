---
title: How to get a Vercel AI Gateway API key
shortTitle: Vercel AI Gateway
description: Create a Vercel AI Gateway API key with a monthly spend budget and add it to Besidka. One key for models from many providers.
provider: vercel
keyUrl: https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys%3FshowCreateKeyModal%3Dtrue
keyUrlLabel: Open Vercel AI Gateway keys page
updatedAt: '2026-10-26'
checkedAt: '2026-10-20'
summary: One key for models from many providers, with a monthly spend budget you set yourself.
video:
  src: /videos/key-guide-vercel.mp4?v=5
  poster: /key-guides/vercel.webp?v=5
  duration: PT41S
  uploadDate: '2026-11-30'
  alt: Screen recording of Vercel AI Gateway. The API Keys page, the Create API Key dialog with a name and a $5 monthly budget, the new key shown once and masked, then the key pasted into Besidka. In a new chat the model picker opens, Vercel AI Gateway is picked in the Gateways bar, a model is chosen and a first answer follows.
  qualities:
    - src: /videos/key-guide-vercel-1080.mp4?v=5
      size: 1080
    - src: /videos/key-guide-vercel.mp4?v=5
      size: 720
    - src: /videos/key-guide-vercel-360.mp4?v=5
      size: 360
  markers:
    - time: "0:00"
      label: Get a Vercel AI Gateway key
    - time: "0:03"
      label: Open the console
    - time: "0:06"
      label: Name the key
    - time: "0:14"
      label: Copy your key
    - time: "0:20"
      label: Paste into Besidka
    - time: "0:25"
      label: Pick the gateway
    - time: "0:29"
      label: First answer
    - time: "0:37"
      label: Done
requirements:
  card: true
  cardNote: Yes. Vercel needs a payment method even for the free monthly credit.
  minimumTopUp: No minimum is published. Credits are prepaid and expire after one year.
  freeTier: Yes. A monthly free credit, which ends once you buy credits.
  sources:
    - label: AI Gateway getting started
      url: https://vercel.com/docs/ai-gateway/getting-started
    - label: AI Gateway pricing
      url: https://vercel.com/docs/ai-gateway/pricing
    - label: AI Gateway FAQ
      url: https://vercel.com/docs/ai-gateway/faq
---

1. Open the [Vercel AI Gateway keys page](https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys%3FshowCreateKeyModal%3Dtrue), sign in, and pick your team if Vercel asks. Add a payment method when prompted.
2. Click **Create API Key**.
3. Type a **Key Name** such as `Besidka`. Open **Advanced Configuration**, turn on **Spend Budget**, enter `5` in **Monthly Budget ($)**, and set **Budget Refresh** to Monthly. Click **Create API Key**.
4. In **Save Your AI Gateway API Key**, click the copy icon, then **I've saved this key**. The key starts with `vck_`, and Vercel shows it only once.
5. In Besidka, go to **Profile**, **API Keys**, **Gateways**, then the **Vercel AI Gateway** card. Paste the key into **API Key** and click **Save**.
6. Start a new chat and open the model picker. In the **Gateways** bar at the bottom, pick **Vercel AI Gateway**, then choose a model from the list.

**When a gateway makes sense.** Use Vercel AI Gateway when you want one key and one balance for models from many providers. Vercel adds no fee on top of token prices. The spend budget does not count BYOK spend, so it only limits usage billed through Vercel. If you mostly use one provider, a direct key from that provider is simpler.
