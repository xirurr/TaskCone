const { test } = require("node:test")
const assert = require("node:assert/strict")
const { parseTaskLink, taskLinkHref } = require("./taskLink.js")

test("task links use the taskcone scheme and round-trip the task id", () => {
  assert.equal(taskLinkHref("t1"), "taskcone://task/t1")
  assert.equal(taskLinkHref("task-2_x"), "taskcone://task/task-2_x")
  assert.equal(parseTaskLink("taskcone://task/t1"), "t1")
  assert.equal(parseTaskLink("  taskcone://task/task-2_x  "), "task-2_x")
  assert.equal(parseTaskLink(taskLinkHref("t42")), "t42")
})

test("non-task links and malformed task links are ignored", () => {
  for (const value of [
    null,
    undefined,
    42,
    "",
    "taskcone://task/",
    "taskcone://other/t1",
    "https://example.com/taskcone://task/t1",
    "file:///t1",
    "taskcone://task/t1/extra",
  ]) {
    assert.equal(parseTaskLink(value), null)
  }
})
