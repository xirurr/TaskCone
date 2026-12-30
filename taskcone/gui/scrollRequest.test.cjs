"use strict"

const { test } = require("node:test")
const assert = require("node:assert/strict")
const { consumeScrollRequest } = require("./scrollRequest.js")

test("consumeScrollRequest returns the target row index once and clears the request", () => {
  const requests = new Map([["C:/Project", { id: "t3" }]])
  const items = [{ key: "header" }, { key: "row:t1" }, { key: "row:t3" }]

  assert.equal(consumeScrollRequest(requests, "C:/Project", items), 2)
  assert.equal(requests.has("C:/Project"), false)
  assert.equal(consumeScrollRequest(requests, "C:/Project", items), undefined)
})

test("consumeScrollRequest keeps a request whose row is not in the list yet", () => {
  const requests = new Map([["C:/Project", { id: "t3" }]])
  const items = [{ key: "header" }, { key: "row:t1" }]

  assert.equal(consumeScrollRequest(requests, "C:/Project", items), undefined)
  assert.deepEqual(requests.get("C:/Project"), { id: "t3" })
})
