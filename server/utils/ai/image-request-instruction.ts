export interface ImageRequestInstructionInput {
  isImageGenerationOn: boolean
  canTurnOnImageGeneration: boolean
  isRunCodeOn: boolean
  canRequestRunCode: boolean
  canCreateSvgArtifact: boolean
}

export const IMAGE_REQUEST_NO_CLAIM_TEXT = 'Never say an image was made or '
  + 'saved unless a tool made it in this reply.'

function buildRunCodeImageText(isRunCodeOn: boolean): string {
  const firstStep = isRunCodeOn
    ? 'draw them with Run code'
    : 'call request_run_code first, then draw them with Run code'

  return [
    `${firstStep} (for example Python with Pillow or matplotlib) and save`,
    'each image as its own PNG file. Do not make SVG artifacts for them.',
  ].join(' ')
}

function buildNoRunCodeImageText(input: ImageRequestInstructionInput): string {
  const svgText = input.canCreateSvgArtifact
    ? 'Make simple graphics as SVG, one svg artifact per image. At most 3'
    + ' artifacts fit in one reply: for more, say how many you made and'
    + ' offer the rest in the next message.'
    : 'Give simple graphics as SVG in a fenced code block.'
  const photoText = input.canTurnOnImageGeneration
    ? 'You cannot make photos or painted illustrations without Create'
    + ' image: tell the user in one sentence to turn on Create image in'
    + ' the + menu.'
    : 'You cannot make photos or painted illustrations with this model:'
      + ' say so in one sentence and suggest a model with Create image.'

  return `${svgText} ${photoText}`
}

/**
 * How the model makes the images the user asks for when image generation is
 * off (BES-572). Without it a request for pictures became SVG artifacts and
 * stopped at the artifact write limit, even when Run code could draw real
 * PNG files. The order: Create image when on (its own instruction), the
 * user turning on Create image for photos, Run code PNG files (on, or asked
 * for with `request_run_code`), and SVG only when nothing else can draw. An
 * explicit SVG request always stays SVG. A send with none of those tools
 * gets no line, so a plain chat keeps its system text.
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
      && !input.canTurnOnImageGeneration
    )
  ) {
    return null
  }

  const lines = [
    'When the user asks for images or pictures and did not ask for SVG,',
    'vector art or an editable icon or logo:',
  ]

  if (canUseRunCode && input.canTurnOnImageGeneration) {
    lines.push(
      'for a photo or a painted illustration, tell the user in one sentence',
      'to turn on Create image in the + menu; for simple graphics (shapes,',
      'icons, numbers, charts, patterns),',
      buildRunCodeImageText(input.isRunCodeOn),
    )
  } else if (canUseRunCode) {
    lines.push(
      buildRunCodeImageText(input.isRunCodeOn),
      'Run code cannot make photos or painted illustrations: for those,',
      'say so in one sentence and suggest a model with Create image.',
    )
  } else {
    lines.push(buildNoRunCodeImageText(input))
  }

  lines.push(IMAGE_REQUEST_NO_CLAIM_TEXT)

  return lines.join(' ')
}
