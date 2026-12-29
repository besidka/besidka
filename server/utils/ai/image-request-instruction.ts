import { ARTIFACT_WRITES_PER_TURN } from '~~/server/utils/ai/artifact-tools'

/**
 * Whether the send's model can make images with Create image when the user
 * turns it on. Gateway sends read `unknown`: the catalog decides per model,
 * so the text names Create image without saying this model has it. `off` is
 * for an organization that turned image generation off: Create image is not
 * there, and no other model has it either (BES-856). `not-paid` is for a
 * model on a key of the site that does not pay for images (BES-863).
 */
export type ImageGenerationSupport
  = 'yes' | 'no' | 'unknown' | 'off' | 'not-paid'

export interface ImageRequestInstructionInput {
  isImageGenerationOn: boolean
  imageGenerationSupport: ImageGenerationSupport
  isRunCodeOn: boolean
  canRequestRunCode: boolean
  canCreateSvgArtifact: boolean
}

export const IMAGE_REQUEST_NO_CLAIM_TEXT = 'Never say an image was made or '
  + 'saved unless a tool made it in this reply.'

/** What a person must hear even when nothing here can draw. */
const SUPPORT_WITH_ADVICE: readonly ImageGenerationSupport[]
  = ['yes', 'off', 'not-paid']

function buildRunCodeImageText(isRunCodeOn: boolean): string {
  const firstStep = isRunCodeOn
    ? 'draw them with Run code'
    : 'call request_run_code first, then draw them with Run code'

  return [
    `${firstStep} (for example Python with Pillow or matplotlib) and save`,
    'each image as its own PNG file. Do not make SVG artifacts for them.',
  ].join(' ')
}

const PHOTO_TEXT: Record<ImageGenerationSupport, string> = {
  'yes': 'You cannot make photos or painted illustrations without Create'
    + ' image: tell the user in one sentence to turn on Create image in'
    + ' the + menu.',
  'no': 'You cannot make photos or painted illustrations with this model:'
    + ' say so in one sentence and suggest a model with Create image.',
  'unknown': 'You cannot make photos or painted illustrations without Create'
    + ' image: say so in one sentence and that Create image in the + menu'
    + ' makes them on models that have it.',
  'off': 'You cannot make photos or painted illustrations: say in one sentence'
    + ' that image generation is turned off in this organization. Do not'
    + ' suggest a button, a setting or another model for them.',
  'not-paid': 'You cannot make photos or painted illustrations: say in one'
    + ' sentence that image generation does not work with this free model. Do'
    + ' not suggest a button or a setting for them.',
}

const RUN_CODE_NO_PHOTO_TEXT = 'Run code cannot make photos or painted'
  + ' illustrations: for those, say so in one sentence and suggest a model'
  + ' with Create image.'

function buildNoRunCodeImageText(input: ImageRequestInstructionInput): string {
  const svgText = input.canCreateSvgArtifact
    ? 'Make simple graphics as SVG, one svg artifact per image. At most'
    + ` ${ARTIFACT_WRITES_PER_TURN} artifacts fit in one reply: for more,`
    + ' say how many you made and offer the rest in the next message.'
    : 'Give simple graphics as SVG in a fenced code block.'

  return `${svgText} ${PHOTO_TEXT[input.imageGenerationSupport]}`
}

/**
 * How the model makes the images the user asks for when image generation is
 * off (BES-572). Without it a request for pictures became SVG artifacts and
 * stopped at the artifact write limit, even when Run code could draw real
 * PNG files. The order: Create image when on (its own instruction), the
 * user turning on Create image for photos, Run code PNG files (on, or asked
 * for with `request_run_code`), and SVG only when nothing else can draw. An
 * explicit SVG request always stays SVG. A send with no Run code, no svg
 * artifacts and no Create image on its model gets no line; any other send
 * gets about 60 to 90 tokens, after the cached prefix.
 */
export function buildImageRequestInstruction(
  input: ImageRequestInstructionInput,
): string | null {
  const canUseRunCode = input.isRunCodeOn || input.canRequestRunCode

  if (
    input.isImageGenerationOn
    || (
      !canUseRunCode
      && !input.canCreateSvgArtifact
      && !SUPPORT_WITH_ADVICE.includes(input.imageGenerationSupport)
    )
  ) {
    return null
  }

  const lines = [
    'When the user asks for images or pictures and did not ask for SVG,',
    'vector art or an editable icon or logo:',
  ]

  if (canUseRunCode && input.imageGenerationSupport === 'yes') {
    lines.push(
      'for a photo or a painted illustration, tell the user in one sentence',
      'to turn on Create image in the + menu; for simple graphics (shapes,',
      'icons, numbers, charts, patterns),',
      buildRunCodeImageText(input.isRunCodeOn),
    )
  } else if (canUseRunCode) {
    lines.push(
      buildRunCodeImageText(input.isRunCodeOn),
      ['off', 'not-paid'].includes(input.imageGenerationSupport)
        ? PHOTO_TEXT[input.imageGenerationSupport]
        : RUN_CODE_NO_PHOTO_TEXT,
    )
  } else {
    lines.push(buildNoRunCodeImageText(input))
  }

  lines.push(IMAGE_REQUEST_NO_CLAIM_TEXT)

  return lines.join(' ')
}
