import type { TaskForest } from "../domain/model.ts"

export interface SessionParentInfo {
  parentID?: string | null
}

export interface SessionScope {
  rootId: string
  isSubagent: boolean
}

export type SessionInfoLookup = (
  sessionId: string,
) => Promise<SessionParentInfo | null | undefined> | SessionParentInfo | null | undefined

export type SessionScopeLookup = (sessionId: string | null | undefined) => SessionScope | null

export function fallbackScopeLookup(sessionId: string | null | undefined): SessionScope | null {
  if (typeof sessionId !== "string" || sessionId.length === 0) return null
  return { rootId: sessionId, isSubagent: false }
}

export function createSessionScopeResolver(getSession: SessionInfoLookup) {
  const cache = new Map<string, SessionScope>()

  async function resolve(sessionId: string): Promise<SessionScope> {
    const cached = cache.get(sessionId)
    if (cached) return cached

    const chain: string[] = []
    const seen = new Set<string>()
    let current = sessionId
    let rootId: string | null = null

    while (!seen.has(current)) {
      seen.add(current)
      chain.push(current)

      let info: SessionParentInfo | null | undefined
      try {
        info = await getSession(current)
      } catch {
        info = null
      }
      if (!info) {
        rootId = current
        break
      }

      const parentId =
        typeof info.parentID === "string" && info.parentID.length > 0 ? info.parentID : null
      if (!parentId) {
        rootId = current
        break
      }
      current = parentId
    }

    if (rootId === null) rootId = current
    for (const id of chain) {
      cache.set(id, { rootId, isSubagent: id !== rootId })
    }
    return cache.get(sessionId) ?? { rootId, isSubagent: sessionId !== rootId }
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
      return cached ? { ...cached } : { rootId: id, isSubagent: false }
    }
  }

  return { resolve, lookup }
}
