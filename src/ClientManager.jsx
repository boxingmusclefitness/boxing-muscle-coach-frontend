import { useState, useEffect, useRef } from "react";
import { auth, db, googleProvider, firebaseReady } from "./firebase.js";
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
} from "firebase/auth";
import { doc, onSnapshot, setDoc } from "firebase/firestore";

// ── LOCAL MIRROR ────────────────────────────────────────────────────────────
// Data lives in the cloud (Firestore), but we also keep a copy in this browser
// so the app opens instantly and survives offline. localStorage is the source
// for a one-time migration when you first sign in.
const STORE_KEY = "bm_clients_v1";

function loadLocal() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}
function saveLocal(clients) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(clients)); } catch { /* ignore */ }
}

// ── HELPERS ─────────────────────────────────────────────────────────────────
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => new Date().toISOString().slice(0, 10);

function fmtMoney(n) {
  const v = Number(n) || 0;
  return "$" + v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d)) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// ── ROOT: handles setup + auth, then renders the manager ─────────────────────
export default function ClientManager() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authErr, setAuthErr] = useState("");

  useEffect(() => {
    if (!firebaseReady) return;
    // Complete a redirect-based sign-in if one is in progress.
    getRedirectResult(auth).catch(e => setAuthErr(prettyAuthErr(e)));
    const unsub = onAuthStateChanged(auth, u => {
      setUser(u);
      setAuthChecked(true);
    });
    return unsub;
  }, []);

  async function login() {
    setAuthErr("");
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e) {
      // Installed apps / some mobile browsers block popups — fall back to redirect.
      if (["auth/popup-blocked", "auth/cancelled-popup-request", "auth/operation-not-supported-in-this-environment", "auth/popup-closed-by-user"].includes(e.code)) {
        try { await signInWithRedirect(auth, googleProvider); return; } catch (e2) { setAuthErr(prettyAuthErr(e2)); }
      } else {
        setAuthErr(prettyAuthErr(e));
      }
    }
  }

  if (!firebaseReady) return <SetupScreen />;
  if (!authChecked) return <CenterScreen><Spinner />Loading…</CenterScreen>;
  if (!user) return <SignInScreen onLogin={login} error={authErr} />;
  return <Manager user={user} onSignOut={() => signOut(auth)} />;
}

function prettyAuthErr(e) {
  if (!e) return "";
  if (e.code === "auth/unauthorized-domain")
    return "This website's address isn't authorized yet. Add it in Firebase → Authentication → Settings → Authorized domains.";
  return e.message || "Sign-in failed. Please try again.";
}

