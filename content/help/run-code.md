---
title: Run code in chats
order: 3
description: Let a Claude, OpenAI or Gemini model run code in its provider's sandbox, on your own API key.
updatedAt: '2026-11-30'
---
Run code lets the model write and run code, such as Python, to calculate or make a chart. The provider runs it in its own sandbox, never Besidka.

**Use it**

1. Turn it on in Labs. Switch on **Code execution**.
2. Also switch on **Code execution with files** if the sandbox should read your attachments and save files.
3. Choose a Claude, OpenAI or Gemini model that uses your own key.
4. Press **+** and turn on **Run code**. The first time for a provider, confirm with **Turn on**.
5. Ask your question. The reply shows a **Code execution** block with the code, **Output** and **Errors**.

**Good to know**

- **Run code** is off for every new message. Turn it on again when you need it.
- It costs money on your key. Press the info icon next to **Run code** (**How Run code is billed**) for your provider's rate. Google adds no charge beyond tokens.
- The row is missing for gateway models and for xAI, DeepSeek, Moonshot AI and Qwen.
- A reply keeps up to 20 files of 20 MB each, 50 MB in total. A PDF, Word, Excel or PowerPoint file is kept first, and up to 5 more of them are kept even after 20 files.
- More in [Running code](/privacy-policy#running-code).
