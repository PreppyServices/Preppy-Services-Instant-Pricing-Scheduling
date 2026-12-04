"use client";

import { useState, type FormEvent } from "react";

export default function OpsLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/ops/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        setError("That password was not accepted.");
        setPending(false);
        return;
      }
      window.location.assign("/ops");
    } catch {
      setError("The login request did not finish.");
      setPending(false);
    }
  }

  return (
    <main>
      <h1 className="text-3xl font-semibold">Owner login</h1>
      <p className="mt-2 text-sm text-[#5c6b7a]">This desk is only for the owner. Drafts stay here until you approve them.</p>
      <form className="mt-6 space-y-4" onSubmit={onSubmit}>
        <label className="block text-sm font-medium" htmlFor="ops-password">
          Password
          <input
            id="ops-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 min-h-12 w-full rounded-xl border border-[#d9d0c5] bg-white px-3 text-base"
          />
        </label>
        {error ? <p className="text-sm text-[#8d2f2f]">{error}</p> : null}
        <button type="submit" disabled={pending || !password} className="min-h-12 w-full rounded-full bg-[#10233a] px-4 text-base font-semibold text-white disabled:opacity-50">
          {pending ? "Checking" : "Enter"}
        </button>
      </form>
    </main>
  );
}
