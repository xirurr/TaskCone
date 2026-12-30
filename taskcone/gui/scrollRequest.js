"use strict"

function consumeScrollRequest(requests, directory, items) {
  const request = requests.get(directory)
  if (!request) return undefined
  const targetIndex = items.findIndex((item) => item.key === `row:${request.id}`)
  if (targetIndex < 0) return undefined
  requests.delete(directory)
  return targetIndex
}

module.exports = { consumeScrollRequest }
