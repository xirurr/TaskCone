import {
  fallbackScopeLookup,
  type SessionScopeLookup,
} from "../../application/sessionScope.ts"
import type { TaskManager } from "../../application/taskManager.ts"
import { DomainError, type TaskForest } from "../../domain/model.ts"
import { describeDomainError } from "./errors.ts"
import { renderForest } from "./render.ts"

const titleInput = {
  type: "object",
  properties: { title: { type: "string" }, spec: { type: "string" } },
  required: ["title"],
  additionalProperties: false,
} as const

const subtaskInput = {
  type: "object",
  properties: {
    title: { type: "string" },
    parentId: { type: "string" },
    spec: { type: "string" },
  },
  required: ["title"],
  additionalProperties: false,
} as const

const specInput = {
  type: "object",
  properties: { id: { type: "string" }, spec: { type: "string" } },
  required: ["id", "spec"],
  additionalProperties: false,
} as const

const editInput = {
  type: "object",
  properties: {
    id: { type: "string" },
    title: { type: "string" },
    spec: { type: "string" },
  },
  required: ["id"],
  additionalProperties: false,
} as const

const idInput = {
  type: "object",
  properties: { id: { type: "string" } },
  required: ["id"],
  additionalProperties: false,
} as const

const emptyInput = { type: "object", additionalProperties: false } as const

interface ToolDefinition {
  name: string
  description: string
  input: object
  run: (input: any, sessionID: string) => Promise<unknown>
}

export function registerTools(
  ctx: any,
  manager: TaskManager,
  refresh: (sessionID: string) => Promise<void>,
  scopeForSession: (
    forest: TaskForest,
    sessionId: string,
  ) => Promise<SessionScopeLookup> = async () => fallbackScopeLookup,
) {
  const tools: ToolDefinition[] = [
    {
      name: "task_new",
      description: "Create a new root task and make it current; optional spec is a local path or URL, optionally with #anchor to a section",
      input: titleInput,
      run: ({ title, spec }, sessionID) =>
        manager.newTask({ title, spec, sessionId: sessionID }),
    },
    {
      name: "task_add",
      description: "Add a subtask under the current or a chosen parent task; optional spec is a local path or URL, optionally with #anchor for that subtask's section",
      input: subtaskInput,
      run: ({ title, parentId, spec }, sessionID) =>
        manager.addSubtask({ title, parentId, spec, sessionId: sessionID }),
    },
    {
      name: "task_edit",
      description: "Edit an existing task's title and/or spec in place; spec may include #anchor; use this instead of cancelling and recreating tasks",
      input: editInput,
      run: ({ id, title, spec }) => manager.edit(id, { title, spec }),
    },
    {
      name: "task_delete",
      description: "Delete a task and all its descendants permanently; use task_cancel instead to cancel a task and its descendants without deleting them",
      input: idInput,
      run: ({ id }) => manager.delete(id),
    },
    {
      name: "task_spec",
      description: "Attach, change, or clear (empty string) the spec link of any task or subtask; include #anchor to target a section",
      input: specInput,
      run: ({ id, spec }) => manager.setSpec(id, spec),
    },
    {
      name: "task_start",
      description: "Mark a task and all its descendants in progress, make it current, and bind it to this session",
      input: idInput,
      run: ({ id }, sessionID) => manager.start(id, sessionID),
    },
    {
      name: "task_pending",
      description:
        "Return a task and all its descendants to pending (not started); moves current to the nearest open ancestor if it was in the subtree",
      input: idInput,
      run: ({ id }) => manager.pending(id),
    },
    {
      name: "task_done",
      description:
        "Mark a task and all its descendants done; a root is archived when fully closed",
      input: idInput,
      run: ({ id }) => manager.done(id),
    },
    {
      name: "task_cancel",
      description: "Cancel a task and all its descendants",
      input: idInput,
      run: ({ id }) => manager.cancel(id),
    },
    {
      name: "task_archive",
      description: "Hide a root task in the archive without cancelling it",
      input: idInput,
      run: ({ id }) => manager.archive(id),
    },
    {
      name: "task_unarchive",
      description: "Bring a root task back from the archive and apply its status to all its descendants",
      input: idInput,
      run: ({ id }) => manager.unarchive(id),
    },
    {
      name: "task_list",
      description: "Show the project task tree",
      input: emptyInput,
      run: () => Promise.resolve(),
    },
  ]

  return ctx.tool.transform((editor: any) => {
    for (const tool of tools) {
      editor.add({
        name: tool.name,
        description: tool.description,
        input: tool.input,
        options: { codemode: true },
        execute: async (input: unknown, context: { sessionID: string }) => {
          try {
            await tool.run(input, context.sessionID)
          } catch (error) {
            if (error instanceof DomainError) {
              const forest = await manager.list()
              const record =
                input && typeof input === "object"
                  ? (input as { id?: unknown; parentId?: unknown })
                  : {}
              const targetId =
                typeof record.id === "string"
                  ? record.id
                  : typeof record.parentId === "string"
                    ? record.parentId
                    : undefined
              throw new Error(describeDomainError(error, forest, targetId, true).message)
            }
            throw error
          }
          await refresh(context.sessionID)
          const forest = await manager.list()
          const scopeOf = await scopeForSession(forest, context.sessionID)
          return { content: renderForest(forest, context.sessionID, scopeOf) }
        },
      })
    }
  })
}
