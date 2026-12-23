import type { TaskManager } from "../../application/taskManager.ts"

export function registerCommands(
  ctx: any,
  manager: TaskManager,
  refresh: (sessionID: string) => Promise<void>,
) {
  return ctx.command.transform((editor: any) => {
    editor.add({
      name: "task-new",
      description: "Create a new root task and start working on it",
      execute: async ({ sessionID, prompt, delivery }: any) => {
        const title = prompt.text?.trim()
        if (!title) return

        const task = await manager.newTask({ title, sessionId: sessionID })
        await refresh(sessionID)
        await ctx.session.prompt({
          ...prompt,
          sessionID,
          text: `Work on task ${task.id}: ${task.title}. Add subtasks if needed and use task_start/task_done as you progress.`,
          delivery,
        })
      },
    })

    editor.add({
      name: "task-add",
      description: "Add a subtask to the current task",
      execute: async ({ sessionID, prompt, delivery }: any) => {
        const title = prompt.text?.trim()
        if (!title) return

        const task = await manager.addSubtask({ title, sessionId: sessionID })
        await refresh(sessionID)
        await ctx.session.prompt({
          ...prompt,
          sessionID,
          text: `Continue with subtask ${task.id}: ${task.title}.`,
          delivery,
        })
      },
    })
  })
}
