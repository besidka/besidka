<script setup lang="ts">
import EmailLayout from './components/EmailLayout.vue'
import {
  bodyLight,
  borderLight,
  fontFamily,
  mutedLight,
  textLight,
} from './components/theme'

defineProps<{
  preview: string
  heading: string
  paragraphs: string[]
  quoteLabel?: string
  quote?: string
  closing: string[]
  footnote?: string
}>()
</script>

<template>
  <EmailLayout :preview="preview">
    <EHeading
      class="email-heading"
      as="h1"
      :style="{
        color: textLight,
        fontFamily,
        fontSize: '23px',
        fontWeight: '700',
        letterSpacing: '-0.4px',
        lineHeight: '30px',
        margin: '0 0 14px 0',
      }"
    >
      {{ heading }}
    </EHeading>
    <EText
      v-for="(paragraph, index) in paragraphs"
      :key="`paragraph-${index}`"
      class="email-text"
      :style="{
        color: bodyLight,
        fontFamily,
        fontSize: '15px',
        lineHeight: '25px',
        margin: '0 0 12px 0',
        whiteSpace: 'pre-line',
      }"
    >
      {{ paragraph }}
    </EText>
    <template v-if="quote">
      <EText
        v-if="quoteLabel"
        class="email-heading"
        :style="{
          color: textLight,
          fontFamily,
          fontSize: '15px',
          fontWeight: '700',
          lineHeight: '25px',
          margin: '6px 0 6px 0',
        }"
      >
        {{ quoteLabel }}
      </EText>
      <div
        class="email-quote"
        :style="{
          borderLeft: `3px solid ${borderLight}`,
          margin: '0 0 16px 0',
          padding: '2px 0 2px 14px',
        }"
      >
        <EText
          class="email-text"
          :style="{
            color: bodyLight,
            fontFamily,
            fontSize: '15px',
            lineHeight: '25px',
            margin: '0',
            whiteSpace: 'pre-line',
            wordBreak: 'break-word',
          }"
        >
          {{ quote }}
        </EText>
      </div>
    </template>
    <EText
      v-for="(line, index) in closing"
      :key="`closing-${index}`"
      class="email-text"
      :style="{
        color: bodyLight,
        fontFamily,
        fontSize: '15px',
        lineHeight: '25px',
        margin: '0 0 12px 0',
        whiteSpace: 'pre-line',
      }"
    >
      {{ line }}
    </EText>
    <template v-if="footnote">
      <ERow>
        <EColumn :style="{ padding: '8px 0 0 0' }">
          <div
            class="email-divider"
            :style="{
              borderTop: `1px solid ${borderLight}`,
              fontSize: '0px',
              lineHeight: '0px',
            }"
          />
        </EColumn>
      </ERow>
      <EText
        class="email-muted"
        :style="{
          color: mutedLight,
          fontFamily,
          fontSize: '13px',
          lineHeight: '21px',
          margin: '20px 0 0 0',
        }"
      >
        {{ footnote }}
      </EText>
    </template>
  </EmailLayout>
</template>
