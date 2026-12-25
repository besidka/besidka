---
title: How to get a DeepSeek API key
shortTitle: DeepSeek
description: Create a DeepSeek API key and add it to Besidka. Prepaid balance that does not expire. Read the data note first.
provider: deepseek
keyUrl: https://platform.deepseek.com/api_keys
keyUrlLabel: Open DeepSeek keys page
updatedAt: '2026-10-26'
checkedAt: '2026-10-20'
summary: Top up a small balance, create a key, and chat with DeepSeek models. Check the data note below first.
video:
  src: /videos/key-guide-deepseek.mp4?v=4
  poster: /key-guides/deepseek.webp?v=4
  duration: PT39S
  uploadDate: '2026-11-30'
  alt: Screen recording of DeepSeek Platform. The API keys page, the Create new API key dialog with a name, the new key shown once, then the key pasted into Besidka and a first answer from DeepSeek.
  qualities:
    - src: /videos/key-guide-deepseek-1080.mp4?v=4
      size: 1080
    - src: /videos/key-guide-deepseek.mp4?v=4
      size: 720
    - src: /videos/key-guide-deepseek-360.mp4?v=4
      size: 360
  markers:
    - time: "0:00"
      label: Get a DeepSeek API key
    - time: "0:03"
      label: Open the console
    - time: "0:06"
      label: Name the key
    - time: "0:12"
      label: Copy your key
    - time: "0:18"
      label: Paste into Besidka
    - time: "0:27"
      label: First answer
    - time: "0:35"
      label: Done
requirements:
  card: true
  cardNote: Yes, to top up the prepaid balance.
  minimumTopUp: Not published. Start with $5. The balance never expires.
  freeTier: None documented.
  sources:
    - label: DeepSeek error codes (insufficient balance)
      url: https://api-docs.deepseek.com/quick_start/error_codes/
    - label: DeepSeek pricing
      url: https://api-docs.deepseek.com/quick_start/pricing/
    - label: DeepSeek privacy policy
      url: https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html
---

1. Open the [DeepSeek keys page](https://platform.deepseek.com/api_keys) and sign in.
2. Add balance first: click **Top up**. DeepSeek does not publish a minimum, so start with $5. Topped-up balance does not expire, and requests fail when it runs out.
3. Back on the keys page, click **Create new API key**.
4. Type a name such as `Besidka` and click **Create API key**.
5. Click **Copy** to copy the key. DeepSeek shows it only once.
6. In Besidka, go to **Profile**, **API Keys**, then the **DeepSeek** card. Paste the key into **API Key** and click **Save**. Besidka then asks you to confirm that your messages to DeepSeek are processed outside the EU, so tick **I explicitly consent** and select **Add key**.
7. Start a new chat and pick a DeepSeek model.

**Privacy.** DeepSeek's privacy policy says your inputs and outputs may be used to train its models, and that data is stored in the People's Republic of China. To opt out, email privacy@deepseek.com. For private or work data, use another provider.
