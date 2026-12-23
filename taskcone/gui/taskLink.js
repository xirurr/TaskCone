"use strict"

function taskLinkHref(id) {
  return `taskcone://task/${encodeURIComponent(id)}`
}

function parseTaskLink(href) {
  if (typeof href !== "string") return null
  const value = href.trim()
  const match = /^taskcone:\/\/task\/([A-Za-z0-9._~%-]+)$/.exec(value)
  if (!match) return null
  try {
    const id = decodeURIComponent(match[1])
    return id.length > 0 ? id : null
  } catch {
    return null
  }
}

module.exports = { parseTaskLink, taskLinkHref }
