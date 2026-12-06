
const PHASES = new Set([
  "READY",
  "HOLD",
  "IN_FLIGHT",
  "DISABLED",
  "CONFIG_MISSING",
  "UNAVAILABLE"
]);

const STATUSES = new Set([
  "healthy", "warning", "critical"
]);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validDate(value) {
  return typeof value === "string" &&
    Number.isFinite(Date.parse(value))
    ? value
    : null;
}

export function normalizeOaHealth(body) {
  if (body?.success !== true) return null;

  const d = body.data;

  if (
    !d ||
    !PHASES.has(d.authority_phase) ||
    !STATUSES.has(d.status)
  ) return null;

  return {
    status: d.status,
    phase: d.authority_phase,
    expiry: validDate(d.expiry),
    lastSuccess: validDate(d.last_success_at),
    lastAttempt: validDate(d.last_attempt_at)
  };
}

export function oaActionPolicy(health, recoveryRef = "") {
  const ready = health?.phase === "READY";
  const hold = health?.phase === "HOLD";

  const validRef =
    typeof recoveryRef === "string" &&
    UUID.test(recoveryRef.trim());

  return {
    refresh: ready,
    reconnect: ready || (hold && validRef),
    recoveryInput: hold,
    recoveryRef:
      hold && validRef ? recoveryRef.trim() : null
  };
}

export function validateOaAuthorization(body, now = Date.now()) {
  if (body?.success !== true) return null;

  const data = body.data;

  if (
    typeof data?.authorization_url !== "string" ||
    !Number.isFinite(data.expires_in_seconds) ||
    data.expires_in_seconds <= 0 ||
    data.expires_in_seconds > 600
  ) return null;

  let url;

  try {
    url = new URL(data.authorization_url);
  } catch {
    return null;
  }

  if (
    url.origin !== "https://oauth.zaloapp.com" ||
    url.pathname !== "/v4/oa/permission" ||
    url.username ||
    url.password ||
    url.hash
  ) return null;

  for (const name of [
    "state",
    "code_challenge",
    "app_id",
    "redirect_uri"
  ]) {
    if (url.searchParams.getAll(name).length !== 1) {
      return null;
    }
  }

  if (
    !/^[A-Za-z0-9_-]{32}$/.test(
      url.searchParams.get("state") || ""
    ) ||
    !/^[A-Za-z0-9_-]{43}$/.test(
      url.searchParams.get("code_challenge") || ""
    ) ||
    !url.searchParams.get("app_id")
  ) return null;

  try {
    const callback = new URL(
      url.searchParams.get("redirect_uri")
    );

    if (
      callback.protocol !== "https:" ||
      callback.username ||
      callback.password ||
      callback.hash
    ) return null;
  } catch {
    return null;
  }

  return {
    url: url.toString(),
    expiresAt: now + data.expires_in_seconds * 1000
  };
}

export function refreshMessage(status) {
  if (status === "REFRESHED") {
    return "Backend đã xác nhận làm mới token.";
  }

  if (status === "NOT_DUE") {
    return "Token chưa đến hạn làm mới.";
  }

  if (status === "IN_FLIGHT") {
    return "Đang có tác vụ token khác. Chưa thực hiện lại.";
  }

  return "Chưa xác nhận làm mới thành công. Kiểm tra trạng thái OA.";
}
