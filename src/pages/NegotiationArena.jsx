import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Activity, ArrowUpRight, Bot, Brain, CheckCircle2, Clock3, Handshake, MessageSquare, RotateCcw, Send, Sparkles, Target, Trophy, Users, XCircle, Zap } from "lucide-react";
import { runNegotiation, buildPayload } from "../api";
import "./NegotiationArena.css";

const FALLBACK_AGENTS = [
  { id: "f1", name: "Alex Morgan", personality: "Aggressive", minimum: "75000", maximum: "120000", communication: "Direct and assertive" },
  { id: "f2", name: "Sarah Chen", personality: "Collaborative", minimum: "50000", maximum: "85000", communication: "Friendly and cooperative" },
  { id: "f3", name: "James Wilson", personality: "Risk-Averse", minimum: "60000", maximum: "90000", communication: "Analytical and cautious" },
];
function loadAgents() {
  try {
    const saved = JSON.parse(localStorage.getItem("negotiation-agents") || "null");
    if (Array.isArray(saved) && saved.length >= 2) return saved;
  } catch { /* ignore invalid storage */ }
  return FALLBACK_AGENTS;
}
const WELCOME = { speaker: "Negotiation assistant", message: "Welcome to the arena. Start an AI negotiation or send a practice message.", type: "system", action: "READY" };
const money = (value) => value == null || value === "" || !Number.isFinite(Number(value)) ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value));
const actionText = (value) => String(value || "UPDATE").replaceAll("_", " ").toLowerCase();
function stanceFor(turn) {
  const action = String(turn.stance || turn.action || "").toLowerCase();
  if (action.includes("accept") || action.includes("agree")) return { label: "Willing to agree", tone: "positive" };
  if (action.includes("reject") || action.includes("break")) return { label: "Firm / rejecting", tone: "negative" };
  if (action.includes("counter") || action.includes("offer")) return { label: "Negotiating", tone: "warning" };
  return { label: "Position stated", tone: "neutral" };
}
function normalizeTurn(turn, index, buyerAgent, sellerAgent) {
  const buyer = String(turn.speaker || "").toLowerCase() === "buyer";
  return {
    id: index, speaker: buyer ? "Buyer" : "Seller",
    agentName: (buyer ? buyerAgent : sellerAgent)?.name || (buyer ? "Buyer agent" : "Seller agent"),
    message: turn.message || turn.text || "No message was returned.",
    offer: turn.offer ?? null, action: turn.action || "UPDATE",
    reasoning: turn.reasoning || turn.analysis || turn.explanation || "",
    stance: stanceFor(turn), type: buyer ? "buyer" : "seller",
  };
}

