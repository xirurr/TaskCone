import { Plugin } from "@opencode/plugin"
import { join } from "node:path"
import { createSessionScopeResolver } from "../../application/sessionScope.ts"
import { TaskManager } from "../../application/taskManager.ts"
import { DomainError, type TaskForest } from "../../domain/model.ts"
import { createJsonTaskRepository } from "../../infrastructure/jsonTaskRepository.ts"
import { TasksWatcher } from "../rpc.ts"
import { registerCommands } from "./commands.ts"
import { describeDomainError } from "./errors.ts"
import { buildSummary } from "./summary.ts"
import { registerTools } from "./tools.ts"

export default Plugin.define({
  id: "taskcone",
  async setup(ctx) {
    const defaultDirectory = ctx.location.project?.canonical ?? ctx.location.directory
    const knownSessions = new Set<string>()
    let emitChanged: () => void = () => {}
    const managers = new Map<string, TaskManager>()
    const defaultRepository = createJsonTaskRepository(
      join(defaultDirectory, ".opencode", "tasks.json"),
    )

    function getManager(directory?: string): TaskManager {
      const key = directory ?? defaultDirectory
      let manager = managers.get(key)
      if (!manager) {
        const repository =
          key === defaultDirectory
            ? defaultRepository
            : createJsonTaskRepository(join(key, ".opencode", "tasks.json"))
        manager = new TaskManager(repository, { now: () => Date.now() }, {
          changed: () => {
            emitChanged()
            void refreshAll()
          },
        })
        managers.set(key, manager)
      }
      return manager
    }

    const manager = getManager()
    const scopeResolver = createSessionScopeResolver(async (sessionId) => {
      try {
        return await ctx.session.get({ sessionID: sessionId })
      } catch {
        return null
      }
    })

    type RpcErrorContext = {
      error: (type: string, message: string, data: { id?: string }) => unknown
    }

    async function runRpcAction<T>(
      context: RpcErrorContext,
      directory: string | undefined,
      id: string | undefined,
      action: (taskManager: TaskManager) => Promise<T>,
    ): Promise<T | unknown> {
      const taskManager = getManager(directory)
      try {
        return await action(taskManager)
      } catch (error) {
        if (!(error instanceof DomainError)) throw error
        let forest: TaskForest | null = null
        try {
          forest = await taskManager.list()
        } catch {
          // Keep the original domain error if the snapshot cannot be read.
        }
        const described = describeDomainError(error, forest, id)
        return context.error(error.code, described.message, described.data)
      }
    }

    async function refresh(sessionID: string) {
      knownSessions.add(sessionID)
      try {
        const forest = await manager.list()
        const scopeOf = await scopeResolver.lookup(forest, sessionID)
        const summary = buildSummary(forest, sessionID, scopeOf)
        await ctx.session.instructions.entry.put({
          sessionID,
          key: "taskcone",
          value: summary,
        })
      } catch (error) {
        console.warn("[taskcone] failed to update summary", error)
      }
    }

    async function refreshAll() {
      for (const sessionID of knownSessions) await refresh(sessionID)
    }

    await registerTools(ctx, manager, refresh, (forest, sessionID) =>
      scopeResolver.lookup(forest, sessionID),
    )
    await registerCommands(ctx, manager, refresh)

    const registration = await ctx.rpc.register(TasksWatcher, {
      list: async (input) =>
        getManager((input as { directory?: string }).directory).list(),
      newTask: async (input) => {
        const { directory, ...rest } = input as { title: string; directory?: string }
        return getManager(directory).newTask(rest)
      },
      addSubtask: async (input, context) => {
        const { directory, ...rest } = input as {
          title: string
          parentId?: string
          directory?: string
        }
        return runRpcAction(context, directory, rest.parentId, (taskManager) =>
          taskManager.addSubtask(rest),
        )
      },
      edit: async (input, context) => {
        const { directory, id, ...rest } = input as {
          id: string
          title?: string
          spec?: string
          directory?: string
        }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.edit(id, rest)
          return {}
        })
      },
      delete: async (input, context) => {
        const { id, directory } = input as { id: string; directory?: string }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.delete(id)
          return {}
        })
      },
      start: async (input, context) => {
        const { id, directory, sessionId } = input as {
          id: string
          directory?: string
          sessionId?: string
        }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.start(id, sessionId)
          return {}
        })
      },
      pending: async (input, context) => {
        const { id, directory } = input as { id: string; directory?: string }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.pending(id)
          return {}
        })
      },
      done: async (input, context) => {
        const { id, directory } = input as { id: string; directory?: string }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.done(id)
          return {}
        })
      },
      cancel: async (input, context) => {
        const { id, directory } = input as { id: string; directory?: string }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.cancel(id)
          return {}
        })
      },
      archive: async (input, context) => {
        const { id, directory } = input as { id: string; directory?: string }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.archive(id)
          return {}
        })
      },
      unarchive: async (input, context) => {
        const { id, directory } = input as { id: string; directory?: string }
        return runRpcAction(context, directory, id, async (taskManager) => {
          await taskManager.unarchive(id)
          return {}
        })
      },
    })

    emitChanged = () => {
      void registration.events.emit("changed", {})
    }

    const unwatch = defaultRepository.watch(() => {
      emitChanged()
      void refreshAll()
    })

    await ctx.session.hook("prompt", async (event) => {
      await refresh(event.sessionID)
    })

    return () => {
      unwatch()
      void registration.dispose()
    }
  },
})
