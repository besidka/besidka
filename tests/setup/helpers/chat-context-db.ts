import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { relations } from '~~/server/db/relations'

export interface ChatContextTestDb {
  sqlite: InstanceType<typeof Database>
  db: ReturnType<typeof import('~~/server/utils/db').useDb>
  insertProject: (input: {
    id: number
    userId: number
    name: string
  }) => void
  insertChat: (input: {
    id: number
    userId: number
    slug: string
    title?: string | null
    projectId?: number | null
    memoryExcluded?: boolean | null
    pinnedAtSeconds?: number | null
  }) => void
  insertMessage: (input: {
    id: number
    chatId: number
    publicId?: string | null
    role: 'user' | 'assistant'
    parts: unknown[]
    tools?: unknown[]
    usage?: Record<string, unknown> | null
    voiceInput?: Record<string, unknown>[] | null
    createdAtSeconds?: number
  }) => void
  insertShare: (input: {
    id: number
    chatId: number
    slug: string
    revoked?: boolean
    expiresAtSeconds?: number | null
    showFiles?: boolean
    showMetadata?: boolean
    allowBranch?: boolean
  }) => void
  insertArtifact: (input: ChatContextTestArtifact) => void
  insertVoiceCall: (input: {
    userId: number
    chatId: number | null
    startedAtSeconds?: number
    activeSeconds: number
    standbySeconds?: number
    cost: number
  }) => void
  close: () => void
}

export interface ChatContextTestArtifact {
  id: number
  userId: number
  title: string
  kind?: string
  currentVersion: number
  deletedVersions?: number[]
  takedownAtSeconds?: number | null
}

const BASE_TIMESTAMP_SECONDS = 1_790_000_000

/** The real table of the voice calls, without the columns of other tables. */
function readVoiceCallsDdl(): string {
  return readFileSync(join(
    process.cwd(),
    '.drizzle/migrations/20261224231944_slow_whiplash/migration.sql',
  ), 'utf-8')
    .split('--> statement-breakpoint')
    .filter(statement => !statement.includes('ALTER TABLE'))
    .concat(
      'ALTER TABLE voice_calls ADD organization_id integer;',
      'ALTER TABLE voice_calls ADD key_owner_type text;',
    )
    .join('\n')
}

function toFlag(value: boolean): number {
  return value ? 1 : 0
}

/**
 * An in-memory SQLite DB with the `chats`, `messages`, `projects`,
 * `chat_shares`, `artifacts` and `voice_calls` columns that the chat context
 * loaders read, minus the foreign keys, so a spec can seed a chat without a
 * `users` row. Ids go through the `publicIdMockFactory` (`pub-<n>`), so the
 * spec that uses it must mock `~~/server/utils/custom-db-types` with that
 * factory.
 */