export default function NegotiationArena() {
  const navigate = useNavigate();
  const [simulation] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("active-negotiation-simulation")); }
    catch { return null; }
  });
  const [agents] = useState(loadAgents);
  const [buyerId, setBuyerId] = useState(String(agents[0].id));
  const [sellerId, setSellerId] = useState(String(agents[1].id));
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [aiRun, setAiRun] = useState(false);
  const [round, setRound] = useState(1);
  const [offer, setOffer] = useState(50000);
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState([WELCOME]);
  const [status, setStatus] = useState("Negotiation in progress");
  const [maxRounds, setMaxRounds] = useState(simulation?.rounds || 5);
  const scenario = simulation?.scenario || "Salary Negotiation";
  const mode = simulation?.mode || "human";
  const inProgress = status === "Negotiation in progress";
  const buyerAgent = agents.find((agent) => String(agent.id) === buyerId);
  const sellerAgent = agents.find((agent) => String(agent.id) === sellerId);
  const turns = history.filter((item) => item.type === "buyer" || item.type === "seller");
  const offers = turns.map((item) => Number(item.offer)).filter(Number.isFinite);
  const latestOffer = offers.length ? offers[offers.length - 1] : Number(offer);
  const concession = offers.length > 1 ? Math.abs(offers[offers.length - 1] - offers[offers.length - 2]) : 0;
  const progress = Math.min(100, (Math.min(round, maxRounds) / maxRounds) * 100);
  const actionCounts = useMemo(() => turns.reduce((counts, item) => {
    const action = String(item.action || "").toLowerCase();
    if (action.includes("accept") || action.includes("agree")) counts.accept++;
    else if (action.includes("reject") || action.includes("break")) counts.reject++;
    else if (action.includes("counter")) counts.counter++;
    return counts;
  }, { accept: 0, reject: 0, counter: 0 }), [turns]);

  const sendMessage = () => {
    if (!message.trim() || !inProgress) return;
    setHistory((previous) => [...previous,
      { id: previous.length, speaker: "You", agentName: "You", message: message.trim(), offer: Number.isFinite(Number(offer)) ? Number(offer) : null, action: "MESSAGE", type: "buyer", stance: { label: "Position stated", tone: "neutral" } },
      { id: previous.length + 1, speaker: "AI assistant", agentName: "Practice partner", message: Number(offer) >= 55000 ? "That proposal is worth discussing. Could we refine the terms?" : "Thanks for the proposal. Could you improve the offer so we can explore common ground?", offer: null, action: "COUNTER", type: "seller", stance: { label: "Negotiating", tone: "warning" } }
    ]);
    setMessage("");
    setRound((previous) => { const next = previous + 1; if (next > maxRounds) setStatus("Maximum rounds reached"); return next; });
  };

  const runAiNegotiation = async () => {
    setError("");
    if (!buyerAgent || !sellerAgent || buyerId === sellerId) { setError("Choose two different agents: one Buyer and one Seller."); return; }
    const limits = [buyerAgent.minimum, buyerAgent.maximum, sellerAgent.minimum, sellerAgent.maximum].map(Number);
    if (limits.some((number) => !Number.isFinite(number) || number <= 0) || Number(buyerAgent.minimum) > Number(buyerAgent.maximum) || Number(sellerAgent.minimum) > Number(sellerAgent.maximum)) {
      setError("Check the agents' minimum and maximum values in Agent Configuration."); return;
    }
    setRunning(true); setAiRun(true); setStatus("Negotiation in progress");
    setHistory([{ ...WELCOME, message: "Buyer and Seller agents are negotiating. Waiting for the backend transcript…" }]);
    try {
      const result = await runNegotiation(buildPayload({ scenario, buyerAgent, sellerAgent, maxRounds }));
      const transcript = (result.history || []).map((turn, index) => normalizeTurn(turn, index, buyerAgent, sellerAgent));
      const agreed = result.status === "AGREEMENT_REACHED";
      const finalOffer = result.final_offer ?? null;
      const summary = { id: transcript.length, speaker: "Arena", agentName: "Session summary", message: agreed ? "Agreement reached" + (finalOffer != null ? " at " + money(finalOffer) : "") + "." : "Negotiation ended: " + (result.termination_reason || result.status || "No agreement") + ".", offer: finalOffer, action: agreed ? "AGREEMENT_REACHED" : "SESSION_ENDED", type: "system" };
      const fullHistory = [...transcript, summary];
      const completedRounds = result.current_round || transcript.length || 0;
      setHistory(fullHistory); setRound(completedRounds); setMaxRounds(result.max_rounds || maxRounds);
      if (finalOffer != null) setOffer(Number(finalOffer));
      setStatus(agreed ? "Agreement reached" : "Negotiation ended");
      sessionStorage.setItem("negotiation-result", JSON.stringify({
        scenario, outcome: agreed ? "Agreement reached" : "No agreement", score: agreed ? 85 : 40,
        rounds: completedRounds, mode: "ai", completedAt: new Date().toISOString(),
        finalOffer: finalOffer != null ? Number(finalOffer) : null, conversation: fullHistory, demo: false,
      }));
    } catch (err) {
      setError(/503|high demand|UNAVAILABLE/i.test(err.message) ? "Gemini is busy right now. Wait a few minutes and try again." : err.message || "Could not reach the backend. Check that it is running on port 8000.");
      setHistory([WELCOME]); setAiRun(false);
    } finally { setRunning(false); }
  };

  const acceptAgreement = () => {
    if (!inProgress) return;
    const finalResult = { scenario, outcome: "Agreement reached", score: 85, rounds: Math.min(round, maxRounds), mode, completedAt: new Date().toISOString(), finalOffer: Number(offer), conversation: history, demo: true };
    sessionStorage.setItem("negotiation-result", JSON.stringify(finalResult));
    setStatus("Agreement reached");
    setHistory((previous) => [...previous, { id: previous.length, speaker: "Arena", agentName: "Session summary", message: "Practice agreement recorded at " + money(offer) + ".", offer: Number(offer), action: "AGREEMENT_REACHED", type: "system" }]);
  };
  const reset = () => {
    setRound(1); setOffer(50000); setMessage(""); setError(""); setAiRun(false);
    setStatus("Negotiation in progress"); setMaxRounds(simulation?.rounds || 5);
    setHistory([WELCOME]); sessionStorage.removeItem("negotiation-result");
  };

  return (
    <main className="pactora-arena">
      <header className="pa-header">
        <div><div className="pa-eyebrow"><Sparkles size={14} /> LIVE TRAINING WORKSPACE</div><h1>Negotiation Arena</h1><p>Watch strategic decisions unfold, track offers, and practice reaching an agreement.</p></div>
        <div className={"pa-live-pill " + (running ? "is-running" : "")}><span />{running ? "NEGOTIATION RUNNING" : aiRun ? "GEMINI AI vs AI" : "PRACTICE SESSION"}</div>
      </header>
      <section className="pa-session-strip">
        <div><span>SCENARIO</span><strong>{scenario}</strong></div>
        <div><span>SESSION MODE</span><strong>{aiRun ? "AI vs AI · Gemini" : mode === "human" ? "Human vs AI" : "AI vs AI demo"}</strong></div>
        <div><span>ROUND</span><strong>{Math.min(round, maxRounds)} <small>/ {maxRounds}</small></strong></div>
        <div><span>STATUS</span><strong className="pa-status-text">{status}</strong></div>
      </section>
      {error && <div className="pa-error" role="alert"><XCircle size={18} />{error}</div>}
      <div className="pa-dashboard">
        <section className="pa-main-column">
          <div className="pa-panel pa-transcript-panel">
            <div className="pa-panel-heading"><div><span className="pa-section-kicker">THE DISCUSSION</span><h2><MessageSquare size={19} /> Negotiation transcript</h2></div><span className="pa-round-chip"><Clock3 size={14} /> Round {Math.min(round, maxRounds)}</span></div>
            <div className="pa-transcript">
              {history.map((item, index) => {
                const system = item.type === "system";
                const side = item.type === "buyer" ? "buyer" : item.type === "seller" ? "seller" : "system";
                const stance = item.stance || stanceFor(item);
                return <article className={"pa-turn pa-turn-" + side} key={item.id ?? index}>
                  {system ? <div className="pa-system-event"><Zap size={15} /><span>{item.message || item.text}</span></div> : <>
                    <div className="pa-avatar">{side === "buyer" ? <Users size={17} /> : <Bot size={17} />}</div>
                    <div className="pa-turn-content">
                      <div className="pa-turn-meta"><strong>{item.agentName || item.speaker}</strong><span className={"pa-stance pa-" + stance.tone}>{stance.label}</span></div>
                      <div className="pa-bubble"><p>{item.message || item.text}</p>{item.offer != null && <div className="pa-offer-tag"><Target size={13} /> Offer: {money(item.offer)}</div>}{item.action && <div className="pa-action-label">{actionText(item.action)}</div>}</div>
                      {item.reasoning && <details className="pa-reasoning"><summary><Brain size={14} /> View agent reasoning</summary><p>{item.reasoning}</p></details>}
                    </div>
                  </>}
                </article>;
              })}
              {running && <div className="pa-thinking"><span /><span /><span /> Agents are thinking…</div>}
            </div>
            {inProgress && !aiRun && <form className="pa-composer" onSubmit={(event) => { event.preventDefault(); sendMessage(); }}>
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder="Write your offer, response, or negotiation point…" aria-label="Negotiation message" />
              <button type="submit" disabled={!message.trim()}><Send size={16} /> Send</button>
            </form>}
            {status === "Agreement reached" && <div className="pa-result-banner success"><Trophy size={20} /><div><strong>Agreement reached</strong><span>The session result has been saved.</span></div></div>}
            {(status === "Negotiation ended" || status === "Maximum rounds reached") && <div className="pa-result-banner neutral"><Activity size={20} /><div><strong>{status}</strong><span>{status === "Negotiation ended" ? "No agreement was reached in this session." : "The round limit has been reached."}</span></div></div>}
          </div>
          <div className="pa-metrics-grid">
            <div className="pa-panel pa-metric-card"><span>OFFERS EXCHANGED</span><strong>{offers.length}</strong><small><MessageSquare size={13} /> Recorded in transcript</small></div>
            <div className="pa-panel pa-metric-card"><span>LATEST OFFER</span><strong>{money(latestOffer)}</strong><small><Target size={13} /> Most recent numeric offer</small></div>
            <div className="pa-panel pa-metric-card"><span>LAST OFFER MOVEMENT</span><strong>{concession ? money(concession) : "—"}</strong><small>{concession ? "Difference between last two offers" : "Waiting for another offer"}</small></div>
          </div>
        </section>
        <aside className="pa-side-column">
          <section className="pa-panel pa-agent-panel">
            <div className="pa-panel-heading"><div><span className="pa-section-kicker">CONFIGURATION</span><h2><Users size={18} /> Agent matchup</h2></div></div>
            <label htmlFor="pa-buyer">Buyer agent</label>
            <select id="pa-buyer" value={buyerId} onChange={(event) => setBuyerId(event.target.value)} disabled={running}>{agents.map((agent) => <option key={agent.id} value={String(agent.id)}>{agent.name} · {agent.personality}</option>)}</select>
            <div className="pa-agent-range"><span>Budget range</span><strong>{money(buyerAgent?.minimum)} – {money(buyerAgent?.maximum)}</strong></div>
            <div className="pa-match-divider"><span>VS</span></div>
            <label htmlFor="pa-seller">Seller agent</label>
            <select id="pa-seller" value={sellerId} onChange={(event) => setSellerId(event.target.value)} disabled={running}>{agents.map((agent) => <option key={agent.id} value={String(agent.id)}>{agent.name} · {agent.personality}</option>)}</select>
            <div className="pa-agent-range"><span>Reservation range</span><strong>{money(sellerAgent?.minimum)} – {money(sellerAgent?.maximum)}</strong></div>
            <button className="pa-primary-button" onClick={runAiNegotiation} disabled={running}><Bot size={17} />{running ? "Negotiating…" : "Run AI negotiation"}</button>
            <p className="pa-helper">Uses the configured agents and the Gemini-powered backend.</p>
          </section>
          <section className="pa-panel">
            <div className="pa-panel-heading"><div><span className="pa-section-kicker">LIVE POSITION</span><h2><Target size={18} /> Offer management</h2></div></div>
            <label htmlFor="pa-offer">Practice offer (₹)</label>
            <input id="pa-offer" type="number" min="0" value={offer} onChange={(event) => setOffer(event.target.value)} disabled={!inProgress || aiRun} />
            <div className="pa-current-offer"><span>Current practice value</span><strong>{money(offer)}</strong></div>
          </section>
          <section className="pa-panel">
            <div className="pa-panel-heading"><div><span className="pa-section-kicker">SESSION CONTROL</span><h2><Activity size={18} /> Round metrics</h2></div></div>
            <div className="pa-progress-label"><span>Round progress</span><strong>{Math.min(round, maxRounds)} / {maxRounds}</strong></div>
            <div className="pa-progress-track"><span style={{ width: progress + "%" }} /></div>
            <div className="pa-action-counts">
              <div><CheckCircle2 size={15} /><span>Accept</span><strong>{actionCounts.accept}</strong></div>
              <div><ArrowUpRight size={15} /><span>Counter</span><strong>{actionCounts.counter}</strong></div>
              <div><XCircle size={15} /><span>Reject</span><strong>{actionCounts.reject}</strong></div>
            </div>
            <button className="pa-secondary-button" onClick={acceptAgreement} disabled={!inProgress || aiRun}><Handshake size={16} /> Record practice agreement</button>
            <button className="pa-quiet-button" onClick={reset} disabled={running}><RotateCcw size={16} /> Restart session</button>
            <button className="pa-quiet-button" onClick={() => navigate("/results")}>View results</button>
          </section>
        </aside>
      </div>
      <footer className="pa-footnote">Human vs AI messages are locally simulated for practice. AI vs AI runs through the connected backend. Reasoning is displayed only when returned by the backend.</footer>
    </main>
  );
}
