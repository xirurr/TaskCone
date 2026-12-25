const { test } = require("node:test")
const assert = require("node:assert/strict")
const { splitMarkdownSections } = require("./markdownSections.js")

test("splits Markdown at headings and groups anchors with the following heading", () => {
  const text = [
    "# Spec",
    "Overview",
    '<a id="task-t1"></a>',
    "## One",
    "One body",
    '<a id="task-t2"></a>',
    "",
    "## Two",
    "Two body",
  ].join("\n")

  const result = splitMarkdownSections(text, 7)

  assert.deepEqual(result.sections, [
    "# Spec\nOverview",
    '<a id="task-t1"></a>\n## One\nOne body',
    '<a id="task-t2"></a>\n\n## Two\nTwo body',
  ])
  assert.equal(result.sections.join("\n"), text)
  assert.equal(result.targetIndex, 2)
})

test("maps a target line to the section that contains it", () => {
  const text = ["# Top", "intro", "## Section", "body", "## Last", "end"].join("\n")

  assert.equal(splitMarkdownSections(text, 1).targetIndex, 0)
  assert.equal(splitMarkdownSections(text, 4).targetIndex, 1)
  assert.equal(splitMarkdownSections(text, 6).targetIndex, 2)
  assert.equal(splitMarkdownSections(text, null).targetIndex, null)
})

test("ignores headings and anchors inside fenced code blocks", () => {
  const text = [
    "# Real",
    "```md",
    "## Fake heading",
    '<a id="fake"></a>',
    "```",
    "## Next",
    "Next body",
  ].join("\n")

  const result = splitMarkdownSections(text, 6)

  assert.equal(result.sections.length, 2)
  assert.equal(result.sections[0], "# Real\n```md\n## Fake heading\n<a id=\"fake\"></a>\n```")
  assert.equal(result.sections[1], "## Next\nNext body")
  assert.equal(result.targetIndex, 1)
  assert.equal(splitMarkdownSections(text, 3).targetIndex, 0)
})

test("starts a section at a standalone anchor before a paragraph", () => {
  const text = ["# Top", "Intro", '<a id="task-t2"></a>', "Task details"].join("\n")

  const result = splitMarkdownSections(text, 4)

  assert.deepEqual(result.sections, [
    "# Top\nIntro",
    '<a id="task-t2"></a>\nTask details',
  ])
  assert.equal(result.targetIndex, 1)
})

test("keeps a document without headings or anchors as one section", () => {
  const text = "Plain document\nwith two lines"
  const result = splitMarkdownSections(text, 2)

  assert.deepEqual(result.sections, [text])
  assert.equal(result.targetIndex, 0)
})

test("returns no sections for empty text and no target index without a target", () => {
  assert.deepEqual(splitMarkdownSections("", 1), { sections: [], targetIndex: null })
  const result = splitMarkdownSections("Line one\r\nLine two\r\n", null)
  assert.deepEqual(result.sections, ["Line one\nLine two\n"])
  assert.equal(result.targetIndex, null)
})
