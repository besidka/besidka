/**
 * The note of a pending skill version that `update_skill` saved in a chat
 * that held Google data (BES-652). It is shown in the version list, and the
 * optional TypeSafe AI check skips such a version, because no TypeSafe AI
 * check runs on what comes from such a chat (docs/skills.md, section 11).
 */
export const SKILL_GOOGLE_CHAT_UPDATE_NOTE
  = 'Updated in a chat with Google data'

export function isSkillVersionFromGoogleChat(
  version: { note: string | null },
): boolean {
  return version.note === SKILL_GOOGLE_CHAT_UPDATE_NOTE
}
