import { useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { ApiClientError } from "../lib/api";

interface AdminLoginPageProps {
  onLogin: (email: string, password: string) => Promise<unknown>;
}

export function AdminLoginPage({ onLogin }: AdminLoginPageProps) {
  const isDev = import.meta.env.DEV;
  const [email, setEmail] = useState(isDev ? "admin@grandhorizon-demo.com" : "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[440px] px-6 py-20">
      <div className="rounded-[16px] border border-hairline bg-cream-soft p-8">
        <div className="flex items-center gap-2 text-forest">
          <Lock size={16} strokeWidth={1.5} />
          <p className="text-[13px] font-medium">Staff Portal</p>
        </div>
        <h1 className="mt-3 font-serif text-[32px] leading-tight text-ink">
          Operations sign in
        </h1>
        <p className="mt-2 text-[14px] text-ink-secondary">
          Manage rooms, nightly pricing, availability blocks, reservations, guest-service tickets,
          and human escalations.
        </p>

        {isDev ? (
          <div className="mt-5 rounded-[8px] border border-brass/30 bg-brass-soft/60 px-3.5 py-2.5 text-[12px] text-ink-secondary">
            <p className="font-medium text-brass-dark">Local demo staff credentials</p>
            <p className="mt-1 font-mono text-[12px]">
              admin@grandhorizon-demo.com / HorizonDesk2026!
            </p>
          </div>
        ) : (
          <div className="mt-5 rounded-[8px] border border-hairline bg-cream px-3.5 py-2.5 text-[12px] text-ink-secondary">
            Authorized staff only. Sign in with the administrator email and password configured
            for this deployment.
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error ? (
            <div className="rounded-[8px] border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger">
              {error}
            </div>
          ) : null}

          <div>
            <label className="block text-[13px] font-medium text-ink">Staff email</label>
            <input
              type="email"
              required
              autoComplete="username"
              placeholder="name@grandhorizon.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-ink">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="mt-1.5 h-10 w-full rounded-[8px] border border-hairline-strong bg-cream px-3 text-[14px] text-ink"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="h-10 w-full rounded-[8px] bg-forest text-[14px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-60"
          >
            {submitting ? "Signing in" : "Sign in to operations"}
          </button>
        </form>
      </div>
    </div>
  );
}
