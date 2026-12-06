
import React, {
  useEffect,
  useRef,
  useState
} from "react";

import {
  normalizeOaHealth,
  oaActionPolicy,
  validateOaAuthorization,
  refreshMessage
} from "./adminOaControlPolicyV1.mjs";

const panel = {
  background:"#1a1a24",
  border:"1px solid #343441",
  borderRadius:16,
  padding:20,
  marginBottom:20,
  color:"#fff"
};

const buttonStyle = {
  border:"1px solid #4a4a56",
  borderRadius:9,
  padding:"10px 14px",
  background:"#242430",
  color:"#fff",
  fontWeight:600,
  cursor:"pointer"
};

const phaseLabels = {
  READY:"Sẵn sàng",
  HOLD:"Cần phục hồi có xác nhận",
  IN_FLIGHT:"Đang xử lý",
  DISABLED:"Chưa kích hoạt",
  CONFIG_MISSING:"Thiếu cấu hình",
  UNAVAILABLE:"Không truy cập được authority"
};

function formatTime(value) {
  if (!value) return "Chưa xác định";

  return new Date(value).toLocaleString("vi-VN", {
    timeZone:"Asia/Ho_Chi_Minh"
  });
}

export default function AdminOaControlCenterV1({
  token,
  apiClient
}) {
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [recoveryRef, setRecoveryRef] = useState("");
  const [authorization, setAuthorization] = useState(null);

  const generation = useRef(0);
  const operation = useRef(null);

  const current = view?.owner === token ? view : null;
  const health = current?.health || null;

  const policy = oaActionPolicy(
    health,
    recoveryRef
  );

  async function readStatus(id) {
    try {
      const response = await apiClient.get(
        "/zalo/oa-status",
        {
          headers:{Authorization:`Bearer ${token}`},
          timeout:12000
        }
      );

      if (generation.current !== id) return;

      const normalized = normalizeOaHealth(
        response.data
      );

      setView({
        owner:token,
        health:normalized,
        denied:false
      });

      if (!normalized) {
        setAuthorization(null);
      }
    } catch (error) {
      if (generation.current !== id) return;

      const code = error?.response?.status;

      setView({
        owner:token,
        health:null,
        denied:code === 401 || code === 403
      });

      setAuthorization(null);
    }
  }

  useEffect(() => {
    const id = ++generation.current;

    operation.current = null;

    setView(null);
    setBusy(false);
    setMessage("");
    setRecoveryRef("");
    setAuthorization(null);

    if (!token) return;

    async function reloadOnFocus() {
      if (
        generation.current !== id ||
        operation.current !== null
      ) return;

      operation.current = id;

      try {
        await readStatus(id);
      } finally {
        if (operation.current === id) {
          operation.current = null;
        }
      }
    }

    void reloadOnFocus();

    window.addEventListener(
      "focus", reloadOnFocus
    );

    return () => {
      generation.current++;
      operation.current = null;

      window.removeEventListener(
        "focus", reloadOnFocus
      );
    };
  }, [token, apiClient]);

  useEffect(() => {
    if (!authorization) return;

    const remaining = Math.max(
      0,
      authorization.expiresAt - Date.now()
    );

    const timer = window.setTimeout(() => {
      setAuthorization(null);
    }, remaining);

    return () => window.clearTimeout(timer);
  }, [authorization]);

  async function perform(action) {
    if (
      !token ||
      operation.current !== null ||
      current?.denied
    ) return;

    if (
      action === "refresh" &&
      !policy.refresh
    ) return;

    if (
      action === "connect" &&
      !policy.reconnect
    ) return;

    const id = generation.current;

    operation.current = id;

    setBusy(true);
    setMessage("");
    setAuthorization(null);

    const headers = {
      Authorization:`Bearer ${token}`
    };

    try {
      if (action === "refresh") {
        const response = await apiClient.post(
          "/zalo/refresh-token",
          {},
          {headers, timeout:20000}
        );

        if (generation.current !== id) return;

        setMessage(refreshMessage(
          response.data?.status
        ));
      }

      if (action === "connect") {
        const body = policy.recoveryRef
          ? {
              recovery_evidence_ref:
                policy.recoveryRef
            }
          : {};

        const response = await apiClient.post(
          "/zalo/oa-connect/start",
          body,
          {headers, timeout:12000}
        );

        if (generation.current !== id) return;

        const result = validateOaAuthorization(
          response.data
        );

        if (!result) {
          throw new Error(
            "OA_AUTHORIZATION_UNCONFIRMED"
          );
        }

        setAuthorization({
          ...result,
          owner:token
        });

        setRecoveryRef("");

        setMessage(
          "Đã chuẩn bị phiên cấp quyền. " +
          "Mở trang Zalo và xác nhận đúng OA."
        );
      }
    } catch (error) {
      if (generation.current !== id) return;

      setAuthorization(null);

      if (action === "refresh") {
        setMessage(refreshMessage(
          error?.response?.data?.status
        ));
      } else {
        setMessage(
          "Chưa xác nhận được thao tác. " +
          "Kiểm tra quyền và trạng thái OA."
        );
      }
    } finally {
      if (generation.current === id) {
        await readStatus(id);
      }

      if (generation.current === id) {
        operation.current = null;
        setBusy(false);
      }
    }
  }

  if (!token || current?.denied) return null;

  const expiry = health?.expiry
    ? Date.parse(health.expiry)
    : NaN;

  const validExpiry = Number.isFinite(expiry);
  const expired = validExpiry && expiry <= Date.now();

  const usableLink =
    authorization?.owner === token &&
    Date.now() < authorization.expiresAt;

  return (
    <section style={panel}
      aria-label="Zalo OA Control Center">

      <div style={{
        display:"flex",
        alignItems:"center",
        justifyContent:"space-between",
        gap:12,
        flexWrap:"wrap"
      }}>
        <h2 style={{margin:0,fontSize:20}}>
          💬 Zalo OA Control Center
        </h2>

        <strong style={{
          color:health?.status === "healthy"
            ? "#4ade80"
            : health?.status === "warning"
              ? "#fbbf24"
              : "#f87171"
        }}>
          {health?.status?.toUpperCase()
            || "CHƯA XÁC MINH"}
        </strong>
      </div>

      <div style={{
        display:"grid",
        gridTemplateColumns:
          "repeat(auto-fit,minmax(210px,1fr))",
        gap:12,
        margin:"18px 0"
      }}>
        <div>
          <small>Trạng thái authority</small>
          <div>
            {phaseLabels[health?.phase]
              || "Chưa xác định"}
          </div>
        </div>

        <div>
          <small>Thời hạn token</small>
          <div style={{
            color:expired ? "#f87171" : "#fff"
          }}>
            {expired && "Đã hết hạn — "}
            {formatTime(health?.expiry)}
          </div>
        </div>

        <div>
          <small>Làm mới/kết nối thành công gần nhất</small>
          <div>{formatTime(health?.lastSuccess)}</div>
        </div>

        <div>
          <small>Lần xử lý gần nhất</small>
          <div>{formatTime(health?.lastAttempt)}</div>
        </div>
      </div>

      {!health && (
        <p style={{color:"#fbbf24"}}>
          Chưa xác nhận được OA Authority.
          Các thao tác token đang bị khóa.
        </p>
      )}

      {health?.phase === "IN_FLIGHT" && (
        <p style={{color:"#fbbf24"}}>
          Đang có tác vụ xử lý token.
          Không được cấp lại đồng thời.
        </p>
      )}

      {policy.recoveryInput && (
        <div style={{
          border:"1px solid #70532f",
          borderRadius:10,
          padding:12,
          marginBottom:14
        }}>
          <strong>Phục hồi nâng cao</strong>

          <p style={{color:"#fbbf24"}}>
            Authority đang HOLD. Cần mã recovery
            do operator có thẩm quyền cấp.
            Không thể tự mở khóa tại đây.
          </p>

          <input
            value={recoveryRef}
            disabled={busy}
            maxLength={36}
            autoComplete="off"
            spellCheck={false}
            onChange={e =>
              setRecoveryRef(e.target.value)}
            placeholder="Mã xác nhận recovery"
            style={{
              width:"100%",
              boxSizing:"border-box",
              background:"#101018",
              color:"#fff",
              padding:10,
              border:"1px solid #555",
              borderRadius:8
            }}
          />
        </div>
      )}

      <div style={{
        display:"flex",
        gap:10,
        flexWrap:"wrap"
      }}>
        <button
          type="button"
          style={buttonStyle}
          disabled={busy || !current}
          onClick={() => perform("status")}>
          Làm mới trạng thái
        </button>

        <button
          type="button"
          style={{
            ...buttonStyle,
            opacity:policy.refresh ? 1 : .5
          }}
          disabled={busy || !policy.refresh}
          onClick={() => {
            if (window.confirm(
              "Yêu cầu backend làm mới token Zalo OA?"
            )) void perform("refresh");
          }}>
          Làm mới token ngay
        </button>

        <button
          type="button"
          style={{
            ...buttonStyle,
            background:"#d55420",
            opacity:policy.reconnect ? 1 : .5
          }}
          disabled={busy || !policy.reconnect}
          onClick={() => {
            if (window.confirm(
              "Bắt đầu kết nối lại Zalo OA?"
            )) void perform("connect");
          }}>
          Kết nối lại Zalo OA
        </button>
      </div>

      {usableLink && (
        <div style={{marginTop:14}}>
          <a
            href={authorization.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={event => {
              if (
                authorization.owner !== token ||
                Date.now() >= authorization.expiresAt
              ) {
                event.preventDefault();
                setAuthorization(null);
              }
            }}
            style={{
              ...buttonStyle,
              display:"inline-block",
              background:"#d55420"
            }}>
            Mở trang cấp quyền Zalo
          </a>
          <p>
            Hoàn tất cấp quyền rồi quay lại
            Admin để kiểm tra trạng thái.
          </p>
        </div>
      )}

      {message && (
        <p role="status" aria-live="polite">
          {message}
        </p>
      )}

      <small style={{
        display:"block",
        marginTop:15,
        color:"#999"
      }}>
        Trạng thái do backend báo cáo,
        không thay thế xác minh kết nối provider.
        Không hiển thị Access Token,
        Refresh Token hoặc App Secret.
      </small>
    </section>
  );
}
