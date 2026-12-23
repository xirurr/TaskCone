"use strict"

const STATUSES = ["pending", "in_progress", "done", "cancelled"]
const STATUS_LABELS = {
  pending: "Pending",
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
}

module.exports = { STATUSES, STATUS_LABELS }
