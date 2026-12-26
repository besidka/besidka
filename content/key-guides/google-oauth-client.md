---
title: How to create your own Google client for Besidka
shortTitle: Google client
description: 'Create your own Google Cloud OAuth client for Besidka in Personal mode, step by step: project, APIs, consent screen, client, redirect address and connecting Gmail, Calendar and Drive.'
provider: google-oauth-client
keyUrl: https://console.cloud.google.com/auth/clients
keyUrlLabel: Open the Google Cloud Clients page
updatedAt: '2026-11-30'
checkedAt: '2026-11-29'
summary: Your own Google Cloud project, a Web application client and one redirect address. About ten minutes in the console.
video:
  src: /videos/key-guide-google-oauth-client.mp4
  poster: /key-guides/google-oauth-client.webp
  duration: PT42S
  uploadDate: '2026-11-30'
  alt: Screen recording of the Google Cloud console. The Gmail API page with the Enable button, the consent screen step shown as a text card, the Create OAuth client ID form for a Web application with the redirect address, the created-client dialog with a masked client ID and secret, then the client ID and secret pasted into the own-client card in Besidka and saved.
  qualities:
    - src: /videos/key-guide-google-oauth-client-1080.mp4
      size: 1080
    - src: /videos/key-guide-google-oauth-client.mp4
      size: 720
    - src: /videos/key-guide-google-oauth-client-360.mp4
      size: 360
  markers:
    - time: "0:00"
      label: Create your own Google client
    - time: "0:03"
      label: Turn on the APIs
    - time: "0:06"
      label: Consent screen
    - time: "0:10"
      label: Create the client
    - time: "0:18"
      label: Copy ID and secret
    - time: "0:26"
      label: Paste into Besidka
    - time: "0:38"
      label: Done
requirements:
  card: false
  cardNote: No payment card is needed for the Personal mode project path.
  freeTier: Not applicable. This is a Google Cloud client, not an AI provider key.
  sources:
    - label: Personal mode in Google Cloud help
      url: https://support.google.com/cloud/answer/15544987
    - label: Google Cloud help for an app only you use
      url: https://support.google.com/cloud/answer/13464323
faq:
  - question: 'Why does Besidka say "Google could not be connected"?'
    answer: 'Check three things on your client: the client ID, the client secret and the redirect address. Save the client again in Besidka if you changed any of them. The next questions cover the most common causes.'
  - question: 'What does redirect_uri_mismatch mean?'
    answer: 'Google shows this on its own page, so Besidka cannot show a message of its own for it. The redirect address in the request does not match an authorized redirect URI of your OAuth client. It must match exactly the address shown on the card in Besidka: same scheme, same host, same path and no trailing slash. Add one entry for each host you open Besidka on. A change to the client can take from about 5 minutes to a few hours to apply.'
  - question: 'What if Besidka says I canceled on the Google page?'
    answer: 'Besidka shows this when Google reports that access was denied. Connect again and press **Continue** on Google''s screen. If you did not cancel and the app is in Testing, check that your Google account is on the test user list.'
  - question: 'Why is my Google account not allowed to connect?'
    answer: 'While an External app is in Testing, only the test users you list can connect. Add your Google account under **Audience**, then **Test users**. This applies only in Testing. In Personal mode only the Google account that created the app can connect, and any other account fails with `client_user_mismatch`.'
  - question: 'What if Besidka says the Gmail API is not turned on?'
    answer: 'Besidka says this in chat when that API is off in your Google Cloud project. The same goes for the Google Calendar API, the Google Drive API, the Google Docs API and the Google Sheets API. Turn it on as in step 2, and check that the project picker at the top of the console shows your project before you press **Enable**. Then try again.'
  - question: 'What if Google answers invalid_client?'
    answer: 'The client ID or the client secret is wrong. This can also happen after you replace a secret. Enter the client ID and the new secret in Besidka and save again. If you lost the secret, add a new one to the client in the console.'
---

The own-client card on the **Google** tab of **API Keys** appears only when your account has access to it and you turned on **Google Drive** and **Your own Google client** in **Labs**. The steps below match the setup guide on that card.

