const { test } = require("node:test")
const assert = require("node:assert/strict")
const {
  fileUrlToPath,
  findAnchorLine,
  isMarkdownSpec,
  resolveSpecHref,
  splitSpecAnchor,
} = require("./specLink.js")

test("relative specs resolve against the session directory", () => {
  assert.equal(
    resolveSpecHref("docs/spec.md", "C:\\Users\\Admin\\Project"),
    "C:/Users/Admin/Project/docs/spec.md",
  )
  assert.equal(
    resolveSpecHref("./docs/spec.md", "C:/Users/Admin/Project/"),
    "C:/Users/Admin/Project/docs/spec.md",
  )
  assert.equal(
    resolveSpecHref("docs\\spec.md", "C:/Users/Admin/Project"),
    "C:/Users/Admin/Project/docs/spec.md",
  )
})

test("URLs, file links and absolute paths pass through unchanged", () => {
  assert.equal(resolveSpecHref("https://example.com/spec", "C:/Project"), "https://example.com/spec")
  assert.equal(resolveSpecHref("http://example.com/spec", "C:/Project"), "http://example.com/spec")
  assert.equal(resolveSpecHref("file:///C:/docs/spec.md", "C:/Project"), "file:///C:/docs/spec.md")
  assert.equal(resolveSpecHref("C:\\docs\\spec.md", "C:/Project"), "C:\\docs\\spec.md")
})

test("splitSpecAnchor separates the path from the fragment", () => {
  assert.deepEqual(splitSpecAnchor("docs/spec.md#design"), {
    target: "docs/spec.md",
    anchor: "design",
  })
  assert.deepEqual(splitSpecAnchor("  docs/spec.md#Task%20T1  "), {
    target: "docs/spec.md",
    anchor: "Task T1",
  })
  assert.deepEqual(splitSpecAnchor("https://example.com/spec#section-2"), {
    target: "https://example.com/spec",
    anchor: "section-2",
  })
  assert.deepEqual(splitSpecAnchor("docs/spec.md"), {
    target: "docs/spec.md",
    anchor: null,
  })
  assert.deepEqual(splitSpecAnchor("docs/spec.md#"), {
    target: "docs/spec.md",
    anchor: null,
  })
})

test("file URLs convert to local paths", () => {
  assert.equal(fileUrlToPath("file:///C:/docs/spec.md"), "C:/docs/spec.md")
  assert.equal(fileUrlToPath("file:///C:/docs/My%20Spec.md"), "C:/docs/My Spec.md")
  assert.equal(fileUrlToPath("file://D:/work/spec.md"), "D:/work/spec.md")
  assert.equal(fileUrlToPath("file:///home/user/spec.md"), "/home/user/spec.md")
  assert.equal(fileUrlToPath("docs/spec.md"), null)
})

test("findAnchorLine resolves markdown heading anchors", () => {
  const text = [
    "# TaskCone: ссылки на спеку",
    "",
    "## Intent",
    "",
    "### GUI link",
  ].join("\r\n")

  assert.equal(findAnchorLine(text, "intent"), 3)
  assert.equal(findAnchorLine(text, "gui-link"), 5)
  assert.equal(findAnchorLine(text, "задачи-ссылки-на-спеку"), null)
  assert.equal(findAnchorLine(text, "taskcone-ссылки-на-спеку"), 1)
  assert.equal(findAnchorLine(text, "TaskCone: ссылки на спеку"), 1)
})

test("findAnchorLine handles duplicate headings like GitHub", () => {
  const text = ["# Plan", "## Section", "## Section", "## Other"].join("\n")

  assert.equal(findAnchorLine(text, "plan"), 1)
  assert.equal(findAnchorLine(text, "section"), 2)
  assert.equal(findAnchorLine(text, "section-1"), 3)
  assert.equal(findAnchorLine(text, "other"), 4)
})

test("findAnchorLine resolves explicit HTML anchors", () => {
  const text = [
    "# Spec",
    "<a id=\"task-t1\"></a>",
    "Overview text",
    "<a name=\"task-t2\"></a>",
    "## Detail",
  ].join("\n")

  assert.equal(findAnchorLine(text, "task-t1"), 2)
  assert.equal(findAnchorLine(text, "task-t2"), 4)
  assert.equal(findAnchorLine(text, "detail"), 5)
  assert.equal(findAnchorLine(text, "missing"), null)
})

test("isMarkdownSpec recognizes Markdown file extensions", () => {
  assert.equal(isMarkdownSpec("docs/spec.md"), true)
  assert.equal(isMarkdownSpec("docs\\spec.MD"), true)
  assert.equal(isMarkdownSpec("docs/notes.markdown"), true)
  assert.equal(isMarkdownSpec("docs/page.mdx"), true)
  assert.equal(isMarkdownSpec("docs/spec.txt"), false)
  assert.equal(isMarkdownSpec("docs/spec.md.bak"), false)
  assert.equal(isMarkdownSpec(""), false)
  assert.equal(isMarkdownSpec(null), false)
})

test("findAnchorLine supports line anchors", () => {
  const text = ["line 1", "line 2", "line 3"].join("\n")

  assert.equal(findAnchorLine(text, "L1"), 1)
  assert.equal(findAnchorLine(text, "l2"), 2)
  assert.equal(findAnchorLine(text, "L2-L3"), 2)
  assert.equal(findAnchorLine(text, "L99"), null)
})
