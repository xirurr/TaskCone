"use strict"

const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const {
  buildView,
  planReveal,
  planSubtaskParent,
  resolveSelectedId,
  sessionCurrentId,
} = require("./viewModel.js")
const { STATUSES, STATUS_LABELS } = require("./statuses.js")
const { parseTaskLink } = require("./taskLink.js")
const { splitMarkdownSections } = require("./markdownSections.js")
const {
  fileUrlToPath,
  findAnchorLine,
  isHttpUrl,
  isMarkdownSpec,
  splitSpecAnchor,
} = require("./specLink.js")
const {
  clearHiddenStatuses,
  getDirectoryState,
  revealInStore,
  setExpanded,
  setStatusHidden,
  toggleSection,
} = require("./uiState.js")

const EMPTY_FOREST = Object.freeze({
  version: 1,
  nextId: 1,
  rootIds: [],
  tasks: {},
  currentTaskId: null,
  currentBySession: {},
  archivedRootIds: [],
})

const STATUS_ICON = {
  pending: "○",
  in_progress: "●",
  done: "✓",
  cancelled: "✕",
}

const STATUS_COLOR = {
  pending: "text-weaker",
  in_progress: "status-warning",
  done: "status-success",
  cancelled: "status-danger",
}

// `spec-preview` uses the `large` dialog (max body height 534). A footer taller
// than the viewport lets the final section scroll to the top and gives the
// two-phase scroll (bottom -> anchored section) room below the last row.
const SPEC_PREVIEW_FOOTER_HEIGHT = 540

