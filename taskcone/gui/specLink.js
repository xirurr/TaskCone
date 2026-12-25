"use strict"

function resolveSpecHref(spec, directory) {
  const value = spec.trim()
  if (/^[a-zA-Z]:[\\/]/.test(value) || /^[\\/]/.test(value)) return value
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return value
  const base = directory.replace(/\\/g, "/").replace(/\/+$/, "")
  const relative = value.replace(/\\/g, "/").replace(/^(\.\/)+/, "")
  return `${base}/${relative}`
}

function isHttpUrl(value) {
  return /^https?:\/\//i.test(value)
}

function isMarkdownSpec(path) {
  const value = String(path == null ? "" : path).trim()
  return /\.(?:md|markdown|mdx)$/i.test(value)
}

function fileUrlToPath(href) {
  const value = String(href == null ? "" : href).trim()
  if (!/^file:\/\//i.test(value)) return null
  let rest = value.replace(/^file:\/\//i, "")
  if (/^localhost\//i.test(rest)) rest = rest.slice("localhost".length)
  try {
    rest = decodeURIComponent(rest)
  } catch {
    // Keep the raw path when it is not valid percent-encoding.
  }
  if (/^\/[a-zA-Z]:[\\/]/.test(rest)) rest = rest.slice(1)
  return rest
}

function splitSpecAnchor(spec) {
  const value = String(spec == null ? "" : spec).trim()
  const hash = value.indexOf("#")
  if (hash < 0) return { target: value, anchor: null }
  const target = value.slice(0, hash)
  const rawAnchor = value.slice(hash + 1)
  let anchor = rawAnchor
  try {
    anchor = decodeURIComponent(rawAnchor)
  } catch {
    // Keep the raw fragment when it is not valid percent-encoding.
  }
  return {
    target: target.length > 0 ? target : value,
    anchor: anchor.length > 0 ? anchor : null,
  }
}

function slugifyHeading(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[`*~]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")
}

function findAnchorLine(text, anchor) {
  if (typeof text !== "string" || typeof anchor !== "string") return null
  const raw = anchor.trim()
  if (!raw) return null
  const lines = text.replace(/\r\n?/g, "\n").split("\n")

  const lineAnchor = /^L(\d+)(?:-L?(\d+))?$/i.exec(raw)
  if (lineAnchor) {
    const line = Number(lineAnchor[1])
    return line >= 1 && line <= lines.length ? line : null
  }

  const wanted = raw.toLowerCase()
  const wantedSlug = slugifyHeading(raw)
  const headingCounts = new Map()

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]

    const idPattern = /\b(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi
    let match
    while ((match = idPattern.exec(line)) !== null) {
      const value = (match[1] || match[2] || "").toLowerCase()
      if (value === wanted || value === wantedSlug) return index + 1
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!heading) continue

    let content = heading[2].trim()
    let customAnchor = null
    const custom = /\s*\{#([^}\s]+)\}\s*$/.exec(content)
    if (custom) {
      customAnchor = custom[1].toLowerCase()
      content = content.slice(0, custom.index).trim()
    }
    if (customAnchor && (customAnchor === wanted || slugifyHeading(customAnchor) === wantedSlug)) {
      return index + 1
    }

    const base = slugifyHeading(content)
    const count = headingCounts.get(base) || 0
    headingCounts.set(base, count + 1)
    const slug = count === 0 ? base : `${base}-${count}`
    if (slug === wanted || slug === wantedSlug) return index + 1
  }

  return null
}

module.exports = {
  fileUrlToPath,
  findAnchorLine,
  isHttpUrl,
  isMarkdownSpec,
  resolveSpecHref,
  splitSpecAnchor,
  slugifyHeading,
}
