<template>
  <details
    class="group/guide min-w-0 max-w-full rounded-box border border-base-300
      bg-base-200/40"
    data-testid="google-byo-guide"
    @toggle="onToggle"
  >
    <summary
      class="flex cursor-pointer list-none items-center gap-2 px-4 py-3
        font-bold [&::-webkit-details-marker]:hidden"
      data-testid="google-byo-guide-summary"
    >
      <Icon
        name="lucide:circle-question-mark"
        size="16"
        class="shrink-0"
      />
      <span class="grow">{{ GOOGLE_BYO_GUIDE_SUMMARY }}</span>
      <Icon
        name="lucide:chevron-down"
        size="16"
        class="shrink-0 text-base-content/60 transition-transform
          group-open/guide:rotate-180"
      />
    </summary>
    <div class="grid min-w-0 gap-4 px-4 pb-4">
      <ProfileKeysGuideVideoBox
        v-if="guide?.video"
        :provider="guide.provider"
        :video="guide.video"
        :label="guide.video.alt || GOOGLE_BYO_GUIDE_SUMMARY"
        :open="isOpen"
      />
      <div
        class="prose prose-sm min-w-0 max-w-full [overflow-wrap:anywhere]"
        data-testid="google-byo-guide-content"
      >
        <p data-testid="google-byo-guide-page">
          You can also open these steps as a page:
          <NuxtLink
            :to="GOOGLE_BYO_GUIDE_PAGE_PATH"
            class="link"
            target="_blank"
            rel="noopener"
            data-testid="google-byo-guide-page-link"
          >
            How to create your own Google client</NuxtLink>.
        </p>
        <ol data-testid="google-byo-guide-steps">
          <li data-testid="google-byo-guide-project">
            <strong>Create a Google Cloud project.</strong>
            Recommended: a project in Personal mode, for a client only you
            use. Google says Personal mode apps do not require OAuth app
            verification, are not subject to the OAuth user cap or the 7-day
            test user token expiration, and do not display the unverified
            app screen. Only the Google account that created the app can sign
            in, and a Personal project cannot be switched to External or
            Internal later. Create the project and the client through the
            Personal mode page.
            <NuxtLink
              :to="GOOGLE_CLOUD_CONSOLE_LINKS.personalMode.url"
              class="link"
              target="_blank"
              rel="noopener"
              data-testid="google-byo-guide-personal-link"
            >
              {{ GOOGLE_CLOUD_CONSOLE_LINKS.personalMode.label }}
            </NuxtLink>
            and
            <NuxtLink
              :to="GOOGLE_PERSONAL_MODE_HELP_URL"
              class="link"
              target="_blank"
              rel="noopener"
              data-testid="google-byo-guide-personal-help-link"
            >
              Google's help page</NuxtLink>.
            If a few people you know should use the client too, create an
            External project instead and follow the External path in step 3.
            The console opens the project it used last, so check that the
            project picker at the top shows the project you created before
            you open the links below.
            <NuxtLink
              :to="GOOGLE_CLOUD_CONSOLE_LINKS.createProject.url"
              class="link"
              target="_blank"
              rel="noopener"
            >
              {{ GOOGLE_CLOUD_CONSOLE_LINKS.createProject.label }}
            </NuxtLink>
            (External)
          </li>
          <li>
            <strong>Turn on the APIs you will use.</strong>
            Open each page and press Enable. Gmail access needs the Gmail
            API, Google Calendar needs the Google Calendar API, and Drive
            search needs the Google Drive API. To let Besidka change files in
            place, also turn on the Google Docs API and the Google Sheets
            API. Before you press Enable, check that the project picker at
            the top still shows your project. Enabling an API in the wrong
            project produces the "API is not turned on" error.
            <ul data-testid="google-byo-guide-apis">
              <li
                v-for="api in GOOGLE_BYO_GUIDE_APIS"
                :key="api.url"
              >
                <NuxtLink
                  :to="api.url"
                  class="link"
                  target="_blank"
                  rel="noopener"
                >
                  {{ api.label }}
                </NuxtLink>
              </li>
            </ul>
          </li>
          <li>
            <strong>Set up the consent screen.</strong>
            Name the app so the consent screen shows that it is yours and
            that it is for Besidka, for example
            "Your name's client for Besidka". Use your own email as the
            support email. Google's Branding page also asks for a developer
            contact email: use your own again. Then choose how the access
            works.
            <ul data-testid="google-byo-guide-audience-choice">
              <li data-testid="google-byo-guide-personal">
                <strong>Recommended: Personal mode.</strong>
                The Personal mode page from step 1 creates the project and
                the client for you and has no audience to choose, nothing to
                publish and no test users. Only your own Google account can
                authorize the client; any other account fails with
                <code class="[overflow-wrap:anywhere]">client_user_mismatch</code>.
                Skip the External details below and go on with step 4.
              </li>
              <li data-testid="google-byo-guide-publish">
                <strong>Alternative: External, publish the app.</strong>
                For an External project, set the audience to External. On the
                Audience page press Publish app, so the status is "In
                production". This ends the 7-day expiry of Testing. The app
                stays unverified, so Google still shows the "Google hasn't
                verified this app" warning, and the cap for unverified apps
                applies. That is expected for your own client.
              </li>
              <li data-testid="google-byo-guide-testing">
                <strong>Alternative: External, stay in Testing.</strong>
                Add your own Google account as a test user on the Audience
                page. In Testing, Google ends the access every 7 days, and
                you connect again each time.
              </li>
            </ul>
            For an External app in production, Google asks for an
            application home page, a privacy policy link and a terms of
            service link on the Branding page. Enter these addresses; the
            Terms of Use grant the license that lets you point your own
            client at Besidka.
            <ul data-testid="google-byo-guide-branding-links">
              <li>
                Application home page:
                <code class="[overflow-wrap:anywhere]">{{ site.origin }}</code>
              </li>
              <li>
                Privacy policy link:
                <code class="[overflow-wrap:anywhere]">{{
                  site.origin
                }}/privacy-policy</code>
              </li>
              <li>
                Terms of service link:
                <code class="[overflow-wrap:anywhere]">{{
                  site.origin
                }}/terms-of-use</code>
              </li>
              <li data-testid="google-byo-guide-authorized-domain">
                <template v-if="site.authorizedDomain">
                  Authorized domains: add
                  <code class="[overflow-wrap:anywhere]">{{
                    site.authorizedDomain
                  }}</code>
                  (Google requires every domain used in the project to be
                  registered as an authorized domain). You do not need to
                  verify it in Search Console unless you submit the app for
                  Google's verification.
                </template>
                <template v-else>
                  Authorized domains: a preview address cannot be registered
                  as an authorized domain. Set up your client on the
                  production host
                  <code class="[overflow-wrap:anywhere]">{{
                    GOOGLE_BYO_GUIDE_DEFAULT_ORIGIN
                  }}</code>
                  instead.
                </template>
              </li>
            </ul>
            <ul>
              <li>
                <NuxtLink
                  :to="GOOGLE_CLOUD_CONSOLE_LINKS.branding.url"
                  class="link"
                  target="_blank"
                  rel="noopener"
                >
                  {{ GOOGLE_CLOUD_CONSOLE_LINKS.branding.label }}
                </NuxtLink>
                for the name, the two emails, the home page, the privacy
                policy and terms links and the authorized domain
              </li>
              <li>
                <NuxtLink
                  :to="GOOGLE_CLOUD_CONSOLE_LINKS.audience.url"
                  class="link"
                  target="_blank"
                  rel="noopener"
                >
                  {{ GOOGLE_CLOUD_CONSOLE_LINKS.audience.label }}
                </NuxtLink>
                for External, Publish app and the test users
              </li>
            </ul>
          </li>
          <li>
            <strong>Add the scopes Besidka asks for.</strong>
            Open
            <NuxtLink
              :to="GOOGLE_CLOUD_CONSOLE_LINKS.dataAccess.url"
              class="link"
              target="_blank"
              rel="noopener"
            >
              {{ GOOGLE_CLOUD_CONSOLE_LINKS.dataAccess.label }}
            </NuxtLink>
            and add these scopes. Always add the first two. Add the others
            only for what you will turn on in Besidka.
            <ul data-testid="google-byo-guide-scopes">
              <li
                v-for="scope in GOOGLE_BYO_GUIDE_SIGN_IN_SCOPES"
                :key="scope"
                class="[overflow-wrap:anywhere]"
              >
                <code class="[overflow-wrap:anywhere]">{{ scope }}</code>
              </li>
              <li
                v-for="group in scopeGroups"
                :key="group.capability"
                :data-testid="`google-byo-guide-scope-${group.capability}`"
                class="[overflow-wrap:anywhere]"
              >
                {{ group.label }}:
                <template
                  v-for="(scope, scopeIndex) in group.scopes"
                  :key="scope"
                >
                  <template v-if="scopeIndex > 0">
                    and
                  </template>
                  <code class="[overflow-wrap:anywhere]">{{ scope }}</code>
                </template>
              </li>
            </ul>
            Google Calendar needs both of its scopes. Besidka offers
            Google Calendar only while it is turned on in Labs.
          </li>
          <li>
            <strong>Create an OAuth client.</strong>
            Open
            <NuxtLink
              :to="GOOGLE_CLOUD_CONSOLE_LINKS.clients.url"
              class="link"
              target="_blank"
              rel="noopener"
            >
              {{ GOOGLE_CLOUD_CONSOLE_LINKS.clients.label }}
            </NuxtLink>
            and create a client of type "Web application" (the Personal mode
            page can create it for you). Under
            authorized redirect URIs, add the address shown below this
            guide, exactly as it is shown. Its path is
            <code class="[overflow-wrap:anywhere]">{{
              GOOGLE_BYO_CALLBACK_PATH
            }}</code>. If you open
            Besidka on more than one address, add one for each. You do not
            need JavaScript origins.
          </li>
          <li>
            <strong>Save the client in Besidka.</strong>
            Google shows the client secret in full only once, in the
            dialog that appears when you create the client. Copy the
            client ID and the secret into the two fields below and press
            Save client. Besidka never shows them again.
          </li>
          <li v-if="reduced">
            <strong>Connect and approve.</strong>
            Go to the
            <NuxtLink
              :to="GOOGLE_CONNECTORS_PATH"
              class="link"
              data-testid="google-byo-guide-connectors-link"
            >
              Connectors page</NuxtLink>,
            connect Gmail, Google Calendar or Drive search, and approve on
            Google's screen.
          </li>
          <li v-else>
            <strong>Connect and approve.</strong>
            Tick what Besidka may request below, press Connect and approve
            on Google's screen.
          </li>
        </ol>
        <p data-testid="google-byo-guide-warning">
          In Personal mode Google shows no unverified app screen. On an
          External project Google shows a "Google hasn't verified this app"
          warning. That is expected for your own client. Continue only on
          your own account. If you stayed in Testing, Google ends the access
          every 7 days. When that happens, connect again:
          <template v-if="reduced">
            use the Connectors page.
          </template>
          <template v-else>
            press Reconnect on this card.
          </template>
          Publishing an External app on the Audience page (step 3) ends the
          7-day expiry. The app stays unverified.
        </p>
        <p data-testid="google-byo-guide-unverified-steps">
          To continue past that screen, check that the developer email it
          shows is the one you set on your consent screen. Then tap
          <strong>Advanced</strong>, then
          <strong>Go to your app name (unsafe)</strong>. On Google's next
          screen, tick the access Besidka asks for and press
          <strong>Continue</strong>. Back to Safety cancels and connects
          nothing.
        </p>
        <h4>If something fails</h4>
        <ul data-testid="google-byo-guide-failures">
          <li>
            <strong>"Google could not be connected".</strong>
            Check the client ID, the secret and the redirect address on
            your client, as described in the next entries.
          </li>
          <li data-testid="google-byo-guide-redirect-mismatch">
            <strong><code class="[overflow-wrap:anywhere]">redirect_uri_mismatch</code> on Google's own
              page.</strong>
            A wrong redirect address fails on Google's page, so Besidka
            never shows its own message for it. The redirect address sent
            in the authorization request does not match an authorized
            redirect URI for the OAuth client ID. It must match exactly
            (scheme, host, path, no trailing slash) the address shown on
            this card, with one entry for each host you open Besidka on. A
            change to the client can take from about 5 minutes to a few
            hours to apply.
          </li>
          <li>
            <strong>"Google was not connected: you canceled on the Google
              page".</strong>
            Besidka shows this when Google reports access denied. Connect
            again and press Continue. If you did not cancel and the app is
            in Testing, check that your account is on the test list.
          </li>
          <li data-testid="google-byo-guide-test-users">
            <strong>Your account is not on the test list.</strong>
            While the app is in Testing, only listed test users can
            connect. Add your Google account under Audience, Test users.
            This applies only in Testing.
          </li>
          <li>
            <strong>"The Gmail API is not turned on" (or the Google
              Calendar API, or the Google Drive API).</strong>
            Besidka says this in chat when that API is off in your Google
            Cloud project. Turn it on as in step 2 and try again.
          </li>
          <li>
            <strong>A wrong client ID or secret.</strong>
            Google may answer
            <code class="[overflow-wrap:anywhere]">invalid_client</code>, for
            example
            after you replace a secret. Enter the client ID and the new
            secret in the fields and save again. If you lost the secret,
            add a new one to the client in the console.
          </li>
        </ul>
      </div>
    </div>
  </details>
