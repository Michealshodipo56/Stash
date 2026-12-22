"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/context/AuthContext";
import { Logo } from "@/app/components/Logo";

export function PlanningEntry({ signup = false }: { signup?: boolean }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter(), auth = useAuth();
  const field = "mt-1 block w-full rounded-xl border border-[#deddd2] px-4 py-3";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const result = signup ? await auth.signup({email,name,password,inviteCode:code}) :
        await auth.login({phoneOrEmail:email,password});
      if (result.success) router.replace("/dashboard");
      else setError(result.error || "Could not continue. Try again.");
    } finally { setPending(false); }
  }
  return <main className="min-h-screen bg-[#f7f6f1] px-6 py-14 text-[#17170f]">
    <div className="mx-auto max-w-md space-y-6 rounded-3xl border border-[#eceae0] bg-white p-8">
      <Link href="/"><Logo className="text-2xl" /></Link>
      <h1 className="text-3xl font-bold">{signup ? "Use your invitation" : "Sign in to Aidex"}</h1>
      <p className="text-sm text-[#595b52]">{signup
        ? "Enter the email and one-time code from your invitation. Aidex is for planning only; never enter banking details."
        : "Sign in with your invited email. Payments and bank linking aren’t available."}</p>
      <form className="space-y-4" onSubmit={submit}>
        {signup && <label className="block text-sm font-medium">Name<input className={field} autoComplete="name" value={name} maxLength={100} required onChange={e=>setName(e.target.value)} /></label>}
        <label className="block text-sm font-medium">Email<input className={field} type="email" autoComplete={signup ? "email" : "username"} value={email} maxLength={254} required onChange={e=>setEmail(e.target.value)} /></label>
        {signup && <label className="block text-sm font-medium">Invitation code<input className={field} type="password" autoComplete="one-time-code" value={code} minLength={64} maxLength={64} required onChange={e=>setCode(e.target.value)} /></label>}
        <label className="block text-sm font-medium">Password<input className={field} type="password" autoComplete={signup ? "new-password" : "current-password"} value={password} minLength={signup ? 12 : 1} maxLength={256} required onChange={e=>setPassword(e.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={pending} className="rounded-full bg-[#17170f] px-5 py-3 text-sm font-bold text-white" type="submit">{pending ? "Working…" : signup ? "Create account" : "Sign in"}</button>
      </form>
      <Link className="block text-sm underline" href={signup ? "/login" : "/signup"}>{signup ? "Already have an account?" : "Have an invitation?"}</Link>
    </div>
  </main>;
}
