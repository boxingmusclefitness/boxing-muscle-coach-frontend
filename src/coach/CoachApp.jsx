import { useState, useEffect, useCallback } from "react";
import "./coach.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";
const KEY_STORE = "bm_coach_key";

// ── API helper ────────────────────────────────────────────────────────────────
function makeApi(key, onAuthFail) {
  return async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(`${API_URL}/api/coach${path}`, {
      method,
      headers: {
        "x-coach-key": key,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      onAuthFail();
      throw new Error("Unauthorized");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  };
}

const euro = (n) => "€" + Number(n || 0).toLocaleString("en-IE", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// ════════════════════════════════════════════════════════════════════════════
export default function CoachApp() {
  const [key, setKey] = useState(() => localStorage.getItem(KEY_STORE) || "");
  const [authed, setAuthed] = useState(false);
  const [checking, setChecking] = useState(!!key);

  const logout = useCallback(() => {
    localStorage.removeItem(KEY_STORE);
    setKey("");
    setAuthed(false);
    setChecking(false);
  }, []);

  // Verify a stored key on load.
  useEffect(() => {
    if (!key) return;
    const api = makeApi(key, logout);
    api("/stats")
      .then(() => setAuthed(true))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, [key, logout]);

  if (checking) return <div className="bm-splash">Loading…</div>;
  if (!authed)
    return (
      <Login
        onLogin={(k) => {
          localStorage.setItem(KEY_STORE, k);
          setKey(k);
          setAuthed(true);
          setChecking(false);
        }}
      />
    );
  return <Dashboard key={key} apiKey={key} onLogout={logout} />;
}

// ── LOGIN ─────────────────────────────────────────────────────────────────────
function Login({ onLogin }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`${API_URL}/api/coach/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pw }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Wrong password");
      }
      onLogin(pw);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bm-login">
      <div className="bm-login-card">
        <div className="bm-logo">BM</div>
        <h1>Coach</h1>
        <p className="bm-sub">Client manager</p>
        <form onSubmit={submit}>
          <input
            type="password"
            inputMode="text"
            placeholder="Password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            autoFocus
          />
          {err && <div className="bm-error">{err}</div>}
          <button disabled={busy || !pw}>{busy ? "…" : "Enter"}</button>
        </form>
      </div>
    </div>
  );
}

// ── DASHBOARD ───────────────────────────────────────────────────────────────
function Dashboard({ apiKey, onLogout }) {
  const [api] = useState(() => makeApi(apiKey, onLogout));
  const [clients, setClients] = useState([]);
  const [stats, setStats] = useState({ totalPaid: 0, totalSessions: 0, activeClients: 0 });
  const [selected, setSelected] = useState(null); // client id
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const [cl, st] = await Promise.all([api("/clients"), api("/stats")]);
    setClients(cl);
    setStats(st);
    setLoading(false);
  }, [api]);

  useEffect(() => {
    refresh().catch(() => setLoading(false));
  }, [refresh]);

  const filtered = clients.filter((c) =>
    [c.name, c.email, c.phone].join(" ").toLowerCase().includes(q.toLowerCase())
  );

  if (selected) {
    return (
      <ClientDetail
        api={api}
        id={selected}
        onBack={() => {
          setSelected(null);
          refresh();
        }}
        onChanged={refresh}
      />
    );
  }

  return (
    <div className="bm-app">
      <header className="bm-header">
        <div>
          <div className="bm-logo sm">BM</div>
        </div>
        <h1>Clients</h1>
        <button className="bm-logout" onClick={onLogout} title="Log out">⎋</button>
      </header>

      <div className="bm-stats">
        <Stat label="Clients" value={stats.activeClients} />
        <Stat label="Collected" value={euro(stats.totalPaid)} />
        <Stat label="Sessions" value={stats.totalSessions} />
      </div>

      <div className="bm-searchbar">
        <input placeholder="Search clients…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {loading ? (
        <div className="bm-empty">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="bm-empty">
          {clients.length === 0 ? "No clients yet. Tap + to add your first." : "No matches."}
        </div>
      ) : (
        <ul className="bm-list">
          {filtered.map((c) => (
            <li key={c.id} className="bm-card" onClick={() => setSelected(c.id)}>
              <div className="bm-card-main">
                <span className="bm-name">{c.name}</span>
                {c.phone && <span className="bm-contact">{c.phone}</span>}
              </div>
              <div className="bm-card-nums">
                <span className="bm-paid">{euro(c.paid)}</span>
                <span className="bm-sessions">{c.sessionsDone} sess.</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      <button className="bm-fab" onClick={() => setAdding(true)}>+</button>

      {adding && (
        <AddClient
          api={api}
          onClose={() => setAdding(false)}
          onCreated={(c) => {
            setAdding(false);
            refresh();
            setSelected(c.id);
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="bm-stat">
      <div className="bm-stat-value">{value}</div>
      <div className="bm-stat-label">{label}</div>
    </div>
  );
}

// ── ADD CLIENT ────────────────────────────────────────────────────────────────
function AddClient({ api, onClose, onCreated }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const c = await api("/clients", { method: "POST", body: f });
      onCreated(c);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  return (
    <Sheet title="New client" onClose={onClose}>
      <form onSubmit={submit} className="bm-form">
        <label>Name *<input value={f.name} onChange={set("name")} autoFocus /></label>
        <label>Phone<input value={f.phone} onChange={set("phone")} inputMode="tel" /></label>
        <label>Email<input value={f.email} onChange={set("email")} inputMode="email" /></label>
        <label>Notes<textarea value={f.notes} onChange={set("notes")} rows={2} /></label>
        {err && <div className="bm-error">{err}</div>}
        <button className="bm-primary" disabled={busy || !f.name.trim()}>
          {busy ? "…" : "Add client"}
        </button>
      </form>
    </Sheet>
  );
}

// ── CLIENT DETAIL ─────────────────────────────────────────────────────────────
function ClientDetail({ api, id, onBack, onChanged }) {
  const [c, setC] = useState(null);
  const [err, setErr] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(() => {
    api(`/clients/${id}`).then(setC).catch((e) => setErr(e.message));
  }, [api, id]);

  useEffect(load, [load]);

  async function adjustSession(delta) {
    const updated = await api(`/clients/${id}/session`, { method: "POST", body: { delta } });
    setC(updated);
    onChanged();
  }

  async function removeTx(txId) {
    if (!confirm("Delete this entry?")) return;
    const updated = await api(`/transactions/${txId}`, { method: "DELETE" });
    setC(updated);
    onChanged();
  }

  if (err) return <div className="bm-app"><div className="bm-empty">{err}</div></div>;
  if (!c) return <div className="bm-app"><div className="bm-empty">Loading…</div></div>;

  return (
    <div className="bm-app">
      <header className="bm-header">
        <button className="bm-back" onClick={onBack}>‹</button>
        <h1 className="bm-ellipsis">{c.name}</h1>
        <button className="bm-logout" onClick={() => setEditOpen(true)} title="Edit">✎</button>
      </header>

      <div className="bm-detail-contact">
        {c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>}
        {c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
      </div>

      <div className="bm-detail-tiles">
        <div className="bm-tile">
          <div className="bm-tile-value">{euro(c.paid)}</div>
          <div className="bm-tile-label">Total paid</div>
        </div>
        <div className="bm-tile">
          <div className="bm-tile-value">{c.sessionsDone}</div>
          <div className="bm-tile-label">Sessions done</div>
        </div>
      </div>

      <div className="bm-section-title">Sessions</div>
      <div className="bm-stepper">
        <button onClick={() => adjustSession(-1)} className="bm-step minus">−</button>
        <span className="bm-step-count">{c.sessionsDone}</span>
        <button onClick={() => adjustSession(1)} className="bm-step plus">+</button>
      </div>
      <div className="bm-step-row">
        <button onClick={() => adjustSession(5)}>+5</button>
        <button onClick={() => adjustSession(10)}>+10</button>
        <button onClick={() => adjustSession(-5)}>−5</button>
      </div>

      <div className="bm-section-title">
        Payments & history
        <button className="bm-add-pay" onClick={() => setPayOpen(true)}>+ Payment</button>
      </div>

      {c.transactions.length === 0 ? (
        <div className="bm-empty sm">No activity yet.</div>
      ) : (
        <ul className="bm-ledger">
          {c.transactions.map((t) => (
            <li key={t.id} className="bm-ledger-row">
              <div className="bm-ledger-main">
                <span className="bm-ledger-label">
                  {t.type === "payment"
                    ? t.service || "Payment"
                    : `${t.sessions > 0 ? "+" : ""}${t.sessions} session${Math.abs(t.sessions) !== 1 ? "s" : ""}`}
                  {t.source === "jotform" && <span className="bm-tag">JotForm</span>}
                </span>
                <span className="bm-ledger-sub">
                  {fmtDate(t.created_at)}
                  {t.note ? ` · ${t.note}` : ""}
                </span>
              </div>
              <div className="bm-ledger-right">
                {t.type === "payment" && <span className="bm-ledger-amt">{euro(t.amount)}</span>}
                <button className="bm-del" onClick={() => removeTx(t.id)}>✕</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {payOpen && (
        <AddPayment
          onClose={() => setPayOpen(false)}
          onSubmit={async (body) => {
            const updated = await api(`/clients/${id}/payment`, { method: "POST", body });
            setC(updated);
            onChanged();
            setPayOpen(false);
          }}
        />
      )}
      {editOpen && (
        <EditClient
          client={c}
          onClose={() => setEditOpen(false)}
          onSave={async (body) => {
            const updated = await api(`/clients/${id}`, { method: "PATCH", body });
            setC({ ...updated, transactions: c.transactions });
            onChanged();
            setEditOpen(false);
          }}
        />
      )}
    </div>
  );
}

// ── ADD PAYMENT ─────────────────────────────────────────────────────────────
function AddPayment({ onClose, onSubmit }) {
  const [amount, setAmount] = useState("");
  const [service, setService] = useState("Boxing session");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await onSubmit({ amount: Number(amount), service, note });
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  return (
    <Sheet title="Add payment" onClose={onClose}>
      <form onSubmit={submit} className="bm-form">
        <label>Amount (€) *
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" autoFocus placeholder="50" />
        </label>
        <div className="bm-chips">
          {[20, 30, 50, 100].map((v) => (
            <button type="button" key={v} onClick={() => setAmount(String(v))}>€{v}</button>
          ))}
        </div>
        <label>Service<input value={service} onChange={(e) => setService(e.target.value)} /></label>
        <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {err && <div className="bm-error">{err}</div>}
        <button className="bm-primary" disabled={busy || !amount}>{busy ? "…" : "Save payment"}</button>
      </form>
    </Sheet>
  );
}

// ── EDIT CLIENT ───────────────────────────────────────────────────────────────
function EditClient({ client, onClose, onSave }) {
  const [f, setF] = useState({
    name: client.name || "",
    email: client.email || "",
    phone: client.phone || "",
    notes: client.notes || "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <Sheet title="Edit client" onClose={onClose}>
      <form
        className="bm-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await onSave(f).catch(() => setBusy(false));
        }}
      >
        <label>Name<input value={f.name} onChange={set("name")} /></label>
        <label>Phone<input value={f.phone} onChange={set("phone")} inputMode="tel" /></label>
        <label>Email<input value={f.email} onChange={set("email")} inputMode="email" /></label>
        <label>Notes<textarea value={f.notes} onChange={set("notes")} rows={2} /></label>
        <button className="bm-primary" disabled={busy}>{busy ? "…" : "Save"}</button>
        <button type="button" className="bm-archive" onClick={() => onSave({ archived: 1 })}>
          Archive client
        </button>
      </form>
    </Sheet>
  );
}

// ── SHEET (bottom modal) ──────────────────────────────────────────────────────
function Sheet({ title, children, onClose }) {
  return (
    <div className="bm-sheet-backdrop" onClick={onClose}>
      <div className="bm-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="bm-sheet-head">
          <h2>{title}</h2>
          <button onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
