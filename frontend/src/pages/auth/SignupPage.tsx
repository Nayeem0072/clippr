import { useState, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authApi } from "../../api/auth";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";

export default function SignupPage() {
  const [form, setForm] = useState({ email: "", password: "", handle: "", display_name: "" });
  const [handleStatus, setHandleStatus] = useState<"idle" | "checking" | "available" | "taken">("idle");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const qc = useQueryClient();

  useEffect(() => {
    if (!form.handle || !/^[a-z0-9-]{3,32}$/.test(form.handle)) {
      setHandleStatus("idle");
      return;
    }
    setHandleStatus("checking");
    const t = setTimeout(async () => {
      try {
        const res = await authApi.checkHandle(form.handle);
        setHandleStatus(res.available ? "available" : "taken");
      } catch { setHandleStatus("idle"); }
    }, 400);
    return () => clearTimeout(t);
  }, [form.handle]);

  const signup = useMutation({
    mutationFn: () => authApi.signup(form),
    onSuccess: (data) => { qc.clear(); qc.setQueryData(["me"], data); navigate(params.get("next") ?? "/new"); },
    onError: (e: any) => setError(e.message),
  });

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  const handleError =
    handleStatus === "taken" ? "Handle is already taken"
    : form.handle && !/^[a-z0-9-]{3,32}$/.test(form.handle) ? "Invalid format"
    : undefined;

  return (
    <div style={{ minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: 380 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 12,
            background: "var(--gradient-brand)",
            display: "flex", alignItems: "center", justifyContent: "center",
            margin: "0 auto 16px",
          }}>
            <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
              <path d="M3 2h7l3 3v9a1 1 0 01-1 1H3a1 1 0 01-1-1V3a1 1 0 011-1z" fill="white"/>
              <path d="M10 2l3 3h-2.5A.5.5 0 0110 4.5V2z" fill="rgba(0,128,255,0.4)"/>
              <path d="M5 7h6M5 9.5h6M5 12h4" stroke="rgba(0,128,255,0.7)" strokeWidth="1.1" strokeLinecap="round"/>
            </svg>
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 6px" }}>Create account</h1>
          <p style={{ fontSize: 14, color: "var(--color-ink-3)", margin: 0 }}>Join Clippr to start sharing</p>
        </div>

        <div className="pp-card" style={{ padding: 24 }}>
          <form
            onSubmit={(e) => { e.preventDefault(); setError(""); if (handleStatus === "taken") return setError("That handle is already taken."); signup.mutate(); }}
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <Input label="Display name" placeholder="Your name" {...field("display_name")} />

            <div>
              <Input label="Handle" placeholder="your-handle" hint={handleStatus === "idle" ? "3–32 chars: lowercase, numbers, hyphens" : undefined} error={handleError} {...field("handle")} />
              {handleStatus === "available" && !handleError && (
                <p style={{ fontSize: 12, color: "#4ADE80", marginTop: 4, display: "flex", alignItems: "center", gap: 4 }}>
                  <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><circle cx="5.5" cy="5.5" r="4.5" stroke="currentColor" strokeWidth="1.1"/><path d="M3.5 5.5L5 7L7.5 4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  Available
                </p>
              )}
              {handleStatus === "checking" && <p style={{ fontSize: 12, color: "var(--color-ink-3)", marginTop: 4 }}>Checking...</p>}
            </div>

            <Input label="Email" type="email" autoComplete="email" required placeholder="you@example.com" {...field("email")} />
            <Input label="Password" type="password" autoComplete="new-password" required placeholder="••••••••" hint="At least 8 characters" {...field("password")} />

            {error && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 10, background: "rgba(248,113,113,0.08)", border: "1px solid rgba(248,113,113,0.2)", color: "#f87171", fontSize: 13 }}>
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" strokeWidth="1.2"/><path d="M6.5 4v3M6.5 8.5v.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/></svg>
                {error}
              </div>
            )}

            <Button type="submit" size="lg" loading={signup.isPending} disabled={handleStatus === "taken" || handleStatus === "checking"} style={{ marginTop: 4, width: "100%" }}>
              Create Account
            </Button>
          </form>
        </div>

        <p style={{ textAlign: "center", fontSize: 13, color: "var(--color-ink-3)", marginTop: 20 }}>
          Already have an account?{" "}
          <Link to="/login" style={{ color: "var(--color-blue)", textDecoration: "none", fontWeight: 500 }}>Sign in</Link>
        </p>
      </div>
    </div>
  );
}
