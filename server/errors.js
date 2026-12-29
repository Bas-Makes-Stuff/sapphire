export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// kind: limit | credit | auth | down | toolong | bad | refused | signin | noplan
export class ProviderError extends Error {
  constructor(kind, message, retryMs) { super(message); this.kind = kind; this.retryMs = retryMs; }
}
