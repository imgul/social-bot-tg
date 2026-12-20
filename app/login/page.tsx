"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/theme-toggle";
import { api, setToken, UnauthorizedError } from "@/lib/client";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [isDefaultPw, setIsDefaultPw] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setIsDefaultPw(!!d.admin_password_default))
      .catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api<{ token?: string }>("/login", { method: "POST", body: { password } });
      if (data.token) setToken(data.token);
      router.replace("/dashboard");
    } catch (ex: any) {
      setError(
        ex instanceof UnauthorizedError || ex.message === "invalid password"
          ? "Invalid password"
          : ex.message
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-bg relative min-h-screen flex items-center justify-center bg-background">
      <div className="absolute top-4 right-4">
        <ThemeToggle className="size-8 text-muted-foreground" />
      </div>
      <div className="w-[360px] rounded-2xl border bg-card p-9 shadow-2xl text-center">
        <Bot className="size-9 mx-auto mb-2 text-primary" aria-hidden />
        <h1 className="text-2xl font-bold tracking-tight">SocialBot</h1>
        <p className="text-sm text-muted-foreground mb-5">Telegram content pipeline · Admin</p>
        <form onSubmit={submit} className="space-y-3">
          <Input
            id="password"
            name="password"
            aria-label="Admin password"
            type="password"
            placeholder="Admin password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
          />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>
        {isDefaultPw && (
          <p className="text-xs text-muted-foreground mt-4">
            Default password: <code className="bg-muted px-1 rounded">admin</code> (set ADMIN_PASSWORD)
          </p>
        )}
      </div>
    </div>
  );
}