export function createChatContextTestDb(): ChatContextTestDb {
  const sqlite = new Database(':memory:')

  sqlite.exec(`
    CREATE TABLE organizations (
      id integer PRIMARY KEY,
      suspended_at integer,
      feature_rules text,
      site_feature_rules text
    );
    CREATE TABLE organization_members (
      id integer PRIMARY KEY,
      organization_id integer NOT NULL,
      user_id integer NOT NULL,
      role text NOT NULL DEFAULT 'member'
    );
    CREATE TABLE projects (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      user_id integer NOT NULL,
      organization_id integer,
      name text NOT NULL,
      audience text,
      everyone_role text
    );

    CREATE TABLE project_members (
      id integer PRIMARY KEY,
      project_id integer NOT NULL,
      organization_id integer NOT NULL,
      user_id integer NOT NULL,
      role text NOT NULL
    );

    CREATE TABLE chats (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      slug text NOT NULL UNIQUE,
      user_id integer NOT NULL,
      organization_id integer,
      title text DEFAULT '',
      project_id integer,
      memory_excluded integer,
      branched_from_share_slug text,
      pinned_at integer,
      activity_at integer NOT NULL,
      google_data_at integer
    );

    CREATE TABLE messages (
      id integer PRIMARY KEY AUTOINCREMENT,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      chat_id integer NOT NULL,
      role text NOT NULL,
      parts text NOT NULL DEFAULT '[]',
      tools text NOT NULL DEFAULT '[]',
      reasoning text NOT NULL DEFAULT 'off',
      usage text,
      voice_input text,
      read_aloud text,
      voice_call_id integer,
      public_id text UNIQUE
    );

    CREATE TABLE chat_shares (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      slug text,
      chat_id integer NOT NULL,
      revoked integer NOT NULL DEFAULT 0,
      expires_at integer,
      indexable integer NOT NULL DEFAULT 1,
      show_files integer NOT NULL DEFAULT 1,
      show_metadata integer NOT NULL DEFAULT 1,
      show_author_avatar integer NOT NULL DEFAULT 1,
      allow_branch integer NOT NULL DEFAULT 1,
      google_opt_in_at integer
    );

    CREATE TABLE artifacts (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      user_id integer NOT NULL,
      organization_id integer,
      origin_chat_id integer,
      origin_message_id text,
      kind text NOT NULL,
      title text NOT NULL,
      current_version integer NOT NULL,
      total_bytes integer NOT NULL,
      created_via text NOT NULL,
      takedown_at integer,
      takedown_reason text,
      legal_hold_until integer,
      google_derived_at integer,
      last_version integer
    );

    CREATE TABLE artifact_versions (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      artifact_id integer NOT NULL,
      version integer NOT NULL,
      r2_key text NOT NULL,
      sha256 text NOT NULL,
      size_bytes integer NOT NULL,
      created_by text NOT NULL,
      model_id text
    );
  `)

  sqlite.exec(readVoiceCallsDdl())

  const db = drizzle({ client: sqlite, relations }) as unknown as ReturnType<
    typeof import('~~/server/utils/db').useDb
  >

  function insertProject(input: {
    id: number
    userId: number
    name: string
  }): void {
    sqlite.prepare(
      'insert into projects (id, created_at, updated_at, user_id, name)'
      + ' values (?, ?, ?, ?, ?)',
    ).run(
      input.id,
      BASE_TIMESTAMP_SECONDS,
      BASE_TIMESTAMP_SECONDS,
      input.userId,
      input.name,
    )
  }

  function insertChat(input: {
    id: number
    userId: number
    slug: string
    title?: string | null
    projectId?: number | null
    memoryExcluded?: boolean | null
    pinnedAtSeconds?: number | null
  }): void {
    sqlite.prepare(
      'insert into chats (id, created_at, updated_at, slug, user_id, title,'
      + ' project_id, memory_excluded, pinned_at, activity_at)'
      + ' values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      input.id,
      BASE_TIMESTAMP_SECONDS,
      BASE_TIMESTAMP_SECONDS,
      input.slug,
      input.userId,
      input.title === undefined ? 'A chat' : input.title,
      input.projectId ?? null,
      input.memoryExcluded === undefined || input.memoryExcluded === null
        ? null
        : toFlag(input.memoryExcluded),
      input.pinnedAtSeconds ?? null,
      BASE_TIMESTAMP_SECONDS,
    )
  }

  function insertMessage(input: {
    id: number
    chatId: number
    publicId?: string | null
    role: 'user' | 'assistant'
    parts: unknown[]
    tools?: unknown[]
    usage?: Record<string, unknown> | null
    voiceInput?: Record<string, unknown>[] | null
    createdAtSeconds?: number
  }): void {
    const createdAtSeconds = input.createdAtSeconds
      ?? BASE_TIMESTAMP_SECONDS + input.id

    sqlite.prepare(
      'insert into messages (id, created_at, updated_at, chat_id, role,'
      + ' parts, tools, usage, voice_input, public_id)'
      + ' values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      input.id,
      createdAtSeconds,
      createdAtSeconds,
      input.chatId,
      input.role,
      JSON.stringify(input.parts),
      JSON.stringify(input.tools ?? []),
      input.usage ? JSON.stringify(input.usage) : null,
      input.voiceInput ? JSON.stringify(input.voiceInput) : null,
      input.publicId === undefined ? `message-${input.id}` : input.publicId,
    )
  }

  function insertShare(input: {
    id: number
    chatId: number
    slug: string
    revoked?: boolean
    expiresAtSeconds?: number | null
    showFiles?: boolean
    showMetadata?: boolean
    allowBranch?: boolean
  }): void {
    sqlite.prepare(
      'insert into chat_shares (id, created_at, updated_at, slug, chat_id,'
      + ' revoked, expires_at, show_files, show_metadata, allow_branch)'
      + ' values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      input.id,
      BASE_TIMESTAMP_SECONDS,
      BASE_TIMESTAMP_SECONDS,
      input.slug,
      input.chatId,
      toFlag(input.revoked ?? false),
      input.expiresAtSeconds ?? null,
      toFlag(input.showFiles ?? true),
      toFlag(input.showMetadata ?? true),
      toFlag(input.allowBranch ?? true),
    )
  }

  function insertArtifact(input: ChatContextTestArtifact): void {
    sqlite.prepare(
      'insert into artifacts (id, created_at, updated_at, user_id, kind,'
      + ' title, current_version, total_bytes, created_via, takedown_at)'
      + ' values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      input.id,
      BASE_TIMESTAMP_SECONDS,
      BASE_TIMESTAMP_SECONDS,
      input.userId,
      input.kind ?? 'html',
      input.title,
      input.currentVersion,
      100,
      'chat',
      input.takedownAtSeconds ?? null,
    )

    for (let version = 1; version <= input.currentVersion; version++) {
      if (input.deletedVersions?.includes(version)) {
        continue
      }

      sqlite.prepare(
        'insert into artifact_versions (created_at, artifact_id, version,'
        + ' r2_key, sha256, size_bytes, created_by)'
        + ' values (?, ?, ?, ?, ?, ?, ?)',
      ).run(
        BASE_TIMESTAMP_SECONDS,
        input.id,
        version,
        `artifacts/${input.id}/v${version}`,
        'hash',
        100,
        'model',
      )
    }
  }

  function insertVoiceCall(
    input: Parameters<ChatContextTestDb['insertVoiceCall']>[0],
  ) {
    const startedAt = input.startedAtSeconds ?? BASE_TIMESTAMP_SECONDS

    sqlite.prepare(
      'insert into voice_calls (created_at, updated_at, user_id, chat_id,'
      + ' provider, model, voice, started_at, ended_at, active_seconds,'
      + ' standby_seconds, cost)'
      + ' values (?, ?, ?, ?, \'openai\', \'gpt-live-1.2\', \'gleam\','
      + ' ?, ?, ?, ?, ?)',
    ).run(
      startedAt,
      startedAt,
      input.userId,
      input.chatId,
      startedAt,
      startedAt + 1,
      input.activeSeconds,
      input.standbySeconds ?? 0,
      input.cost,
    )
  }

  return {
    insertVoiceCall,
    sqlite,
    db,
    insertProject,
    insertChat,
    insertMessage,
    insertShare,
    insertArtifact,
    close: () => {
      sqlite.close()
    },
  }
}