// ── MANAGER: the actual app, synced to Firestore ─────────────────────────────
function Manager({ user, onSignOut }) {
  const [clients, setClients] = useState(loadLocal);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [isNarrow, setIsNarrow] = useState(typeof window !== "undefined" && window.innerWidth < 760);
  const lastSaved = useRef(null);

  // Subscribe to this user's cloud document (real-time).
  useEffect(() => {
    const ref = doc(db, "users", user.uid);
    const unsub = onSnapshot(
      ref,
      snap => {
        if (snap.metadata.hasPendingWrites) return; // our own local write echoing back
        if (!snap.exists()) {
          // First time signing in: migrate whatever was saved locally on this device.
          const local = loadLocal();
          setClients(local);
          lastSaved.current = null; // force a write to create the cloud doc
          setLoaded(true);
          return;
        }
        const arr = snap.data().clients || [];
        setClients(arr);
        lastSaved.current = JSON.stringify(arr);
        setLoaded(true);
      },
      () => setLoaded(true)
    );
    return unsub;
  }, [user.uid]);

  // Persist changes to the cloud (debounced) + keep a local mirror.
  useEffect(() => {
    if (!loaded) return;
    saveLocal(clients);
    const json = JSON.stringify(clients);
    if (json === lastSaved.current) return;
    const t = setTimeout(() => {
      setDoc(doc(db, "users", user.uid), { clients, updatedAt: Date.now() }, { merge: true })
        .then(() => { lastSaved.current = json; })
        .catch(() => { /* Firestore retries automatically when back online */ });
    }, 400);
    return () => clearTimeout(t);
  }, [clients, loaded, user.uid]);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 760);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const selected = clients.find(c => c.id === selectedId) || null;

  // ── mutations ──────────────────────────────────────────────────────────────
  function updateClient(id, patch) {
    setClients(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));
  }
  function updateClientList(clientId, fn) {
    setClients(prev => prev.map(c => (c.id === clientId ? fn(c) : c)));
  }
  function addClient() {
    const name = newName.trim();
    if (!name) return;
    const client = { id: uid(), name, rate: Number(newRate) || 0, payments: [], sessions: [] };
    setClients(prev => [...prev, client]);
    setNewName(""); setNewRate(""); setSelectedId(client.id);
  }
  function deleteClient(id) {
    const c = clients.find(x => x.id === id);
    if (!window.confirm(`Delete ${c ? c.name : "this client"} and all their records? This can't be undone.`)) return;
    setClients(prev => prev.filter(x => x.id !== id));
    if (selectedId === id) setSelectedId(null);
  }
  function addPayment(clientId, date, amount) {
    updateClientList(clientId, c => ({
      ...c,
      payments: [...c.payments, { id: uid(), date, amount: Number(amount) || 0 }].sort((a, b) => (a.date < b.date ? 1 : -1)),
    }));
  }
  function deletePayment(clientId, payId) {
    updateClientList(clientId, c => ({ ...c, payments: c.payments.filter(p => p.id !== payId) }));
  }
  function addSession(clientId, date) {
    updateClientList(clientId, c => ({
      ...c,
      sessions: [...c.sessions, { id: uid(), date, done: false }].sort((a, b) => (a.date < b.date ? 1 : -1)),
    }));
  }
  function toggleSession(clientId, sessId) {
    updateClientList(clientId, c => ({
      ...c,
      sessions: c.sessions.map(s => (s.id === sessId ? { ...s, done: !s.done } : s)),
    }));
  }
  function updateSessionDate(clientId, sessId, date) {
    updateClientList(clientId, c => ({
      ...c,
      sessions: c.sessions.map(s => (s.id === sessId ? { ...s, date } : s)).sort((a, b) => (a.date < b.date ? 1 : -1)),
    }));
  }
  function deleteSession(clientId, sessId) {
    updateClientList(clientId, c => ({ ...c, sessions: c.sessions.filter(s => s.id !== sessId) }));
  }

  // ── export / import backups ──────────────────────────────────────────────────
  function exportData() {
    const blob = new Blob([JSON.stringify(clients, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `boxing-muscle-clients-${today()}.json`; a.click();
    URL.revokeObjectURL(url);
  }
  function importData(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data)) throw new Error("bad");
        if (!window.confirm("Import will replace all current data. Continue?")) return;
        setClients(data); setSelectedId(null);
      } catch { window.alert("That file isn't a valid client backup."); }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const totalRevenue = clients.reduce((s, c) => s + c.payments.reduce((p, x) => p + x.amount, 0), 0);
  const totalSessionsDone = clients.reduce((s, c) => s + c.sessions.filter(x => x.done).length, 0);

  const showList = !isNarrow || !selected;
  const showDetail = !isNarrow || !!selected;

  return (
    <>
      <GlobalStyle />
      <div style={S.app}>
        {/* Header */}
        <div style={S.header}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={S.logoIcon}>BM</div>
            <div>
              <div style={S.logoText}>Client Manager</div>
              <div style={S.logoSub} title={user.email}>{user.email}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={S.ghostBtn} onClick={exportData} title="Download a backup file">Export</button>
            <label style={{ ...S.ghostBtn, cursor: "pointer" }} title="Restore from a backup file">
              Import<input type="file" accept="application/json" onChange={importData} style={{ display: "none" }} />
            </label>
            <button style={S.ghostBtn} onClick={onSignOut}>Sign out</button>
          </div>
        </div>

        {/* Summary bar */}
        <div style={S.summary}>
          <Stat label="Clients" value={clients.length} />
          <Stat label="Total Collected" value={fmtMoney(totalRevenue)} accent />
          <Stat label="Sessions Done" value={totalSessionsDone} />
        </div>

        {!loaded ? (
          <CenterScreen><Spinner />Syncing your data…</CenterScreen>
        ) : (
          <div style={S.body}>
            {/* LIST */}
            {showList && (
              <div style={{ ...S.listCol, ...(isNarrow ? { width: "100%", borderRight: "none" } : {}) }}>
                <div style={S.addBox}>
                  <input style={S.input} placeholder="Client name" value={newName}
                    onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === "Enter" && addClient()} />
                  <div style={{ display: "flex", gap: 8 }}>
                    <input style={{ ...S.input, flex: 1 }} placeholder="Rate / session ($)" type="number" min="0"
                      value={newRate} onChange={e => setNewRate(e.target.value)} onKeyDown={e => e.key === "Enter" && addClient()} />
                    <button style={S.redBtn} onClick={addClient}>Add</button>
                  </div>
                </div>
                <div style={S.list}>
                  {clients.length === 0 && <div style={S.empty}>No clients yet. Add your first one above.</div>}
                  {clients.map(c => {
                    const paid = c.payments.reduce((s, x) => s + x.amount, 0);
                    const done = c.sessions.filter(s => s.done).length;
                    const active = c.id === selectedId;
                    return (
                      <button key={c.id} style={{ ...S.clientCard, ...(active ? S.clientCardActive : {}) }} onClick={() => setSelectedId(c.id)}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                          <span style={S.clientName}>{c.name}</span>
                          <span style={S.clientPaid}>{fmtMoney(paid)}</span>
                        </div>
                        <div style={S.clientMeta}>{done}/{c.sessions.length} sessions done · {fmtMoney(c.rate)}/session</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* DETAIL */}
            {showDetail && (
              <div style={S.detailCol}>
                {!selected ? (
                  <div style={S.placeholder}>Select a client to view payments & sessions.</div>
                ) : (
                  <ClientDetail
                    key={selected.id} client={selected} isNarrow={isNarrow}
                    onBack={() => setSelectedId(null)}
                    onRename={name => updateClient(selected.id, { name })}
                    onRate={rate => updateClient(selected.id, { rate: Number(rate) || 0 })}
                    onDelete={() => deleteClient(selected.id)}
                    onAddPayment={(d, a) => addPayment(selected.id, d, a)}
                    onDeletePayment={pid => deletePayment(selected.id, pid)}
                    onAddSession={d => addSession(selected.id, d)}
                    onToggleSession={sid => toggleSession(selected.id, sid)}
                    onSessionDate={(sid, d) => updateSessionDate(selected.id, sid, d)}
                    onDeleteSession={sid => deleteSession(selected.id, sid)}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

// ── DETAIL PANEL ────────────────────────────────────────────────────────────
function ClientDetail(props) {
  const {
    client, isNarrow, onBack, onRename, onRate, onDelete,
    onAddPayment, onDeletePayment, onAddSession, onToggleSession, onSessionDate, onDeleteSession,
  } = props;

  const [payDate, setPayDate] = useState(today);
  const [payAmount, setPayAmount] = useState("");
  const [sessDate, setSessDate] = useState(today);

  const totalPaid = client.payments.reduce((s, p) => s + p.amount, 0);
  const doneCount = client.sessions.filter(s => s.done).length;

  return (
    <div style={S.detail}>
      <div style={S.detailHeader}>
        {isNarrow && <button style={S.backBtn} onClick={onBack}>← All clients</button>}
        <input style={S.nameInput} value={client.name} onChange={e => onRename(e.target.value)} />
        <div style={S.rateRow}>
          <label style={S.rateLabel}>Rate / session</label>
          <span style={{ color: "#666" }}>$</span>
          <input style={S.rateInput} type="number" min="0" value={client.rate} onChange={e => onRate(e.target.value)} />
        </div>
      </div>

      <div style={S.sections}>
        {/* PAYMENTS */}
        <div style={S.section}>
          <div style={S.sectionHead}>
            <span style={S.sectionTitle}>Payments</span>
            <span style={S.sectionTotal}>{fmtMoney(totalPaid)} total</span>
          </div>
          <div style={S.rowForm}>
            <input style={{ ...S.input, flex: "1 1 130px" }} type="date" value={payDate} onChange={e => setPayDate(e.target.value)} />
            <input style={{ ...S.input, flex: "1 1 90px" }} type="number" min="0" placeholder="Amount" value={payAmount}
              onChange={e => setPayAmount(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && payAmount) { onAddPayment(payDate, payAmount); setPayAmount(""); } }} />
            <button style={S.redBtn} onClick={() => { if (!payAmount) return; onAddPayment(payDate, payAmount); setPayAmount(""); }}>Log</button>
          </div>
          {client.payments.length === 0 && <div style={S.emptySm}>No payments logged yet.</div>}
          {client.payments.map(p => (
            <div key={p.id} style={S.recordRow}>
              <span style={S.recordDate}>{fmtDate(p.date)}</span>
              <span style={S.recordAmount}>{fmtMoney(p.amount)}</span>
              <button style={S.delBtn} onClick={() => onDeletePayment(p.id)} title="Remove">×</button>
            </div>
          ))}
        </div>

        {/* SESSIONS */}
        <div style={S.section}>
          <div style={S.sectionHead}>
            <span style={S.sectionTitle}>Sessions</span>
            <span style={S.sectionTotal}>{doneCount}/{client.sessions.length} done</span>
          </div>
          <div style={S.rowForm}>
            <input style={{ ...S.input, flex: "1 1 130px" }} type="date" value={sessDate} onChange={e => setSessDate(e.target.value)} />
            <button style={S.redBtn} onClick={() => onAddSession(sessDate)}>Add session</button>
          </div>
          {client.sessions.length === 0 && <div style={S.emptySm}>No sessions added yet.</div>}
          {client.sessions.map(s => (
            <div key={s.id} style={{ ...S.recordRow, opacity: s.done ? 1 : 0.85 }}>
              <button style={{ ...S.checkbox, ...(s.done ? S.checkboxOn : {}) }} onClick={() => onToggleSession(s.id)}
                title={s.done ? "Mark as not done" : "Mark as done"} aria-label="Toggle session done">
                {s.done ? "✓" : ""}
              </button>
              <input style={S.sessDateInput} type="date" value={s.date} onChange={e => onSessionDate(s.id, e.target.value)} />
              <span style={{ ...S.sessTag, ...(s.done ? S.sessTagDone : {}) }}>{s.done ? "Done" : "Planned"}</span>
              <button style={S.delBtn} onClick={() => onDeleteSession(s.id)} title="Remove">×</button>
            </div>
          ))}
        </div>
      </div>

      <button style={S.deleteClientBtn} onClick={onDelete}>Delete client</button>
    </div>
  );
}

// ── SMALL PIECES ─────────────────────────────────────────────────────────────
function Stat({ label, value, accent }) {
  return (
    <div style={S.stat}>
      <div style={{ ...S.statValue, ...(accent ? { color: "#E8001D" } : {}) }}>{value}</div>
      <div style={S.statLabel}>{label}</div>
    </div>
  );
}

function CenterScreen({ children }) {
  return (
    <><GlobalStyle /><div style={S.center}>{children}</div></>
  );
}
function Spinner() {
  return <div style={S.spinner} />;
}

function SignInScreen({ onLogin, error }) {
  return (
    <><GlobalStyle />
      <div style={S.center}>
        <div style={S.card}>
          <div style={S.logoIcon}>BM</div>
          <div style={S.cardTitle}>Client Manager</div>
          <div style={S.cardSub}>Sign in to load your clients. Your data is private to your account and synced across your devices.</div>
          <button style={S.googleBtn} onClick={onLogin}>Sign in with Google</button>
          {error && <div style={S.err}>{error}</div>}
        </div>
      </div>
    </>
  );
}

function SetupScreen() {
  return (
    <><GlobalStyle />
      <div style={{ ...S.center, alignItems: "flex-start", overflowY: "auto" }}>
        <div style={{ ...S.card, maxWidth: 560, textAlign: "left", alignItems: "stretch", marginTop: 40 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={S.logoIcon}>BM</div>
            <div style={S.cardTitle}>Almost ready</div>
          </div>
          <div style={S.cardSub}>
            This app needs to be connected to your free Firebase database before it can save data.
            It's a quick one-time setup:
          </div>
          <ol style={{ color: "#CFCFCF", fontSize: 14, lineHeight: 1.8, paddingLeft: 20, margin: 0 }}>
            <li>Go to <b>console.firebase.google.com</b> and create a project.</li>
            <li>Add a <b>Web app</b> (the <b>&lt;/&gt;</b> icon) and copy the config it gives you.</li>
            <li>Turn on <b>Authentication → Google</b> and create a <b>Firestore Database</b>.</li>
            <li>Send that config to your developer to finish the connection.</li>
          </ol>
          <div style={{ ...S.cardSub, marginTop: 4 }}>
            Full step-by-step notes are in the file <code style={S.code}>src/firebase.js</code>.
          </div>
        </div>
      </div>
    </>
  );
}

function GlobalStyle() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500&display=swap');
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { background: #0A0A0A; font-family: 'DM Sans', sans-serif; }
      input:focus, button:focus, select:focus { outline: none; }
      input::placeholder { color: #666; }
      input[type="date"] { color-scheme: dark; }
      @keyframes spin { to { transform: rotate(360deg); } }
      ::-webkit-scrollbar { width: 5px; height: 5px; }
      ::-webkit-scrollbar-thumb { background: #2A2A2A; border-radius: 2px; }
    `}</style>
  );
}

// ── STYLES ──────────────────────────────────────────────────────────────────
const S = {
  app: { display: "flex", flexDirection: "column", minHeight: "100vh", maxWidth: 960, margin: "0 auto", background: "#0A0A0A", borderLeft: "1px solid #2A2A2A", borderRight: "1px solid #2A2A2A" },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid #2A2A2A", background: "#111", flexWrap: "wrap", gap: 10 },
  logoIcon: { width: 38, height: 38, background: "#E8001D", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, color: "white", flexShrink: 0 },
  logoText: { fontFamily: "'Bebas Neue',sans-serif", fontSize: 22, letterSpacing: "0.08em", color: "#F0F0F0", lineHeight: 1 },
  logoSub: { fontFamily: "'DM Mono',monospace", fontSize: 10, color: "#E8001D", letterSpacing: "0.08em", lineHeight: 1, marginTop: 4, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  ghostBtn: { padding: "8px 14px", background: "transparent", border: "1px solid #2A2A2A", color: "#F0F0F0", fontFamily: "'DM Mono',monospace", fontSize: 11, letterSpacing: "0.05em", cursor: "pointer", borderRadius: 1 },

  summary: { display: "flex", borderBottom: "1px solid #2A2A2A", background: "#0D0D0D" },
  stat: { flex: 1, padding: "14px 20px", borderRight: "1px solid #1A1A1A" },
  statValue: { fontFamily: "'Bebas Neue',sans-serif", fontSize: 26, color: "#F0F0F0", lineHeight: 1 },
  statLabel: { fontFamily: "'DM Mono',monospace", fontSize: 10, color: "#666", letterSpacing: "0.12em", textTransform: "uppercase", marginTop: 4 },

  body: { display: "flex", flex: 1, minHeight: 0 },
  listCol: { width: 320, flexShrink: 0, borderRight: "1px solid #2A2A2A", display: "flex", flexDirection: "column", background: "#0A0A0A" },
  addBox: { padding: 14, borderBottom: "1px solid #1A1A1A", display: "flex", flexDirection: "column", gap: 8 },
  list: { flex: 1, overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 8 },
  empty: { color: "#555", fontSize: 13, textAlign: "center", padding: "30px 16px", lineHeight: 1.6 },
  clientCard: { textAlign: "left", background: "#111", border: "1px solid #1F1F1F", borderLeft: "2px solid #1F1F1F", padding: "12px 14px", cursor: "pointer", borderRadius: 2, display: "flex", flexDirection: "column", gap: 5, transition: "border-color .15s" },
  clientCardActive: { borderColor: "#E8001D", borderLeft: "2px solid #E8001D", background: "#161011" },
  clientName: { fontFamily: "'DM Sans',sans-serif", fontSize: 15, fontWeight: 500, color: "#F0F0F0" },
  clientPaid: { fontFamily: "'DM Mono',monospace", fontSize: 13, color: "#22c55e" },
  clientMeta: { fontFamily: "'DM Mono',monospace", fontSize: 10.5, color: "#777", letterSpacing: "0.03em" },

  detailCol: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: "#0A0A0A" },
  placeholder: { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#555", fontSize: 14, padding: 40, textAlign: "center" },
  detail: { display: "flex", flexDirection: "column", padding: 20, gap: 20 },
  detailHeader: { display: "flex", flexDirection: "column", gap: 12, paddingBottom: 16, borderBottom: "1px solid #1F1F1F" },
  backBtn: { alignSelf: "flex-start", background: "transparent", border: "none", color: "#E8001D", fontFamily: "'DM Mono',monospace", fontSize: 12, cursor: "pointer", padding: 0 },
  nameInput: { background: "transparent", border: "none", borderBottom: "1px solid #2A2A2A", color: "#F0F0F0", fontFamily: "'Bebas Neue',sans-serif", fontSize: 30, letterSpacing: "0.04em", padding: "4px 0" },
  rateRow: { display: "flex", alignItems: "center", gap: 8 },
  rateLabel: { fontFamily: "'DM Mono',monospace", fontSize: 11, color: "#777", letterSpacing: "0.1em", textTransform: "uppercase", marginRight: 4 },
  rateInput: { width: 90, background: "#111", border: "1px solid #2A2A2A", color: "#F0F0F0", fontFamily: "'DM Mono',monospace", fontSize: 14, padding: "6px 10px", borderRadius: 1 },

  sections: { display: "flex", gap: 20, flexWrap: "wrap" },
  section: { flex: "1 1 300px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 },
  sectionHead: { display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "2px solid #E8001D", paddingBottom: 6 },
  sectionTitle: { fontFamily: "'Bebas Neue',sans-serif", fontSize: 20, letterSpacing: "0.06em", color: "#F0F0F0" },
  sectionTotal: { fontFamily: "'DM Mono',monospace", fontSize: 12, color: "#999" },
  rowForm: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 4 },
  input: { background: "#111", border: "1px solid #2A2A2A", color: "#F0F0F0", fontFamily: "'DM Sans',sans-serif", fontSize: 14, padding: "10px 12px", borderRadius: 1 },
  redBtn: { padding: "10px 16px", background: "#E8001D", color: "white", border: "none", fontFamily: "'Bebas Neue',sans-serif", fontSize: 15, letterSpacing: "0.08em", cursor: "pointer", borderRadius: 1, flexShrink: 0 },
  emptySm: { color: "#555", fontSize: 12.5, padding: "8px 2px" },
  recordRow: { display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", background: "#0F0F0F", border: "1px solid #1A1A1A", borderRadius: 2 },
  recordDate: { flex: 1, fontFamily: "'DM Mono',monospace", fontSize: 12.5, color: "#CFCFCF" },
  recordAmount: { fontFamily: "'DM Mono',monospace", fontSize: 13, color: "#22c55e" },
  checkbox: { width: 24, height: 24, flexShrink: 0, background: "#0A0A0A", border: "1.5px solid #444", color: "white", borderRadius: 3, cursor: "pointer", fontSize: 14, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center", transition: "all .12s" },
  checkboxOn: { background: "#E8001D", borderColor: "#E8001D" },
  sessDateInput: { flex: 1, background: "transparent", border: "none", color: "#CFCFCF", fontFamily: "'DM Mono',monospace", fontSize: 12.5, padding: "2px 0" },
  sessTag: { fontFamily: "'DM Mono',monospace", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "#777", border: "1px solid #2A2A2A", padding: "2px 7px", borderRadius: 10 },
  sessTagDone: { color: "#22c55e", borderColor: "rgba(34,197,94,0.4)" },
  delBtn: { background: "transparent", border: "none", color: "#555", fontSize: 20, lineHeight: 1, cursor: "pointer", padding: "0 2px", flexShrink: 0 },
  deleteClientBtn: { alignSelf: "flex-start", marginTop: 6, padding: "9px 16px", background: "transparent", border: "1px solid #3A1518", color: "#E8001D", fontFamily: "'DM Mono',monospace", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", cursor: "pointer", borderRadius: 1 },

  // auth / setup / loading
  center: { minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 24, color: "#999", fontSize: 14, fontFamily: "'DM Sans',sans-serif" },
  card: { display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center", background: "#111", border: "1px solid #2A2A2A", borderTop: "2px solid #E8001D", padding: 32, borderRadius: 3, maxWidth: 380, width: "100%" },
  cardTitle: { fontFamily: "'Bebas Neue',sans-serif", fontSize: 30, letterSpacing: "0.05em", color: "#F0F0F0", lineHeight: 1 },
  cardSub: { fontSize: 13.5, color: "#999", lineHeight: 1.6 },
  googleBtn: { padding: "12px 22px", background: "#E8001D", color: "white", border: "none", fontFamily: "'Bebas Neue',sans-serif", fontSize: 17, letterSpacing: "0.08em", cursor: "pointer", borderRadius: 2, marginTop: 4 },
  err: { fontSize: 12, color: "#E8001D", fontFamily: "'DM Mono',monospace", lineHeight: 1.5 },
  code: { background: "#0A0A0A", border: "1px solid #2A2A2A", padding: "1px 6px", borderRadius: 3, fontFamily: "'DM Mono',monospace", fontSize: 12 },
  spinner: { width: 26, height: 26, border: "3px solid #2A2A2A", borderTopColor: "#E8001D", borderRadius: "50%", animation: "spin .8s linear infinite" },
};