1. **Create a Google Cloud project.** Recommended: a project in Personal mode, for a client only you use. Open the [Personal mode page](https://console.cloud.google.com/auth/overview/personal) and read [Google's help page](https://support.google.com/cloud/answer/15544987). Google says Personal mode apps do not need OAuth app verification, are not subject to the OAuth user cap or the 7-day test user token expiration, and do not show the unverified app screen. Only the Google account that created the app can sign in, and a Personal project cannot be switched to External or Internal later. If a few people you know should use the client too, [create an External project](https://console.cloud.google.com/projectcreate) instead and follow the External path in step 3. The console opens the project it used last, so check that the project picker at the top shows the project you created.
2. **Turn on the APIs you will use.** Open each page and press **Enable**. Gmail access needs the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com), Google Calendar needs the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), and Drive search needs the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com). To let Besidka change files in place with your client, also turn on the [Google Docs API](https://console.cloud.google.com/apis/library/docs.googleapis.com) and the [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com). Check the project picker again before you press **Enable**. An API turned on in the wrong project causes the "API is not turned on" error.
3. **Set up the consent screen.** Name the app so the consent screen shows that it is yours and that it is for Besidka, for example "Your name's client for Besidka". Use your own email as the support email. The [Branding](https://console.cloud.google.com/auth/branding) page also asks for a developer contact email: use your own again. In Personal mode there is no audience to choose, nothing to publish and no test users. For an External project, open [Audience](https://console.cloud.google.com/auth/audience) and pick one path. Publish the app, so the status is "In production": this ends the 7-day expiry of Testing, and the app stays unverified. Or stay in Testing, add your own Google account as a test user, and connect again every 7 days. For an External app in production, the Branding page also asks for these addresses. The application home page is `https://besidka.com`. The privacy policy link is `https://besidka.com/privacy-policy`. The terms of service link is `https://besidka.com/terms-of-use`. The authorized domain is `besidka.com`. The Terms of Use grant the license that lets you point your own client at Besidka.
4. **Add the access Besidka asks for.** Open [Data access](https://console.cloud.google.com/auth/scopes) and add the access that the setup guide on the [card in Besidka](/profile/keys?tab=google) lists. Always add the first two entries. Add the others only for what you will turn on in Besidka. Google Calendar needs both of its entries, and Besidka offers Google Calendar only while it is turned on in **Labs**.
5. **Create an OAuth client.** Open the [Clients page](https://console.cloud.google.com/auth/clients) and create a client of type **Web application**. The Personal mode page can create it for you. Under **Authorized redirect URIs**, add the address shown on the card in Besidka, exactly as it is shown. Its path is `/api/v1/google/byo/callback`. If you open Besidka on more than one address, add one for each. You do not need JavaScript origins.
6. **Save the client in Besidka.** Google shows the client secret in full only once, in the dialog that appears when you create the client. Copy the client ID and the secret into the two fields on the card, tick the box that confirms the project is yours, and press **Save client**. Saving needs a sign-in from the last 10 minutes. If yours is older, Besidka asks you to sign in again first, so do that before you paste the values. Besidka never shows them again.
7. **Connect and approve.** Tick what Besidka may request, press **Connect** and approve on Google's screen.

**The unverified app warning.** In Personal mode Google shows no unverified app screen. On an External project Google shows "Google hasn't verified this app". That is expected for your own client. Continue only on your own account. To get past it, check that the developer email on the screen is the one you set on your consent screen. Then tap **Advanced**, then **Go to your app name (unsafe)**. On Google's next screen, tick the access Besidka asks for and press **Continue**. **Back to Safety** cancels and connects nothing.

**The 7-day expiry.** If you stayed in Testing, Google ends the access every 7 days. Connect again from the card. Publishing an External app on the Audience page ends the expiry, and Personal mode never has it.

**How current this is.** These console pages and labels are written from Google's documentation and from Besidka's own setup guide. They were not checked against a live Google Cloud console. Google changes the console from time to time, so a label may differ from what you see.
