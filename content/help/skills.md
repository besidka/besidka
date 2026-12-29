---
title: Using skills
order: 11
description: Save reusable instructions the model loads when needed, and run them as slash commands.
updatedAt: '2026-12-25'
---
A skill is a set of instructions that teaches the model a task your way. The model loads it when the task matches, or you run it yourself.

**Use it**

1. Open the menu with three dots (⋯) and choose **Skills**. It is also a tab on your history pages.
2. Press **New**, then choose **New skill**, **From a template**, **Upload .zip or .skill**, **Paste SKILL.md** or **From GitHub**.
3. Describe when to use the skill. Add a **Command (optional)**, such as `review`, to run it with `/review`.
4. Pick its mode: **Off**, **Auto** or **Only when I ask**.
5. In a chat, press **+** and choose **Add skill**, or type `/` and pick a command.
6. For a project, press **Add skill** on its **Project skills** card. Choose **Always load** or **Prefer**.

**Good to know**

- A skill you write is saved switched on. An imported skill starts switched off. Read it, then turn it on.
- An update waits until you accept it. A skill that is on stays on: it uses the old version until then, and the new one after that.
- When a chat changes your skill, approving the change in the chat accepts it. A connected app asks you on the spot if it can show questions, or gives you a link to accept it.
- **Auto** lets the model pick the skill. **Only when I ask** runs it when you attach it or type its command.
- Some skills ship scripts. Claude models can run them in Anthropic's code sandbox on your own Anthropic key, and Anthropic may bill the sandbox time. Turn on **Code execution** and **Skill scripts** in Labs, then **Allow scripts** in the skill's settings. In the chat, turn on **Run code** in the **+** menu. Each chat asks before the first run.
- With any other model, a script is only text the model can read.
- Checks cannot prove an imported skill is safe, so read what you import.
- Skills are on for everyone. Only their scripts need Labs.
