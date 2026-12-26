"use strict"

const { STATUSES } = require("./statuses.js")

function isOpen(status) {
  return status === "pending" || status === "in_progress"
}

function pathTo(forest, id) {
  const path = []
  const seen = new Set()
  let current = id
  while (current !== null && current !== undefined && !seen.has(current)) {
    const task = forest.tasks[current]
    if (!task) break
    path.unshift(current)
    seen.add(current)
    current = task.parentId
  }
  return path
}

function matchesQuery(task, query) {
  return (
    task.title.toLowerCase().includes(query) ||
    task.id.toLowerCase().includes(query) ||
    (task.spec ? task.spec.toLowerCase().includes(query) : false)
  )
}

function hiddenSetFor(hiddenStatuses) {
  const result = new Set()
  if (!hiddenStatuses) return result
  const values =
    hiddenStatuses instanceof Set
      ? hiddenStatuses
      : Array.isArray(hiddenStatuses)
        ? hiddenStatuses
        : []
  for (const status of values) {
    if (STATUSES.includes(status)) result.add(status)
  }
  return result
}

function focusRootIdFor(forest, archived, pathRoot) {
  if (pathRoot !== undefined && pathRoot !== null && !archived.has(pathRoot) && forest.tasks[pathRoot]) {
    return pathRoot
  }
  const nonArchivedRoots = forest.rootIds.filter((id) => !archived.has(id) && forest.tasks[id])
  return nonArchivedRoots.length === 1 ? nonArchivedRoots[0] : null
}

function sessionCurrentId(forest, sessionId) {
  if (typeof sessionId === "string" && sessionId.length > 0) {
    if (!forest.currentBySession) {
      return forest.currentTaskId && forest.tasks[forest.currentTaskId]
        ? forest.currentTaskId
        : null
    }
    const id = forest.currentBySession[sessionId]
    return id && forest.tasks[id] ? id : null
  }
  return forest.currentTaskId && forest.tasks[forest.currentTaskId] ? forest.currentTaskId : null
}

function lookupSession(getSession, sessionId) {
  if (typeof getSession !== "function") return null
  try {
    return getSession(sessionId)
  } catch {
    return null
  }
}

function resolveSessionLineage(sessionId, getSession) {
  if (typeof sessionId !== "string" || sessionId.length === 0) return null
  if (typeof getSession !== "function") {
    return { sessionId, rootId: sessionId, isSubagent: false, ancestors: [] }
  }
  let current = lookupSession(getSession, sessionId)
  if (!current) return { sessionId, rootId: sessionId, isSubagent: false, ancestors: [] }

  const chain = [sessionId]
  const seen = new Set()
  let currentId = current.id || sessionId
  let isSubagent = false
  while (
    current &&
    typeof current.parentId === "string" &&
    current.parentId.length > 0 &&
    !seen.has(currentId)
  ) {
    seen.add(currentId)
    isSubagent = true
    const parentId = current.parentId
    const parent = lookupSession(getSession, parentId)
    const nextId = (parent && parent.id) || parentId
    if (!seen.has(nextId) && !chain.includes(nextId)) chain.push(nextId)
    if (!parent) {
      currentId = parentId
      current = null
      break
    }
    currentId = nextId
    current = parent
  }

  const rootId = currentId || sessionId
  return {
    sessionId,
    rootId,
    isSubagent,
    ancestors: chain.slice(1),
  }
}

function resolveSessionScope(sessionId, getSession) {
  const lineage = resolveSessionLineage(sessionId, getSession)
  if (!lineage) return null
  return {
    sessionId: lineage.sessionId,
    rootId: lineage.rootId,
    isSubagent: lineage.isSubagent,
  }
}

function sessionOwnerBadge(taskSessionId, panelSessionId, getSession) {
  if (typeof taskSessionId !== "string" || taskSessionId.length === 0) {
    return {
      label: "shared",
      symbol: "–",
      kind: "shared",
      subagent: false,
      help: "shared — shared task without a session owner",
      color: "text-weaker",
    }
  }

  const taskLineage = resolveSessionLineage(taskSessionId, getSession)
  const panelLineage = resolveSessionLineage(panelSessionId, getSession)
  const sameRoot =
    panelLineage !== null && taskLineage !== null && taskLineage.rootId === panelLineage.rootId
  const sameSession = panelLineage !== null && taskSessionId === panelSessionId
  const ownerDescendsFromPanel =
    panelLineage !== null &&
    taskLineage !== null &&
    taskLineage.ancestors.includes(panelSessionId)
  const same =
    sameRoot &&
    (sameSession ||
      ownerDescendsFromPanel ||
      (panelLineage !== null && !panelLineage.isSubagent))
  const subagent = same ? !sameSession : Boolean(taskLineage && taskLineage.isSubagent)
  const label = same
    ? subagent
      ? "this(subagent)"
      : "this"
    : subagent
      ? "other(subagent)"
      : "other"
  const symbol = same ? (subagent ? "◆" : "■") : subagent ? "◇" : "□"
  const meaning = same
    ? subagent
      ? "task of a subagent of this session"
      : "task of this session"
    : subagent
      ? "task of a subagent of another session"
      : "task of another session"
  return {
    label,
    symbol,
    kind: same ? "this" : "other",
    subagent,
    help: `${label} — ${meaning}`,
    color: same ? "text-weaker" : "status-warning",
  }
}

