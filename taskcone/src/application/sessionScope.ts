import type { TaskForest } from "../domain/model.ts"

export interface SessionParentInfo {
  parentID?: string | null
}

export interface SessionScope {
  rootId: string
  isSubagent: boolean
  /** Session ids from this session's parent up to its root, nearest first. */
  ancestors?: string[]
}

export type SessionInfoLookup = (
  sessionId: string,
) => Promise<SessionParentInfo | null | undefined> | SessionParentInfo | null | undefined

export type SessionScopeLookup = (sessionId: string | null | undefined) => SessionScope | null

export type OwnershipKind =
  | "this"
  | "this-subagent"
  | "other"
  | "other-subagent"
  | "shared"

export function fallbackScopeLookup(sessionId: string | null | undefined): SessionScope | null {
  if (typeof sessionId !== "string" || sessionId.length === 0) return null
  return { rootId: sessionId, isSubagent: false, ancestors: [] }
}

async function safeGetSession(
  getSession: SessionInfoLookup,
  sessionId: string,
): Promise<SessionParentInfo | null | undefined> {
  try {
    return await getSession(sessionId)
  } catch {
    return null
  }
}

export function createSessionScopeResolver(getSession: SessionInfoLookup) {
  const cache = new Map<string, SessionScope>()

  async function resolve(sessionId: string): Promise<SessionScope> {
    const cached = cache.get(sessionId)
    if (cached) return cached

    const chain = [sessionId]
    const seen = new Set<string>([sessionId])
    let currentId = sessionId
    let info = await safeGetSession(getSession, sessionId)
    let unresolvedTerminalId: string | null = null

    while (info) {
      const parentId =
        typeof info.parentID === "string" && info.parentID.length > 0 ? info.parentID : null
      if (!parentId) break
      if (seen.has(parentId)) break

      chain.push(parentId)
      seen.add(parentId)
      const parentInfo = await safeGetSession(getSession, parentId)
      if (!parentInfo) {
        unresolvedTerminalId = parentId
        break
      }
      currentId = parentId
      info = parentInfo
    }

    const rootId = chain[chain.length - 1] || sessionId
    const cacheEnd = unresolvedTerminalId === null ? chain.length : chain.length - 1
    for (let index = 0; index < cacheEnd; index += 1) {
      const id = chain[index]
      cache.set(id, {
        rootId,
        isSubagent: id !== rootId,
        ancestors: chain.slice(index + 1),
      })
    }
    return (
      cache.get(sessionId) ?? {
        rootId: currentId || sessionId,
        isSubagent: sessionId !== rootId,
        ancestors: chain.slice(1),
      }
    )
  }

  async function lookup(
    forest: TaskForest,
    sessionId?: string | null,
  ): Promise<SessionScopeLookup> {
    const ids = new Set<string>()
    if (typeof sessionId === "string" && sessionId.length > 0) ids.add(sessionId)
    for (const task of Object.values(forest.tasks)) {
      if (typeof task.sessionId === "string" && task.sessionId.length > 0) {
        ids.add(task.sessionId)
      }
    }
    for (const id of ids) await resolve(id)

    return (id) => {
      if (typeof id !== "string" || id.length === 0) return null
      const cached = cache.get(id)
      return cached ? { ...cached } : { rootId: id, isSubagent: false, ancestors: [] }
    }
  }

  return { resolve, lookup }
}

export function ownershipKind(
  callerId: string | null | undefined,
  ownerId: string | null | undefined,
  scopeOf: SessionScopeLookup,
): OwnershipKind | null {
  if (typeof callerId !== "string" || callerId.length === 0) return null
  if (typeof ownerId !== "string" || ownerId.length === 0) return "shared"

  const callerScope = scopeOf(callerId)
  const ownerScope = scopeOf(ownerId)
  const subagent = ownerScope !== null && ownerScope.isSubagent
  if (!callerScope || !ownerScope) return subagent ? "other-subagent" : "other"

  const sameRoot = callerScope.rootId === ownerScope.rootId
  if (sameRoot) {
    const exact = callerId === ownerId
    const ownerDescendsFromCaller =
      exact || (ownerScope.ancestors ?? []).includes(callerId)
    const sameFamily = exact || !callerScope.isSubagent || ownerDescendsFromCaller
    if (sameFamily) return exact ? "this" : "this-subagent"
  }
  return subagent ? "other-subagent" : "other"
}