</template>

<script setup lang="ts">
import type { KeyGuidesCollectionItem } from '@nuxt/content'
import { GOOGLE_BYO_CALLBACK_PATH } from '#shared/utils/google-byo'
import {
  GOOGLE_BYO_GUIDE_APIS,
  GOOGLE_BYO_GUIDE_DEFAULT_ORIGIN,
  GOOGLE_BYO_GUIDE_PAGE_PATH,
  GOOGLE_BYO_GUIDE_SIGN_IN_SCOPES,
  GOOGLE_BYO_GUIDE_SUMMARY,
  GOOGLE_CLOUD_CONSOLE_LINKS,
  GOOGLE_PERSONAL_MODE_HELP_URL,
  getGoogleByoGuideScopeGroups,
  getGoogleByoGuideSite,
} from '#shared/utils/google-byo-guide'
import type { GoogleByoGuideSite } from '#shared/utils/google-byo-guide'
import { GOOGLE_CONNECTORS_PATH } from '#shared/utils/google-connectors'

const props = withDefaults(defineProps<{
  reduced?: boolean
  siteOrigin?: string | null
  guide?: KeyGuidesCollectionItem | null
}>(), {
  reduced: false,
  siteOrigin: null,
  guide: null,
})

const isOpen = shallowRef<boolean>(false)

const site = computed<GoogleByoGuideSite>(() => {
  return getGoogleByoGuideSite(props.siteOrigin)
})
const scopeGroups = getGoogleByoGuideScopeGroups()

function onToggle(event: Event) {
  isOpen.value = (event.target as HTMLDetailsElement).open
}
</script>
