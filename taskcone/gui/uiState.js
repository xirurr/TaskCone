"use strict"

const { STATUSES } = require("./statuses.js")

function defaultDirectoryState() {
  return { expanded: {}, showOthers: false, showArchive: false, hiddenStatuses: [] }
}

function normalizeHiddenStatuses(value) {
  if (!Array.isArray(value)) return []
  const selected = new Set(value)
  return STATUSES.filter((status) => selected.has(status))
}

function normalizeStore(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const result = {}
  for (const [directory, raw] of Object.entries(value)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue
    const expanded = {}
    if (raw.expanded && typeof raw.expanded === "object" && !Array.isArray(raw.expanded)) {
      for (const [id, flag] of Object.entries(raw.expanded)) {
        if (typeof flag === "boolean") expanded[id] = flag
      }
    }
    result[directory] = {
      expanded,
      showOthers: raw.showOthers === true,
      showArchive: raw.showArchive === true,
      hiddenStatuses: normalizeHiddenStatuses(raw.hiddenStatuses),
    }
  }
  return result
}

function getDirectoryState(store, directory) {
  const normalized = normalizeStore(store)
  const raw = normalized[directory] || defaultDirectoryState()
  return {
    expanded: new Map(Object.entries(raw.expanded)),
    showOthers: raw.showOthers,
    showArchive: raw.showArchive,
    hiddenStatuses: new Set(raw.hiddenStatuses),
  }
}

function setExpanded(store, directory, id, value) {
  const all = normalizeStore(store)
  const current = all[directory] || defaultDirectoryState()
  return {
    ...all,
    [directory]: {
      ...current,
      expanded: { ...current.expanded, [id]: value === true },
    },
  }
}

function revealInStore(store, directory, plan) {
  const all = normalizeStore(store)
  const current = all[directory] || defaultDirectoryState()
  const expanded = { ...current.expanded }
  for (const id of plan && Array.isArray(plan.ancestorIds) ? plan.ancestorIds : []) {
    expanded[id] = true
  }
  const section = plan && plan.section
  return {
    ...all,
    [directory]: {
      expanded,
      showOthers: current.showOthers || section === "showOthers",
      showArchive: current.showArchive || section === "showArchive",
      hiddenStatuses: current.hiddenStatuses,
    },
  }
}

function toggleSection(store, directory, section) {
  if (section !== "showOthers" && section !== "showArchive") {
    throw new Error("unknown_section")
  }
  const all = normalizeStore(store)
  const current = all[directory] || defaultDirectoryState()
  return {
    ...all,
    [directory]: {
      ...current,
      [section]: !current[section],
    },
  }
}

function setStatusHidden(store, directory, status, hidden) {
  if (!STATUSES.includes(status)) throw new Error("unknown_status")
  const all = normalizeStore(store)
  const current = all[directory] || defaultDirectoryState()
  const selected = new Set(current.hiddenStatuses)
  if (hidden === true) selected.add(status)
  else selected.delete(status)
  return {
    ...all,
    [directory]: {
      ...current,
      hiddenStatuses: STATUSES.filter((item) => selected.has(item)),
    },
  }
}

function clearHiddenStatuses(store, directory) {
  const all = normalizeStore(store)
  const current = all[directory] || defaultDirectoryState()
  return {
    ...all,
    [directory]: {
      ...current,
      hiddenStatuses: [],
    },
  }
}

module.exports = {
  clearHiddenStatuses,
  getDirectoryState,
  normalizeStore,
  revealInStore,
  setExpanded,
  setStatusHidden,
  toggleSection,
}
