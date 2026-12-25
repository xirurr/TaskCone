import { Rpc } from "@opencode/plugin/rpc"

const empty = { type: "object", additionalProperties: false } as const
const directoryField = { directory: { type: "string" } } as const
const idInput = {
  type: "object",
  properties: { id: { type: "string" }, sessionId: { type: "string" }, ...directoryField },
  required: ["id"],
  additionalProperties: false,
} as const
const titleInput = {
  type: "object",
  properties: {
    title: { type: "string" },
    parentId: { type: "string" },
    sessionId: { type: "string" },
    spec: { type: "string" },
    ...directoryField,
  },
  required: ["title"],
  additionalProperties: false,
} as const
const editInput = {
  type: "object",
  properties: {
    id: { type: "string" },
    title: { type: "string" },
    spec: { type: "string" },
    ...directoryField,
  },
  required: ["id"],
  additionalProperties: false,
} as const
const listInput = {
  type: "object",
  properties: { ...directoryField },
  additionalProperties: false,
} as const
const objectOutput = { type: "object", additionalProperties: true } as const
const errorData = {
  type: "object",
  properties: { id: { type: "string" } },
  additionalProperties: false,
} as const

const idErrors = {
  not_found: errorData,
  archived_root: errorData,
} as const
const pendingErrors = {
  ...idErrors,
  parent_closed: errorData,
} as const
const subtaskErrors = {
  not_found: errorData,
  archived_root: errorData,
  parent_closed: errorData,
  parent_required: errorData,
} as const

export const TasksWatcher = Rpc.define({
  id: "taskcone",
  methods: {
    list: { input: listInput, output: objectOutput },
    newTask: { input: titleInput, output: objectOutput },
    addSubtask: { input: titleInput, output: objectOutput, errors: subtaskErrors },
    edit: { input: editInput, output: empty, errors: idErrors },
    delete: { input: idInput, output: empty, errors: idErrors },
    start: { input: idInput, output: empty, errors: idErrors },
    pending: { input: idInput, output: empty, errors: pendingErrors },
    done: { input: idInput, output: empty, errors: idErrors },
    cancel: { input: idInput, output: empty, errors: idErrors },
    archive: { input: idInput, output: empty, errors: idErrors },
    unarchive: { input: idInput, output: empty, errors: idErrors },
  },
  events: {
    changed: { schema: empty },
  },
})
