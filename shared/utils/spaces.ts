/**
 * The space that a request works in, as the number of an organization. A
 * request without the header works in the personal space, so an old tab or
 * another client can never write into an organization by accident.
 */
export const SPACE_HEADER = 'x-besidka-space'

/** The person is not in the organization that the header names. */
export const SPACE_UNAVAILABLE_CODE = 'space-unavailable'

/** A chat cannot move to a project of another space. */
export const SPACE_MISMATCH_CODE = 'space-mismatch'
