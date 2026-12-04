"use client";

import { useEffect, useState } from "react";

type Preflight = { status?: string; violations?: unknown[] };

function flagWords(preflight: Preflight | null): string[] {
  const violations = preflight?.violations;
  if (!Array.isArray(violations)) return [];
  const words: string[] = [];
  for (const item of violations) {
    if (!item || typeof item !== "object") continue;
    const row = item as { code?: unknown; word?: unknown };
    if (row.code !== "risky_word" || typeof row.word !== "string" || !row.word) continue;
    if (!words.includes(row.word)) words.push(row.word);
  }
  return words;
}

type Card = {
  id: string;
  recipient: string;
  subject: string | null;
  body: string;
  status: string;
  kind: string | null;
  createdAt: string;
  vendorStatus: string | null;
  building: { name: string; vendorStatus: string } | null;
  preflight: Preflight | null;
  flags?: string[];
};

type Compliance = {
  id: string;
  subject: string;
  status: string;
  vendorName: string | null;
  buildingId: string | null;
  notes: string | null;
};

type HumanReply = {
  id: string;
  from: string;
  subject: string;
  body: string;
  receivedAt: string;
  handled: boolean;
  needsJoe: boolean;
};

type Queue = {
  csrf: string;
  sendingEnabled: boolean;
  outbox: Card[];
  compliance: Compliance[];
  humanReplies?: HumanReply[];
  gmailWatch?: { daysLeft: number | null; alert: boolean };
  jobberConnected?: boolean;
};