function selectedIdFor(forest, selectedId, currentId) {
  if (selectedId && forest.tasks[selectedId]) return selectedId
  if (currentId && forest.tasks[currentId]) return currentId
  return null
}

function visibleSelectedId(forest, candidateId, hidden) {
  let current = candidateId
  const seen = new Set()
  while (current !== null && current !== undefined && !seen.has(current)) {
    const task = forest.tasks[current]
    if (!task) return null
    if (!hidden.has(task.status)) return current
    seen.add(current)
    current = task.parentId
  }
  return null
}

function resolveSelectedId(forest, candidateId, hiddenStatuses) {
  return visibleSelectedId(forest, candidateId, hiddenSetFor(hiddenStatuses))
}

function buildVisibleForest(forest, hidden) {
  const archivedOriginal = new Set(forest.archivedRootIds)
  const visibleCache = new Map()

  const isVisible = (id) => {
    const task = forest.tasks[id]
    return task !== undefined && !hidden.has(task.status)
  }

  const visibleChildren = (id) => {
    if (visibleCache.has(id)) return visibleCache.get(id)
    const result = []
    const task = forest.tasks[id]
    if (task) {
      const collect = (parentId) => {
        const parent = forest.tasks[parentId]
        if (!parent) return
        for (const childId of parent.childIds) {
          const child = forest.tasks[childId]
          if (!child) continue
          if (isVisible(childId)) result.push(childId)
          else collect(childId)
        }
      }
      collect(id)
    }
    visibleCache.set(id, result)
    return result
  }

  const topVisibleIds = (originalRootId) => {
    const result = []
    const root = forest.tasks[originalRootId]
    if (!root) return result
    if (isVisible(originalRootId)) {
      result.push(originalRootId)
      return result
    }
    const collect = (hiddenId) => {
      const task = forest.tasks[hiddenId]
      if (!task) return
      for (const childId of task.childIds) {
        const child = forest.tasks[childId]
        if (!child) continue
        if (isVisible(childId)) result.push(childId)
        else collect(childId)
      }
    }
    collect(originalRootId)
    return result
  }

  const topByRoot = new Map()
  const visibleRoots = []
  for (const rootId of forest.rootIds) {
    if (!forest.tasks[rootId]) continue
    const top = topVisibleIds(rootId)
    topByRoot.set(rootId, top)
    for (const id of top) {
      visibleRoots.push({ id, originalRootId: rootId, archived: archivedOriginal.has(rootId) })
    }
  }

  let visibleTaskCount = 0
  for (const id of Object.keys(forest.tasks)) {
    if (isVisible(id)) visibleTaskCount += 1
  }

  return { isVisible, visibleChildren, topByRoot, visibleRoots, visibleTaskCount }
}

function summarize(forest, id, visibleChildren, openCountOf) {
  const task = forest.tasks[id]
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    openCount: openCountOf(id),
    hasChildren: visibleChildren(id).length > 0,
  }
}

function planReveal(forest, id, currentTaskId) {
  if (!id || !forest.tasks[id]) return null
  const archived = new Set(forest.archivedRootIds)
  const path = pathTo(forest, id).filter((taskId) => forest.tasks[taskId])
  if (path.length === 0) return null
  const rootId = path[0]
  const currentId = currentTaskId === undefined ? sessionCurrentId(forest) : currentTaskId
  const currentPath = currentId ? pathTo(forest, currentId) : []
  const focusRootId = focusRootIdFor(forest, archived, currentPath[0] ?? null)
  const isArchived = archived.has(rootId)
  const section = isArchived ? "showArchive" : rootId === focusRootId ? null : "showOthers"
  return {
    id,
    path,
    rootId,
    archived: isArchived,
    ancestorIds: path.slice(0, -1),
    section,
  }
}

function planSubtaskParent(forest, selectedId) {
  if (!selectedId || !forest.tasks[selectedId]) return { parentId: null }
  const plan = planReveal(forest, selectedId)
  if (plan && plan.archived) return { parentId: null, error: "archived" }
  if (!isOpen(forest.tasks[selectedId].status)) return { parentId: null, error: "parent_closed" }
  return { parentId: selectedId }
}

