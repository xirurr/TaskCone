"use strict"

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^\s{0,3}#{1,6}\s+\S/
const ANCHOR_ID = /<a\b[^>]*\b(?:id|name)\s*=/i

function isAnchorOnlyLine(line) {
  if (!ANCHOR_ID.test(line)) return false
  return line.replace(/<\/?a\b[^>]*>/gi, "").trim() === ""
}

function splitMarkdownSections(text, targetLine) {
  const normalized = String(text == null ? "" : text).replace(/\r\n?/g, "\n")
  if (normalized.length === 0) return { sections: [], targetIndex: null }

  const lines = normalized.split("\n")
  const headings = []
  const anchors = []
  let fence = null

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const fenceMatch = FENCE.exec(line)
    if (fenceMatch) {
      const sequence = fenceMatch[1]
      if (fence === null) {
        fence = { char: sequence[0], length: sequence.length }
      } else if (sequence[0] === fence.char && sequence.length >= fence.length) {
        fence = null
      }
      continue
    }
    if (fence !== null) continue
    if (HEADING.test(line)) headings.push(index)
    if (ANCHOR_ID.test(line)) anchors.push(index)
  }

  const boundaries = new Set([0])
  const consumedAnchors = new Set()

  for (const heading of headings) {
    let start = heading
    let cursor = heading - 1
    while (cursor >= 0 && (lines[cursor].trim() === "" || isAnchorOnlyLine(lines[cursor]))) {
      if (isAnchorOnlyLine(lines[cursor])) start = cursor
      cursor--
    }
    boundaries.add(start)
    for (let index = start; index < heading; index++) {
      if (isAnchorOnlyLine(lines[index])) consumedAnchors.add(index)
    }
  }

  for (const anchor of anchors) {
    if (consumedAnchors.has(anchor)) continue
    boundaries.add(anchor)
  }

  const starts = [...boundaries].sort((left, right) => left - right)
  const sections = starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1] : lines.length
    return lines.slice(start, end).join("\n")
  })

  let targetIndex = null
  if (targetLine !== null && targetLine !== undefined && Number.isFinite(Number(targetLine))) {
    const lineNumber = Math.trunc(Number(targetLine))
    const clamped = Math.min(Math.max(lineNumber, 1), lines.length) - 1
    targetIndex = 0
    for (let index = 0; index < starts.length; index++) {
      if (starts[index] <= clamped) targetIndex = index
      else break
    }
  }

  return { sections, targetIndex }
}

module.exports = { splitMarkdownSections }
