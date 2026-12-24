import { type ReactNode, useState } from "react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
  plugin, appView, CallSplitIcon, ChatBubbleIcon, ChevronRightIcon, CodeIcon, ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { AppScopes, pippiHost, engineering, relayScope } from "./plugin.ts";
import "./style.css";

const change = { id: "REL-84", title: "Cap retry delay at 30 seconds", team: "Worker" };
const lanes = [
  { status: "In progress", tickets: [
    { id: "REL-87", title: "Trace each delivery attempt", team: "API",
      detail: "Keep the same trace ID when the worker retries a webhook." },
    { id: "REL-91", title: "Chart delivery latency", team: "Console",
      detail: "Show the median and 95th percentile for each endpoint." },
  ] },
  { status: "In review", tickets: [
    change,
    { id: "REL-86", title: "Flag stale endpoints", team: "Console",
      detail: "Warn when a destination has failed for 24 hours without a successful delivery." },
  ] },
  { status: "Shipped", tickets: [
    { id: "REL-79", title: "Skip duplicate events", team: "Worker",
      detail: "Ignore an event ID if the same endpoint already accepted it." },
    { id: "REL-82", title: "Expose delivery history", team: "API",
      detail: "Return the last 50 attempts with timestamps and HTTP status codes." },
  ] },
];

function Project({ inspect }: { inspect: () => void }) {
  return <>
    <header className="eng-banner">
      <svg aria-hidden="true" viewBox="0 0 420 150" preserveAspectRatio="none">
        {Array.from({ length: 17 }, (_, i) => <path key={i} transform={`translate(0 ${i * 7})`}
          d={`M0 90 C120 ${110 - i * 7} 140 ${-90 + i * 5} 240 5 S360 70 450 -55`} />)}
      </svg>
      <small>Sprint 18</small>
      <h1>Webhook reliability</h1>
      <p>Recover missed deliveries without sending duplicates.</p>
    </header>
    <div className="eng-board">
      {lanes.map(({ status, tickets }) => <section key={status}>
        <h2>{status} <span>{tickets.length}</span></h2>
        {tickets.map(ticket => {
          const card = <>
            <span className="eng-meta">{ticket.id}<span>{ticket.team}</span></span>
            <strong>{ticket.title}</strong>
          </>;
          return "detail" in ticket
            ? <details key={ticket.id}>
                <summary>{card}<ChevronRightIcon /></summary>
                <p>{ticket.detail}</p>
              </details>
            : <article key={ticket.id}>
                {card}
                <button onClick={inspect}>Inspect change <ChevronRightIcon /></button>
              </article>;
        })}
      </section>)}
    </div>
  </>;
}

function Review() {
  const [notes, setNotes] = useState(false);
  return <>
    <header className="eng-change">
      <small>{change.id} · In review</small>
      <h1>{change.title}</h1>
      <p>Keep the exponential backoff, but never wait longer than 30 seconds between attempts.</p>
    </header>
    <section className="eng-file">
      <div className="eng-row">
        <h2><CodeIcon /> src/retry.ts <span>+2</span> <span>−1</span></h2>
        <button aria-expanded={notes} onClick={() => setNotes(!notes)}><ChatBubbleIcon /> Review notes</button>
      </div>
      <div className="eng-scroll">
        <table aria-label="Retry delay comparison">
          <thead><tr><th>Before · main</th><th>After · fix/retry-cap</th></tr></thead>
          <tbody>
            <tr><td>1   export function delayMs(</td><td>1   export function delayMs(</td></tr>
            <tr><td>2     retry: number</td><td>2     retry: number</td></tr>
            <tr><td>3   ) {'{'}</td><td>3   ) {'{'}</td></tr>
            <tr><td className="eng-del">4 −   return 1000 * 2 ** retry;</td><td className="eng-add">4 +   const ms = 1000 * 2 ** retry;</td></tr>
            <tr><td></td><td className="eng-add">5 +   return Math.min(ms, 30_000);</td></tr>
            <tr><td>5   {'}'}</td><td>6   {'}'}</td></tr>
          </tbody>
        </table>
      </div>
      {notes && <aside>
        <strong>Review note · Line 5</strong>
        <p>Can we test the boundary? Retry 4 should still wait 16 seconds. Retry 5 should wait 30 instead of 32.</p>
      </aside>}
    </section>
  </>;
}

const relay = relayScope.id;
const InstallControl = plugin(pippiHost.name).component<{
  id: string;
  children(action: "install" | "open", button: (content: ReactNode, className?: string) => ReactNode, failed: boolean): ReactNode;
}>("install-control");

function Relay() {
  const [view, setView] = useState<"project" | "review">("project");
  const inspect = () => setView("review");
  return <div className="eng-demo">
    <div className="eng-page">
      <div className="eng-row">
        <div className="eng-brand"><CallSplitIcon /> Relay <span>Sample project</span></div>
        <nav aria-label="Engineering views">
          <button aria-pressed={view === "project"} onClick={() => setView("project")}><ViewColumn2Icon /> Project</button>
          <button aria-pressed={view === "review"} onClick={inspect}><CodeIcon /> Diff review</button>
        </nav>
        <InstallControl id={relay}>{(action, button, failed) => <>
          {button(<><CallSplitIcon />{action === "install" ? "Install on this Mac" : "Open Relay"}</>, "eng-mac")}
          {failed && <span role="alert">Could not {action} Relay.</span>}
        </>}</InstallControl>
      </div>
      {view === "project" ? <Project inspect={inspect} /> : <Review />}
    </div>
  </div>;
}

const messages = engineering.messages({ en: { title: "Relay" } });
export default defineFacet((_host, self) => {
  self.contribute(AppScopes, [relayScope]);
  self.contribute(Translations, messages.translations);
  appView(self, {
    id: relay, title: messages.message("title"), icon: CallSplitIcon, component: Relay,
  });
});