function buildView(forest, options = {}) {
  const hidden = hiddenSetFor(options.hiddenStatuses)
  const archived = new Set(forest.archivedRootIds)
  const currentId =
    options.currentTaskId !== undefined
      ? options.currentTaskId
      : sessionCurrentId(forest, options.sessionId)
  const rawSelectedId = selectedIdFor(forest, options.selectedId, currentId)
  const selectedId = visibleSelectedId(forest, rawSelectedId, hidden)

  const path = currentId
    ? pathTo(forest, currentId)
        .map((id) => forest.tasks[id])
        .filter((task) => task !== undefined)
        .map((task) => ({ id: task.id, title: task.title, status: task.status }))
    : []

  const focusRootId = focusRootIdFor(forest, archived, path[0] && path[0].id)
  const visible = buildVisibleForest(forest, hidden)
  const focusTopIds = focusRootId !== null ? visible.topByRoot.get(focusRootId) || [] : []
  const focusRoots = new Set(focusRootId !== null ? [focusRootId] : [])
  const otherVisibleRoots = visible.visibleRoots.filter(
    (root) => !root.archived && !focusRoots.has(root.originalRootId),
  )
  const archiveVisibleRoots = visible.visibleRoots.filter((root) => root.archived)

  const openCounts = new Map()
  const openCountOf = (id) => {
    if (openCounts.has(id)) return openCounts.get(id)
    const task = forest.tasks[id]
    if (!task) return 0
    let count = isOpen(task.status) ? 1 : 0
    for (const childId of visible.visibleChildren(id)) count += openCountOf(childId)
    openCounts.set(id, count)
    return count
  }

  const collectRows = (rootId, isArchived, defaultExpanded, rows) => {
    const walk = (id, depth, expandByDefault) => {
      const task = forest.tasks[id]
      if (!task) return
      const kids = visible.visibleChildren(id)
      const children = kids.length > 0
      const expanded = children
        ? options.expanded && options.expanded.has(id)
          ? options.expanded.get(id)
          : expandByDefault
        : false
      rows.push({
        id,
        title: task.title,
        status: task.status,
        depth,
        current: currentId === id,
        selected: id === selectedId,
        archived: isArchived,
        hasChildren: children,
        expanded,
        spec: task.spec === undefined ? null : task.spec,
        sessionId: task.sessionId === undefined ? null : task.sessionId,
        context: false,
      })
      if (!expanded) return
      for (const childId of kids) walk(childId, depth + 1, true)
    }
    walk(rootId, 0, defaultExpanded)
  }

  const focusRows = []
  for (const rootId of focusTopIds) collectRows(rootId, false, true, focusRows)

  const otherRows = []
  if (options.showOthers) {
    for (const root of otherVisibleRoots) collectRows(root.id, false, false, otherRows)
  }

  const archiveRows = []
  if (options.showArchive) {
    for (const root of archiveVisibleRoots) collectRows(root.id, true, false, archiveRows)
  }

  const query = typeof options.search === "string" ? options.search.trim().toLowerCase() : ""
  const searchRows = []
  if (query) {
    const branchMatches = new Map()
    const visiting = new Set()
    const scan = (id) => {
      if (branchMatches.has(id)) return branchMatches.get(id)
      if (visiting.has(id)) return false
      const task = forest.tasks[id]
      if (!task) return false
      visiting.add(id)
      let matched = matchesQuery(task, query)
      for (const childId of visible.visibleChildren(id)) {
        if (scan(childId)) matched = true
      }
      visiting.delete(id)
      branchMatches.set(id, matched)
      return matched
    }
    for (const root of visible.visibleRoots) scan(root.id)

    const collect = (id, depth, isArchived) => {
      if (!branchMatches.get(id)) return
      const task = forest.tasks[id]
      if (!task) return
      searchRows.push({
        id,
        title: task.title,
        status: task.status,
        depth,
        current: currentId === id,
        selected: id === selectedId,
        archived: isArchived,
        hasChildren: false,
        expanded: false,
        spec: task.spec === undefined ? null : task.spec,
        sessionId: task.sessionId === undefined ? null : task.sessionId,
        context: !matchesQuery(task, query),
      })
      for (const childId of visible.visibleChildren(id)) collect(childId, depth + 1, isArchived)
    }
    for (const root of visible.visibleRoots) collect(root.id, 0, root.archived)
  }

  return {
    path,
    focusRootId,
    selectedId,
    focusRows,
    otherRoots: otherVisibleRoots.map((root) =>
      summarize(forest, root.id, visible.visibleChildren, openCountOf),
    ),
    archiveRoots: archiveVisibleRoots.map((root) =>
      summarize(forest, root.id, visible.visibleChildren, openCountOf),
    ),
    otherRows,
    archiveRows,
    searchRows,
    visibleTaskCount: visible.visibleTaskCount,
  }
}

module.exports = {
  buildView,
  planReveal,
  planSubtaskParent,
  resolveSelectedId,
  resolveSessionLineage,
  resolveSessionScope,
  sessionCurrentId,
  sessionOwnerBadge,
}