export default function OpsDesk() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [cardNotes, setCardNotes] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  async function load() {
    const response = await fetch("/api/ops/queue", { cache: "no-store" });
    if (response.status === 401) {
      window.location.assign("/ops/login");
      return;
    }
    const data = (await response.json()) as Queue & { reason?: string };
    if (!response.ok) {
      setError(data.reason ?? "The queue did not load.");
      return;
    }
    setQueue(data);
  }

  useEffect(() => {
    void load().catch(() => setError("The queue did not load."));
  }, []);

  async function post(path: string, body: Record<string, string>) {
    if (!queue) return;
    setBusy(body.id + path);
    setError("");
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-ops-csrf": queue.csrf },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => null)) as { reason?: string; message?: string } | null;
    if (!response.ok) {
      const message = data?.message || data?.reason || "That action did not finish.";
      setError(message);
      if (body.id && data?.message) setCardNotes((prev) => ({ ...prev, [body.id]: data.message as string }));
    } else if (body.id) {
      setCardNotes((prev) => {
        const next = { ...prev };
        delete next[body.id];
        return next;
      });
    }
    await load();
    setBusy("");
  }

  async function sendApproved() {
    if (!queue) return;
    const approved = queue.outbox.filter((card) => card.status === "approved");
    for (const card of approved) {
      await post("/api/ops/send", { id: card.id });
    }
  }

  async function logout() {
    await fetch("/api/ops/logout", { method: "POST" });
    window.location.assign("/ops/login");
  }

  const pending = queue?.outbox.filter((card) => card.status === "ready_for_joe") ?? [];
  const approved = queue?.outbox.filter((card) => card.status === "approved") ?? [];
  const replies = [...(queue?.humanReplies ?? [])].sort((a, b) => Number(a.handled) - Number(b.handled) || b.receivedAt.localeCompare(a.receivedAt));

  return (
    <main>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Approval desk</h1>
        <button type="button" onClick={() => void logout()} className="min-h-11 rounded-full border border-[#d9d0c5] px-4 text-sm">
          Log out
        </button>
      </div>
      {queue?.gmailWatch?.alert ? (
        <p className="mt-4 rounded-2xl bg-[#f8e6e6] px-4 py-3 text-sm font-medium">
          Gmail watch needs attention. {queue.gmailWatch.daysLeft == null ? "No watch expiration is saved." : `About ${queue.gmailWatch.daysLeft.toFixed(1)} days left.`}
        </p>
      ) : null}
      <section className="mt-6 space-y-4">
        <h2 className="text-lg font-semibold">Human replies ({replies.filter((reply) => !reply.handled).length} unhandled)</h2>
        {replies.map((reply) => (
          <article key={reply.id} className="rounded-2xl border border-[#e7ded3] bg-white p-4">
            <p className="text-sm text-[#5c6b7a]">{reply.from}</p>
            <p className="mt-1 font-medium">{reply.subject || "No subject"}</p>
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm">{reply.body}</pre>
          </article>
        ))}
      </section>
      {queue ? (
        <p className={`mt-4 rounded-2xl px-4 py-3 text-sm font-medium ${queue.jobberConnected ? "bg-[#e5f2e8]" : "bg-[#f8e6e6]"}`}>
          {queue.jobberConnected ? "Jobber connected" : "Jobber not connected"}
          {" "}
          <a href="/api/ops/jobber/connect" className="underline">Connect Jobber</a>
        </p>
      ) : null}
      <p className={`mt-4 rounded-2xl px-4 py-3 text-sm font-medium ${queue?.sendingEnabled ? "bg-[#e5f2e8]" : "bg-[#f8e6e6]"}`}>
        {queue?.sendingEnabled ? "Sending is on. Approved drafts still wait for Send approved." : "Sending is off. Approving a draft does not send it."}
      </p>
      {error ? <p className="mt-3 text-sm text-[#8d2f2f]">{error}</p> : null}
      <section className="mt-6 space-y-4">
        <h2 className="text-lg font-semibold">Ready for review ({pending.length})</h2>
        {pending.map((card) => (
          <article key={card.id} className="rounded-2xl border border-[#e7ded3] bg-white p-4">
            <p className="text-sm text-[#5c6b7a]">{card.recipient}</p>
            <p className="mt-1 font-medium">{card.building?.name ?? "No building"}</p>
            <p className="mt-2 inline-flex rounded-full bg-[#f4efe6] px-3 py-1 text-xs font-semibold uppercase tracking-wide">
              {card.vendorStatus ?? "unmatched"}
            </p>
            <p className="mt-3 text-sm">
              Preflight {card.preflight?.status ?? "unknown"}
            </p>
            {flagWords(card.preflight).map((word) => (
              <p key={word} className="mt-2 rounded-full bg-[#f8e6e6] px-3 py-1 text-sm font-semibold">
                Flag: {word}
              </p>
            ))}
            {(card.flags ?? []).map((flag) => (
              <p key={flag} className="mt-2 rounded-full bg-[#f8e6e6] px-3 py-1 text-sm font-semibold">
                {flag}
              </p>
            ))}
            {cardNotes[card.id] ? <p className="mt-2 text-sm font-medium text-[#8d2f2f]">{cardNotes[card.id]}</p> : null}
            <pre className="mt-3 whitespace-pre-wrap font-sans text-sm">{card.body}</pre>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <label className="col-span-2 text-sm">
                <span className="mb-1 block text-[#5c6b7a]">Optional reject reason</span>
                <select
                  value={rejectReasons[card.id] ?? ""}
                  onChange={(event) => setRejectReasons((prev) => ({ ...prev, [card.id]: event.target.value }))}
                  className="min-h-12 w-full rounded-full border border-[#d9d0c5] bg-white px-3 text-sm"
                >
                  <option value="">No reason</option>
                  <option value="wrong_intent">Wrong intent</option>
                  <option value="wrong_price">Wrong price</option>
                  <option value="tone">Tone</option>
                  <option value="facts_wrong">Facts wrong</option>
                  <option value="not_needed">Not needed</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <button type="button" disabled={busy !== ""} onClick={() => void post("/api/ops/approve", { id: card.id, action: "approve" })} className="min-h-12 rounded-full bg-[#10233a] px-3 text-sm font-semibold text-white">
                Approve
              </button>
              <button
                type="button"
                disabled={busy !== ""}
                onClick={() => void post("/api/ops/approve", {
                  id: card.id,
                  action: "reject",
                  ...(rejectReasons[card.id] ? { reject_reason: rejectReasons[card.id] } : {}),
                })}
                className="min-h-12 rounded-full border border-[#10233a] px-3 text-sm font-semibold"
              >
                Reject
              </button>
              <button type="button" disabled={busy !== ""} onClick={() => void post("/api/ops/approve", { id: card.id, action: "hold" })} className="col-span-2 min-h-12 rounded-full border border-[#d9d0c5] px-3 text-sm">
                Hold
              </button>
            </div>
          </article>
        ))}
      </section>
      <section className="mt-8">
        <h2 className="text-lg font-semibold">Approved ({approved.length})</h2>
        {approved.map((card) => cardNotes[card.id] ? (
          <p key={card.id} className="mt-2 text-sm font-medium text-[#8d2f2f]">{cardNotes[card.id]}</p>
        ) : null)}
        <button type="button" disabled={busy !== "" || approved.length === 0} onClick={() => void sendApproved()} className="mt-3 min-h-12 w-full rounded-full bg-[#1f6b45] px-4 text-base font-semibold text-white disabled:opacity-50">
          Send approved
        </button>
      </section>
      <section className="mt-8 space-y-3">
        <h2 className="text-lg font-semibold">COI holds ({queue?.compliance.length ?? 0})</h2>
        {(queue?.compliance ?? []).map((item) => (
          <article key={item.id} className="rounded-2xl border border-[#e7ded3] bg-white p-4 text-sm">
            <p className="font-medium">{item.subject}</p>
            <p className="mt-1 text-[#5c6b7a]">{item.vendorName ?? "Unknown sender"} · {item.status}</p>
            {item.notes ? <p className="mt-2 whitespace-pre-wrap">{item.notes}</p> : null}
          </article>
        ))}
      </section>
    </main>
  );
}
