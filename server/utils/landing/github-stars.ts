import type { RequestEvent } from 'nuxt/server'
import { createError } from 'evlog'

export interface GithubStars {
  repo: string
  stars: number
  forks: number
  watchers: number
  htmlUrl: string
  updatedAt: string
}

export interface CachedGithubStars extends GithubStars {
  /**
   * Set when these are the last good numbers, because GitHub did not give new
   * ones: `github-<status>` or `unreachable`. For the logs only.
   */
  refusal?: string
}

const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/

const GITHUB_TIMEOUT_MS = 10_000

function getLastGoodKey(repo: string): string {
  return `landing:github-stars-last-good:${repo}.json`
}

export async function fetchGithubStars(
  repo: string = 'besidka/besidka',
): Promise<GithubStars> {
  if (!repo || !REPO_PATTERN.test(repo)) {
    throw createError({
      message: 'Invalid repository name',
      status: 400,
      why: `Repo "${repo}" does not match expected format owner/name`,
      fix: 'Pass a valid GitHub repository slug, e.g. "besidka/besidka"',
    })
  }

  const response = await fetch(
    `https://api.github.com/repos/${repo}`,
    {
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'besidka-landing-cache',
      },
      signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    },
  )

  if (!response.ok) {
    const bodyExcerpt = await response.text().then(text => text.slice(0, 200))

    throw createError({
      message: 'GitHub stars fetch failed',
      status: 502,
      code: `github-${response.status}`,
      why: `GitHub API returned ${response.status}: ${bodyExcerpt}`,
      fix: 'Check repo name and GitHub API status',
    })
  }

  const data = await response.json() as {
    stargazers_count: number
    forks_count: number
    subscribers_count: number
    html_url: string
  }

  return {
    repo,
    stars: data.stargazers_count,
    forks: data.forks_count,
    watchers: data.subscribers_count,
    htmlUrl: data.html_url,
    updatedAt: new Date().toISOString(),
  }
}

/** The cause without the text of GitHub, which holds a part of our address. */
export function readGithubRefusal(exception: unknown): string {
  const code = (exception as { code?: unknown } | null)?.code

  return typeof code === 'string' && code.startsWith('github-')
    ? code
    : 'unreachable'
}

/**
 * GitHub allows 60 requests an hour without a token for one address, and the
 * addresses of Workers are shared with other apps, so a 403 is normal and says
 * nothing about Besidka (BES-694). Then the last numbers that GitHub gave are
 * the answer. It throws only when there are none yet.
 */
export async function loadGithubStars(
  repo: string = 'besidka/besidka',
): Promise<CachedGithubStars> {
  const cache = useStorage('cache')
  const key = getLastGoodKey(repo)
  let stars: GithubStars

  try {
    stars = await fetchGithubStars(repo)
  } catch (exception) {
    const lastGood = await cache.getItem<GithubStars>(key)

    if (!lastGood) {
      throw exception
    }

    return { ...lastGood, refusal: readGithubRefusal(exception) }
  }

  await cache.setItem(key, stars)

  return stars
}

export const cachedGithubStars = defineCachedFunction(
  async (_event: RequestEvent | undefined, repo: string = 'besidka/besidka') => {
    return loadGithubStars(repo)
  },
  {
    name: 'landing-github-stars',
    maxAge: 60 * 60,
    swr: true,
    staleMaxAge: 24 * 60 * 60,
    getKey: (_event: RequestEvent | undefined, repo = 'besidka/besidka') => repo,
    group: 'landing',
  },
)