module.exports = plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Layout = ctx.GetService("Layout")
  const Sessions = ctx.GetService("Sessions")
  const Workspace = ctx.GetService("Workspace")
  const System = ctx.GetService("System")
  const Links = ctx.GetService("Links")
  const Store = ctx.GetService("Store")
  const Dialog = ctx.GetService("Dialog")

  const changed = ctx.CreateSignal()
  const previewChanged = ctx.CreateSignal()
  const titleEditor = ctx.CreateEditor("")
  const searchEditor = ctx.CreateEditor("")
  const editTitleEditor = ctx.CreateEditor("")
  const editSpecEditor = ctx.CreateEditor("")
  const uiStore = Store.Value("ui-state", {})

  const forests = new Map()
  const errors = new Map()
  const loaded = new Set()
  const loading = new Set()
  const editingByDirectory = new Map()
  const selectedByDirectory = new Map()
  const scrollRequestByDirectory = new Map()
  const filterOpenByDirectory = new Set()
  const pendingFocusByDirectory = new Map()
  const directoryBySession = new Map()
  const sessionByDirectory = new Map()
  const specPreview = {
    attempt: 0,
    sessionId: "",
    workspacePath: "",
    anchor: null,
    line: null,
    sections: [],
    targetIndex: null,
    scrollPhase: "done",
  }
  let lastSearchActive = false

  function directoryState(directory) {
    return getDirectoryState(uiStore.Get(), directory)
  }

  function editorsVersion() {
    return `${searchEditor.Version()}:${titleEditor.Version()}:${editTitleEditor.Version()}:${editSpecEditor.Version()}`
  }

  function persistExpanded(directory, id, value) {
    uiStore.Set(setExpanded(uiStore.Get(), directory, id, value))
    changed.Fire()
  }

  function persistSection(directory, section) {
    uiStore.Set(toggleSection(uiStore.Get(), directory, section))
    changed.Fire()
  }

  function persistHiddenStatus(directory, status, hidden) {
    uiStore.Set(setStatusHidden(uiStore.Get(), directory, status, hidden))
    changed.Fire()
  }

  function clearFilter(directory) {
    uiStore.Set(clearHiddenStatuses(uiStore.Get(), directory))
    changed.Fire()
  }

  function toggleFilterPanel(directory) {
    if (filterOpenByDirectory.has(directory)) filterOpenByDirectory.delete(directory)
    else filterOpenByDirectory.add(directory)
    changed.Fire()
  }

  function effectiveSelectedId(directory, forest, sessionId) {
    let candidate = null
    const explicit = selectedByDirectory.get(directory)
    if (explicit && forest && forest.tasks[explicit]) candidate = explicit
    else if (forest) {
      const currentId = sessionCurrentId(forest, sessionId ?? sessionByDirectory.get(directory))
      if (currentId) candidate = currentId
    }
    if (!candidate) return null
    return resolveSelectedId(forest, candidate, directoryState(directory).hiddenStatuses)
  }

  function selectTask(directory, id) {
    if (selectedByDirectory.get(directory) === id) return
    selectedByDirectory.set(directory, id)
    changed.Fire()
  }

  function revealSelection(directory, sessionId) {
    const forest = forests.get(directory)
    if (!forest) return
    const resolvedSession = sessionId ?? sessionByDirectory.get(directory)
    const id = effectiveSelectedId(directory, forest, resolvedSession)
    if (!id) return
    const plan = planReveal(forest, id, sessionCurrentId(forest, resolvedSession))
    if (!plan) return
    uiStore.Set(revealInStore(uiStore.Get(), directory, plan))
    scrollRequestByDirectory.set(directory, { id })
  }

  function showTaskPathStatuses(directory, forest, id, sessionId) {
    const resolvedSession = sessionId ?? sessionByDirectory.get(directory)
    const plan = planReveal(forest, id, sessionCurrentId(forest, resolvedSession))
    const path = plan ? plan.path : [id]
    let store = uiStore.Get()
    let updated = false
    for (const taskId of path) {
      const task = forest.tasks[taskId]
      if (!task) continue
      if (getDirectoryState(store, directory).hiddenStatuses.has(task.status)) {
        store = setStatusHidden(store, directory, task.status, false)
        updated = true
      }
    }
    if (updated) uiStore.Set(store)
  }

  function openPanelForSession(sessionId) {
    Layout.OpenPanel("main", sessionId ? { sessionId } : undefined)
  }

  function focusTask(directory, id, sessionId) {
    if (!directory || !id) return
    if (sessionId) {
      directoryBySession.set(sessionId, directory)
      sessionByDirectory.set(directory, sessionId)
    }
    if (searchEditor.Text().trim().length > 0) searchEditor.SetText("")
    const forest = forests.get(directory)
    if (!forest) {
      pendingFocusByDirectory.set(directory, { id, sessionId })
      ensureLoaded(directory)
      changed.Fire()
      openPanelForSession(sessionId)
      return
    }
    if (!forest.tasks[id]) {
      openPanelForSession(sessionId)
      return
    }
    showTaskPathStatuses(directory, forest, id, sessionId)
    selectedByDirectory.set(directory, id)
    revealSelection(directory, sessionId)
    changed.Fire()
    openPanelForSession(sessionId)
  }

  function directoryForLink(link) {
    if (link && link.sessionId) {
      const session = Sessions.Get(link.sessionId)
      if (session && session.directory) return session.directory
      const known = directoryBySession.get(link.sessionId)
      if (known) return known
    }
    const routed = Sessions.Routed()
    if (routed && routed.directory) return routed.directory
    if (directoryBySession.size === 1) return directoryBySession.values().next().value
    if (forests.size === 1) return forests.keys().next().value
    return null
  }

  function openTaskLink(link) {
    const id = parseTaskLink(link && link.href)
    if (!id) return
    const directory = directoryForLink(link)
    if (!directory) return
    const sessionId = link.sessionId || (Sessions.Routed() && Sessions.Routed().id) || undefined
    focusTask(directory, id, sessionId)
  }

  function parseErrorJson(res) {
    if (res && res.json && typeof res.json === "object") return res.json
    if (res && typeof res.text === "string" && res.text.trim().startsWith("{")) {
      try {
        const parsed = JSON.parse(res.text)
        if (parsed && typeof parsed === "object") return parsed
      } catch {
        // Fall through to the raw response text.
      }
    }
    return null
  }

  function describeError(res) {
    const json = parseErrorJson(res)
    if (json) {
      if (typeof json.message === "string" && json.message) return json.message
      if (typeof json.error === "string" && json.error) return json.error
      if (json.error && typeof json.error === "object" && typeof json.error.message === "string") {
        return json.error.message
      }
    }
    return (res && (res.error || res.text)) || `Request failed (${res && res.status})`
  }

  async function reload(directory) {
    try {
      const res = await Server.RpcAsync("taskcone", "list", { directory })
      if (res.ok) {
        const payload = res.json && res.json.output !== undefined ? res.json.output : res.json
        if (payload && typeof payload === "object" && Array.isArray(payload.rootIds)) {
          forests.set(directory, payload)
          errors.delete(directory)
          const selected = selectedByDirectory.get(directory)
          if (selected && !payload.tasks[selected]) selectedByDirectory.delete(directory)
          const pending = pendingFocusByDirectory.get(directory)
          if (pending) {
            pendingFocusByDirectory.delete(directory)
            if (payload.tasks[pending.id]) {
              showTaskPathStatuses(directory, payload, pending.id, pending.sessionId)
              selectedByDirectory.set(directory, pending.id)
              revealSelection(directory, pending.sessionId)
            }
          }
        } else {
          errors.set(directory, "Invalid tasks response")
        }
      } else {
        errors.set(directory, describeError(res))
      }
    } catch (error) {
      errors.set(directory, String((error && error.message) || error))
    }
    loaded.add(directory)
    changed.Fire()
  }

  function ensureLoaded(directory) {
    if (!directory || loaded.has(directory) || loading.has(directory)) return
    loading.add(directory)
    task.spawn(async () => {
      try {
        await reload(directory)
      } finally {
        loading.delete(directory)
      }
    })
  }

  async function refreshAll() {
    const directories = new Set([...loaded, ...forests.keys()])
    for (const directory of directories) await reload(directory)
  }

  async function call(method, directory, input, sessionId) {
    try {
      const payload = { ...input, directory }
      if (sessionId) payload.sessionId = sessionId
      const res = await Server.RpcAsync("taskcone", method, payload)
      if (!res.ok) {
        errors.set(directory, describeError(res))
        changed.Fire()
        return false
      }
      errors.delete(directory)
      await reload(directory)
      return true
    } catch (error) {
      errors.set(directory, String((error && error.message) || error))
      changed.Fire()
      return false
    }
  }

  async function anchorLine(workspacePath, anchor) {
    if (!anchor) return null
    try {
      const read = await Workspace.ReadFileAsync(workspacePath)
      if (!read || typeof read.text !== "string") return null
      return findAnchorLine(read.text, anchor)
    } catch {
      return null
    }
  }

  function openPreviewSource() {
    if (!specPreview.sessionId || !specPreview.workspacePath) return
    const sessionId = specPreview.sessionId
    const workspacePath = specPreview.workspacePath
    const line = specPreview.line
    Dialog.Close()
    if (line !== null) {
      Workspace.OpenFile(sessionId, workspacePath, { startLine: line })
    } else {
      Workspace.OpenFile(sessionId, workspacePath)
    }
  }

  async function openMarkdownPreview(sessionId, workspacePath, anchor, attempt) {
    let read
    try {
      read = await Workspace.ReadFileAsync(workspacePath)
    } catch {
      return false
    }
    if (attempt !== specPreview.attempt) return true
    if (!read || typeof read.text !== "string") return false
    const line = anchor ? findAnchorLine(read.text, anchor) : null
    const split = splitMarkdownSections(read.text, line)
    specPreview.sessionId = sessionId
    specPreview.workspacePath = workspacePath
    specPreview.anchor = anchor || null
    specPreview.line = line
    specPreview.sections = split.sections
    specPreview.targetIndex = split.targetIndex
    specPreview.scrollPhase = split.targetIndex !== null && split.targetIndex > 0 ? "bottom" : "done"
    previewChanged.Fire()
    Dialog.Open("spec-preview", { path: workspacePath })
    return true
  }

  async function openWorkspaceSpec(sessionId, workspacePath, anchor) {
    const attempt = ++specPreview.attempt
    if (isMarkdownSpec(workspacePath)) {
      if (await openMarkdownPreview(sessionId, workspacePath, anchor, attempt)) return
      if (attempt !== specPreview.attempt) return
    }
    const line = await anchorLine(workspacePath, anchor)
    if (attempt !== specPreview.attempt) return
    if (line !== null) {
      Workspace.OpenFile(sessionId, workspacePath, { startLine: line })
    } else {
      Workspace.OpenFile(sessionId, workspacePath)
    }
  }

  async function openSpec(spec, sessionId, directory) {
    try {
      const value = spec.trim()
      if (!value) return
      if (isHttpUrl(value)) {
        System.OpenExternal(value)
        return
      }

      const { target, anchor } = splitSpecAnchor(value)

      if (/^file:\/\//i.test(value)) {
        const localPath = fileUrlToPath(target)
        if (localPath) {
          const relative = Workspace.Relative(localPath, directory)
          if (relative) {
            await openWorkspaceSpec(sessionId, relative, anchor)
            return
          }
        }
        if (!Links.Open({ href: value, sessionId, base: directory })) {
          System.OpenExternal(value)
        }
        return
      }

      const isAbsolute = /^[a-zA-Z]:[\\/]/.test(target) || /^[\\/]/.test(target)
      if (!isAbsolute) {
        const relative = target.replace(/\\/g, "/").replace(/^(\.\/)+/, "")
        await openWorkspaceSpec(sessionId, relative, anchor)
        return
      }
      const relative = Workspace.Relative(target, directory)
      if (relative) {
        await openWorkspaceSpec(sessionId, relative, anchor)
      } else {
        Links.Open({ href: target, sessionId, base: directory, exact: true })
      }
    } catch (error) {
      errors.set(directory, String((error && error.message) || error))
      changed.Fire()
    }
  }

  async function create(root, directory, sessionId) {
    const title = titleEditor.Text().trim()
    if (!title) return
    const input = { title }
    if (!root) {
      const forest = forests.get(directory)
      const selectedId = forest ? effectiveSelectedId(directory, forest, sessionId) : null
      const parent = forest ? planSubtaskParent(forest, selectedId) : { parentId: null }
      if (parent.error === "archived") {
        errors.set(
          directory,
          "Cannot add a subtask to an archived task. Unarchive the root first.",
        )
        changed.Fire()
        return
      }
      if (parent.error === "parent_closed") {
        errors.set(directory, "Cannot add a subtask to a closed task.")
        changed.Fire()
        return
      }
      if (parent.parentId) input.parentId = parent.parentId
    }
    const ok = await call(root ? "newTask" : "addSubtask", directory, input, sessionId)
    if (ok) {
      titleEditor.SetText("")
      if (root) {
        const forestNow = forests.get(directory)
        const currentId = forestNow ? sessionCurrentId(forestNow, sessionId) : null
        if (currentId) {
          selectedByDirectory.set(directory, currentId)
          changed.Fire()
        }
      }
    }
  }

  function startEditing(directory, row) {
    selectTask(directory, row.id)
    editingByDirectory.set(directory, row.id)
    editTitleEditor.SetText(row.title)
    editSpecEditor.SetText(row.spec || "")
    changed.Fire()
  }

  function cancelEditing(directory) {
    editingByDirectory.delete(directory)
    changed.Fire()
  }

  async function saveEditing(directory, row) {
    const title = editTitleEditor.Text().trim()
    if (!title) {
      errors.set(directory, "Title is required")
      changed.Fire()
      return
    }
    const spec = editSpecEditor.Text().trim()
    const ok = await call("edit", directory, { id: row.id, title, spec })
    if (ok) {
      editingByDirectory.delete(directory)
      errors.delete(directory)
      changed.Fire()
    }
  }

  async function deleteRow(directory, row) {
    try {
      selectTask(directory, row.id)
      const confirmed = await Dialog.ConfirmAsync({
        title: `Delete "${row.title}"?`,
        body: row.hasChildren
          ? "This deletes the task and all its subtasks."
          : "This task will be permanently removed.",
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        destructive: true,
      })
      if (!confirmed) return
      if (editingByDirectory.get(directory) === row.id) {
        editingByDirectory.delete(directory)
      }
      await call("delete", directory, { id: row.id })
    } catch (error) {
      errors.set(directory, String((error && error.message) || error))
      changed.Fire()
    }
  }

  function renderEditRow(directory, row) {
    return ui.col(
      {
        key: `row:${row.id}`,
        w: "full",
        gap: 4,
        pl: 4 + row.depth * 14,
        pr: 2,
        py: 4,
        radius: 4,
        fill: "surface-1",
      },
      [
        ui.field({
          key: "edit-title",
          editor: editTitleEditor,
          placeholder: "Task title",
          size: "small",
          onSubmit: () => saveEditing(directory, row),
        }),
        ui.field({
          key: "edit-spec",
          editor: editSpecEditor,
          placeholder: "Spec path or URL (optional, add #anchor for a section)",
          size: "small",
          onSubmit: () => saveEditing(directory, row),
        }),
        ui.row({ key: "edit-actions", w: "full", gap: 4, justify: "end" }, [
          ui.button({
            key: "edit-cancel",
            text: "Cancel",
            size: "small",
            variant: "ghost",
            onPress: () => cancelEditing(directory),
          }),
          ui.button({
            key: "edit-save",
            text: "Save",
            size: "small",
            variant: "primary",
            onPress: () => saveEditing(directory, row),
          }),
        ]),
      ],
    )
  }

  function actionButton(method, directory, id, label, icon, help, sessionId) {
    return ui.iconButton({
      key: `${method}:${id}`,
      icon,
      size: "small",
      variant: "ghost",
      label,
      help,
      onPress: () => {
        selectTask(directory, id)
        return call(method, directory, { id }, method === "start" ? sessionId : undefined)
      },
    })
  }

  function sessionOwner(row, sessionId) {
    if (typeof row.sessionId !== "string" || row.sessionId.length === 0) {
      return {
        label: "shared",
        help: "Shared task without a session owner",
        color: "text-weaker",
      }
    }
    if (row.sessionId === sessionId) {
      return {
        label: "this",
        help: "Assigned to this session",
        color: "text-weaker",
      }
    }
    return {
      label: "other",
      help: "Assigned to another session",
      color: "status-warning",
    }
  }

  function renderRow(props, directory, row) {
    if (!row.archived && editingByDirectory.get(directory) === row.id) {
      return renderEditRow(directory, row)
    }

    const children = []

    if (row.hasChildren) {
      children.push(
        ui.iconButton({
          key: "chevron",
          icon: row.expanded ? "chevron-down" : "chevron-right",
          size: "small",
          variant: "ghost",
          label: row.expanded ? "Collapse" : "Expand",
          help: row.expanded ? "Collapse" : "Expand",
          onPress: () => persistExpanded(directory, row.id, !row.expanded),
        }),
      )
    } else {
      children.push(ui.box({ key: "chevron-space", w: 20 }))
    }

    children.push(
      ui.text(STATUS_ICON[row.status], {
        key: "status",
        w: 14,
        size: 11,
        textAlign: "center",
        color: STATUS_COLOR[row.status],
        help: row.status,
        label: `Status: ${row.status}`,
      }),
    )

    children.push(
      ui.text(row.title, {
        key: "title",
        grow: 1,
        shrink: true,
        minW: 0,
        size: 12,
        truncate: true,
        weight: row.current ? "semibold" : "regular",
        color: row.context ? "text-weaker" : row.archived ? "text-weak" : "text-base",
        help: row.title,
      }),
    )

    const owner = sessionOwner(row, props.sessionId)
    children.push(
      ui.text(owner.label, {
        key: "session-owner",
        size: 9,
        color: owner.color,
        help: owner.help,
        label: owner.help,
      }),
    )

    if (row.spec) {
      children.push(
        ui.iconButton({
          key: "spec",
          icon: "file-document",
          size: "small",
          variant: "ghost",
          label: `Open spec ${row.spec}`,
          help: `Spec: ${row.spec}`,
          onPress: () => {
            selectTask(directory, row.id)
            return openSpec(row.spec, props.sessionId, directory)
          },
        }),
      )
    }

    const actions = []
    if (!row.archived) {
      actions.push(
        ui.iconButton({
          key: `edit:${row.id}`,
          icon: "pencil-line",
          size: "small",
          variant: "ghost",
          label: `Edit task ${row.title}`,
          help: "Edit task",
          onPress: () => startEditing(directory, row),
        }),
      )
      if (!(row.status === "in_progress" && row.current)) {
        actions.push(
          actionButton("start", directory, row.id, "Start", "chevron-right", "Start", props.sessionId),
        )
      }
      if (row.status !== "pending") {
        actions.push(
          actionButton(
            "pending",
            directory,
            row.id,
            "Return to pending",
            "outline-rotate-clockwise",
            "Return to pending",
          ),
        )
      }
      if (row.status !== "done") {
        actions.push(actionButton("done", directory, row.id, "Done", "circle-check", "Done"))
      }
      if (row.status !== "cancelled") {
        actions.push(actionButton("cancel", directory, row.id, "Cancel", "circle-x", "Cancel"))
      }
      actions.push(
        ui.iconButton({
          key: `delete:${row.id}`,
          icon: "trash",
          size: "small",
          variant: "ghost",
          label: `Delete task ${row.title}`,
          help: "Delete task",
          onPress: () => deleteRow(directory, row),
        }),
      )
    }

    if (row.depth === 0) {
      if (row.archived) {
        actions.push(actionButton("unarchive", directory, row.id, "Restore root", "arrow-left", "Restore root"))
      } else {
        actions.push(actionButton("archive", directory, row.id, "Archive root", "archive", "Archive root"))
      }
    }

    if (actions.length > 0) {
      children.push(ui.row({ key: "actions", gap: 0, align: "center" }, actions))
    }

    return ui.row(
      {
        key: `row:${row.id}`,
        w: "full",
        align: "center",
        gap: 2,
        pl: 4 + row.depth * 14,
        pr: 2,
        minH: 24,
        radius: 4,
        selected: row.selected,
        hover: "surface-hover",
        hoverGroup: true,
        opacity: row.archived ? 0.75 : row.context ? 0.7 : 1,
        onPress: () => selectTask(directory, row.id),
      },
      children,
    )
  }

  function renderSectionHead(key, title, expanded, onToggle) {
    return ui.box(
      {
        key: `${key}:head`,
        w: "full",
        role: "button",
        focusable: true,
        px: 4,
        py: 3,
        radius: 4,
        hover: "surface-hover",
        onPress: onToggle,
      },
      [ui.text(`${expanded ? "▾" : "▸"} ${title}`, { size: 11, color: "text-weak" })],
    )
  }

  function filterStatusRows(state, directory) {
    return [
      ui.col(
        { key: "filter-options", w: "full", gap: 2 },
        STATUSES.map((status) =>
          ui.checkbox({
            key: `filter-status:${status}`,
            w: "full",
            text: STATUS_LABELS[status],
            checked: state.hiddenStatuses.has(status),
            onChange: (event) => {
              persistHiddenStatus(directory, status, event ? event.checked === true : false)
            },
          }),
        ),
      ),
    ]
  }

  function renderPanel(props, directory) {
    const state = directoryState(directory)
    const forest = forests.get(directory)
    const error = errors.get(directory)
    const query = searchEditor.Text().trim()
    const selectedId = forest ? effectiveSelectedId(directory, forest, props.sessionId) : null
    const hiddenCount = state.hiddenStatuses.size
    const filterOpen = filterOpenByDirectory.has(directory)
    const taskView = buildView(forest || EMPTY_FOREST, {
      expanded: state.expanded,
      showOthers: state.showOthers,
      showArchive: state.showArchive,
      search: query,
      selectedId,
      sessionId: props.sessionId,
      hiddenStatuses: state.hiddenStatuses,
    })

    const items = []
    const pushNode = (key, build) => items.push({ key, build })
    const pushRow = (row) =>
      items.push({ key: `row:${row.id}`, build: () => renderRow(props, directory, row) })

    pushNode("header", () =>
      ui.row(
        { key: "header", w: "full", align: "center", justify: "between", gap: 6, mb: 6 },
        [
          ui.text("TaskCone", { key: "title", size: 13, weight: "semibold" }),
          ui.iconButton({
            key: "reload",
            icon: "outline-rotate-clockwise",
            size: "small",
            variant: "ghost",
            label: "Reload",
            help: "Reload",
            onPress: () => reload(directory),
          }),
        ],
      ),
    )
    pushNode("path", () =>
      ui.box(
        { key: "path", w: "full", px: 6, py: 4, radius: 6, fill: "surface-1", mb: 6 },
        [
          ui.text(
            taskView.path.length > 0
              ? taskView.path.map((node) => node.title).join(" › ")
              : "No current task",
            {
              size: 11,
              color: taskView.path.length > 0 ? "text-base" : "text-weaker",
              wrap: true,
            },
          ),
        ],
      ),
    )
    pushNode("search", () =>
      ui.row({ key: "search-row", w: "full", gap: 4, align: "center", mb: 6 }, [
        ui.field({
          key: "search",
          editor: searchEditor,
          placeholder: "Search tasks...",
          size: "small",
          icon: "magnifying-glass",
          clearable: query.length > 0,
          grow: 1,
          shrink: true,
          minW: 0,
        }),
        ui.button({
          key: "filter-toggle",
          text: hiddenCount > 0 ? `Filter · ${hiddenCount}` : "Filter",
          size: "small",
          variant: hiddenCount > 0 ? "primary" : "neutral",
          pressed: filterOpen,
          onPress: () => toggleFilterPanel(directory),
        }),
      ]),
    )
    if (filterOpen) {
      pushNode("filter-panel", () =>
        ui.col(
          {
            key: "filter-panel",
            w: "full",
            gap: 4,
            px: 6,
            py: 5,
            mb: 6,
            radius: 6,
            fill: "surface-1",
          },
          [
            ui.text("Hide statuses", { key: "filter-title", size: 11, color: "text-weak" }),
            ...filterStatusRows(state, directory),
            ui.row({ key: "filter-actions", w: "full", gap: 4, justify: "between" }, [
              ui.button({
                key: "filter-clear",
                text: "Show all",
                size: "small",
                variant: "ghost",
                disabled: hiddenCount === 0,
                onPress: () => clearFilter(directory),
              }),
              ui.button({
                key: "filter-close",
                text: "Close",
                size: "small",
                variant: "ghost",
                onPress: () => toggleFilterPanel(directory),
              }),
            ]),
          ],
        ),
      )
    }
    pushNode("composer", () =>
      ui.row({ key: "composer", w: "full", gap: 4, align: "center", mb: 6 }, [
        ui.field({
          key: "input",
          editor: titleEditor,
          placeholder: "Task title",
          size: "small",
          grow: 1,
          shrink: true,
          minW: 0,
          onSubmit: () => create(true, directory, props.sessionId),
        }),
        ui.button({
          key: "new-root",
          text: "+ Root",
          size: "small",
          onPress: () => create(true, directory, props.sessionId),
        }),
        ui.button({
          key: "new-sub",
          text: "+ Sub",
          size: "small",
          onPress: () => create(false, directory, props.sessionId),
        }),
      ]),
    )

    if (error) {
      pushNode("error", () =>
        ui.text(error, { key: "error", size: 11, color: "status-danger", wrap: true, mb: 6 }),
      )
    }

    if (!forest) {
      if (!error) {
        pushNode("loading", () =>
          ui.text("Loading…", { key: "loading", size: 11, color: "text-weak" }),
        )
      }
    } else if (query) {
      const matchCount = taskView.searchRows.filter((row) => !row.context).length
      if (matchCount === 0) {
        pushNode("search-empty", () =>
          ui.text("No tasks match.", { key: "search-empty", size: 11, color: "text-weak" }),
        )
      } else {
        pushNode("search-count", () =>
          ui.text(matchCount === 1 ? "1 match" : `${matchCount} matches`, {
            key: "search-count",
            size: 11,
            color: "text-weak",
            mb: 2,
          }),
        )
        for (const row of taskView.searchRows) pushRow(row)
      }
    } else {
      const hasTasks =
        taskView.focusRows.length > 0 ||
        taskView.otherRoots.length > 0 ||
        taskView.archiveRoots.length > 0
      const hasAnyTasks = forest.rootIds.length > 0 || Object.keys(forest.tasks).length > 0

      if (!hasTasks) {
        const message =
          hiddenCount > 0 && hasAnyTasks
            ? `No visible tasks. Filter: ${hiddenCount} hidden.`
            : "No tasks. Create a root."
        pushNode("empty", () =>
          ui.text(message, { key: "empty", size: 11, color: "text-weak" }),
        )
      } else {
        for (const row of taskView.focusRows) pushRow(row)

        if (taskView.otherRoots.length > 0) {
          pushNode("other-divider", () => ui.divider({ key: "other-divider", my: 4 }))
          const label = taskView.focusRootId
            ? `Other tasks (${taskView.otherRoots.length})`
            : `Tasks (${taskView.otherRoots.length})`
          pushNode("others:head", () =>
            renderSectionHead("others", label, state.showOthers, () =>
              persistSection(directory, "showOthers"),
            ),
          )
          if (state.showOthers) {
            for (const row of taskView.otherRows) pushRow(row)
          }
        }

        if (taskView.archiveRoots.length > 0) {
          pushNode("archive-divider", () => ui.divider({ key: "archive-divider", my: 4 }))
          pushNode("archive:head", () =>
            renderSectionHead(
              "archive",
              `Archive (${taskView.archiveRoots.length})`,
              state.showArchive,
              () => persistSection(directory, "showArchive"),
            ),
          )
          if (state.showArchive) {
            for (const row of taskView.archiveRows) pushRow(row)
          }
        }
      }
    }

    const request = scrollRequestByDirectory.get(directory)
    let scrollToIndex
    if (request) {
      const targetIndex = items.findIndex((item) => item.key === `row:${request.id}`)
      if (targetIndex >= 0) scrollToIndex = targetIndex
    }

    const listVersion = `${props.sessionId}:${directory}:${changed.Version()}:${uiStore.Version()}:${editorsVersion()}`
    const list = ui.virtualList({
      key: "panel-list",
      w: "full",
      h: "full",
      pad: 8,
      count: items.length,
      estimatedRowHeight: 28,
      version: listVersion,
      rowKey: (index) => (items[index] && items[index].key) || `item:${index}`,
      renderRow: (index) => {
        const item = items[index]
        return item ? item.build() : ui.box({ key: `empty:${index}`, w: "full" })
      },
      scrollToIndex,
    })
    // Keep the virtual list off the Memo root: view.Memo overwrites its root
    // node's key, and that resets the host's per-key scrollToIndex tracking.
    return ui.col({ key: "panel-root", w: "full", h: "full" }, [list])
  }

  function specPreviewLabel() {
    if (!specPreview.anchor) return specPreview.workspacePath
    return `${specPreview.workspacePath}#${specPreview.anchor}`
  }

  // Host virtualList.scrollToIndex scrolls a row only minimally into view:
  // from the top it lands on the section's end, and scrolling up from the
  // footer aligns the section's start. So jump to the footer first, wait for
  // the last row to be visible, then jump up to the anchored section.
  function advancePreviewScroll(lastVisible, attempt) {
    if (attempt !== specPreview.attempt) return
    if (specPreview.scrollPhase !== "bottom") return
    if (typeof lastVisible !== "number" || lastVisible < specPreview.sections.length) return
    specPreview.scrollPhase = "target"
    previewChanged.Fire()
  }

  ctx.AddDialog({
    id: "spec-preview",
    title: "Spec preview",
    size: "large",
    render: (view) =>
      view.Memo("spec-preview", `${previewChanged.Version()}:${specPreview.attempt}`, () => {
        if (!specPreview.workspacePath) return null
        const label = specPreviewLabel()
        const sections = specPreview.sections
        const targetIndex = specPreview.targetIndex
        const attempt = specPreview.attempt
        const withFooter = targetIndex !== null && targetIndex > 0
        const rowCount = sections.length + (withFooter ? 1 : 0)
        const atBottom = specPreview.scrollPhase === "bottom"
        const scrollToIndex = atBottom ? rowCount - 1 : targetIndex === null ? undefined : targetIndex
        const listVersion = `${previewChanged.Version()}:${attempt}:${specPreview.scrollPhase}`
        const header = [
          ui.text(label, {
            key: "spec-preview-path",
            grow: 1,
            minW: 0,
            size: 12,
            color: "text-weak",
            truncate: true,
            help: label,
          }),
          ui.button({
            key: "spec-preview-source",
            text: "Open source",
            size: "small",
            onPress: () => openPreviewSource(),
          }),
          ui.button({
            key: "spec-preview-close",
            text: "Close",
            size: "small",
            onPress: () => Dialog.Close(),
          }),
        ]
        return ui.col(
          { key: "spec-preview-root", w: "full", h: "full", minH: 0, gap: 10, pad: 16 },
          [
            ui.row({ key: "spec-preview-header", w: "full", align: "center", gap: 8 }, header),
            ui.col(
              { key: "spec-preview-body", w: "full", grow: 1, minH: 0 },
              [
                ui.virtualList({
                  key: `spec-preview-list:${attempt}`,
                  w: "full",
                  h: "full",
                  count: rowCount,
                  estimatedRowHeight: 120,
                  gap: 8,
                  version: listVersion,
                  rowKey: (index) =>
                    withFooter && index === sections.length
                      ? "spec-preview-footer"
                      : `spec-preview-section:${index}`,
                  renderRow: (index) =>
                    withFooter && index === sections.length
                      ? ui.box({ key: "spec-preview-footer", w: "full", h: SPEC_PREVIEW_FOOTER_HEIGHT })
                      : ui.box({ key: `spec-preview-section-box:${index}`, w: "full" }, [
                          ui.markdown({
                            key: "markdown",
                            source: sections[index] || "",
                            size: 14,
                            selectable: true,
                          }),
                        ]),
                  onVisibleRows: (event) => advancePreviewScroll(event && event.last, attempt),
                  scrollToIndex,
                }),
              ],
            ),
          ],
        )
      }),
  })

  ctx.AddPanel({
    id: "main",
    title: "TaskCone",
    icon: "bullet-list",
    width: 300,
    fallback: true,
    render: (view, props) => {
      ensureLoaded(props.directory)
      const directory = props.directory
      const scrollRequest = scrollRequestByDirectory.get(directory)
      return view.Memo(
        "main",
        `${props.sessionId}:${directory}:${changed.Version()}:${uiStore.Version()}:${editorsVersion()}:${scrollRequest ? scrollRequest.id : ""}`,
        () => renderPanel(props, directory),
      )
    },
  })

  function pillTargetId(forest, sessionId) {
    if (!forest) return null
    const currentId = sessionCurrentId(forest, sessionId)
    if (currentId) return currentId
    const visit = (id) => {
      const task = forest.tasks[id]
      if (!task) return null
      if (task.status === "pending" || task.status === "in_progress") return id
      for (const childId of task.childIds) {
        const found = visit(childId)
        if (found) return found
      }
      return null
    }
    for (const rootId of forest.rootIds) {
      if (forest.archivedRootIds.includes(rootId)) continue
      const found = visit(rootId)
      if (found) return found
    }
    return null
  }

  ctx.AddLinkHandler({
    id: "task",
    priority: 100,
    match: (link) => parseTaskLink(link && link.href) !== null,
    exists: (link) => parseTaskLink(link && link.href) !== null,
    open: (link) => openTaskLink(link),
  })

  ctx.AddComposerPill({
    id: "taskcone",
    show: (props) => {
      ensureLoaded(props.directory)
      directoryBySession.set(props.sessionId, props.directory)
      const forest = forests.get(props.directory)
      if (!forest || forest.rootIds.length === 0) return null
      const currentId = sessionCurrentId(forest, props.sessionId)
      const current = currentId ? forest.tasks[currentId] : undefined
      const open = Object.values(forest.tasks).filter(
        (task) => task.status === "pending" || task.status === "in_progress",
      ).length
      return {
        icon: "bullet-list",
        label: current && current.title ? `${open} open · ${current.title}` : `${open} open`,
        title: "TaskCone",
      }
    },
    run: (props) => {
      directoryBySession.set(props.sessionId, props.directory)
      const forest = forests.get(props.directory)
      const targetId = pillTargetId(forest, props.sessionId)
      if (targetId) focusTask(props.directory, targetId, props.sessionId)
      else openPanelForSession(props.sessionId)
    },
  })

  ctx.AddMenuItem({
    menu: "session.panel",
    id: "open",
    title: "Open TaskCone",
    icon: "bullet-list",
    run: (sessionId) => Layout.OpenPanel("main", sessionId ? { sessionId } : undefined),
  })

  ctx.AddCommand({
    id: "open",
    title: "TaskCone: open panel",
    run: () => {
      const session = Sessions.Routed()
      Layout.OpenPanel("main", session ? { sessionId: session.id } : undefined)
    },
  })

  searchEditor.Changed.Connect((text) => {
    const value = typeof text === "string" ? text : searchEditor.Text()
    const active = value.trim().length > 0
    if (active) {
      if (scrollRequestByDirectory.size > 0) {
        scrollRequestByDirectory.clear()
        changed.Fire()
      }
    } else if (lastSearchActive) {
      for (const directory of loaded) revealSelection(directory)
      changed.Fire()
    }
    lastSearchActive = active
  })

  uiStore.Changed.Connect(() => {
    changed.Fire()
  })

  Server.OnEvent("rpc.taskcone.").Connect(() => {
    task.spawn(() => refreshAll())
  })
})
