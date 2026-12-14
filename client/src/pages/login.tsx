import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useStore } from "@/lib/store";
import { ClipboardCheck, Droplets, ShieldCheck } from "lucide-react";

// Keep the lettering together at every size, including with offline fallback fonts.
function CompanyWordmark() {
  return (
    <svg
      role="img"
      aria-label="Midwest Training & Consulting Services — Compliance Made Easy"
      viewBox="0 0 336 96"
      className="mx-auto w-full max-w-[19rem] text-[#192f59] dark:text-white lg:mx-0 lg:max-w-[22rem] lg:text-white"
      fontFamily="Arial, Helvetica, sans-serif"
      fill="currentColor"
    >
      <g fontWeight="700">
        <text x="0" y="24" fontSize="30" textLength="335" lengthAdjust="spacingAndGlyphs">
          MIDWEST TRAINING &amp;
        </text>
        <text
          x="0" y="56" fontSize="28" textLength="335" lengthAdjust="spacingAndGlyphs"
          className="fill-[#2169b5] dark:fill-[#85c5ff] lg:fill-[#85c5ff]"
        >
          CONSULTING SERVICES
        </text>
      </g>
      <path d="M1 69H335" stroke="currentColor" strokeOpacity=".35" />
      <text x="168" y="92" textAnchor="middle" fontSize="13" letterSpacing="3.6" fillOpacity=".9">
        COMPLIANCE MADE EASY
      </text>
    </svg>
  );
}

export default function LoginPage() {
  const { login, currentUser } = useStore();
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || currentUser) return;
    const form = new FormData(e.currentTarget);
    setLoading(true);
    try {
      await login(String(form.get("email")), String(form.get("password")), form.has("trusted"));
    } catch (err: any) {
      toast({ title: "Sign in failed", description: err.message, variant: "destructive" });
      setLoading(false);
    }
  };

  return (
    <div className="sign-in-screen flex min-h-screen flex-col justify-center gap-6 bg-background px-5 py-6 sm:gap-8 lg:flex-row lg:gap-0 lg:p-0">
      <div className="lg:flex lg:w-[clamp(420px,36vw,480px)] lg:flex-col lg:justify-between lg:gap-12 lg:bg-gradient-to-br lg:from-[#142b52] lg:to-[#234579] lg:p-12">
        <CompanyWordmark />
        <div className="hidden lg:block">
          <h2 className="text-balance text-3xl font-bold mb-4 leading-tight" style={{ color: '#ffffff' }}>Environmental Compliance Made Simple</h2>
          <p className="text-base leading-relaxed" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Monthly SPCC and stormwater inspections, documented digitally. Yes/No questions and comments — all in one place.
          </p>
        </div>
        <div className="hidden space-y-4 lg:block">
          {[
            { icon: ShieldCheck, title: "SPCC Inspections", desc: "Monthly inspections and transfer records" },
            { icon: Droplets, title: "Stormwater Inspections", desc: "MSGP/SWPPP monthly inspection documentation" },
            { icon: ClipboardCheck, title: "Compliance Reports", desc: "Generate professional PDF reports instantly" },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5" style={{ background: 'rgba(74,144,217,0.25)' }}>
                <Icon className="w-4 h-4" style={{ color: '#4a90d9' }} />
              </div>
              <div>
                <div className="font-semibold text-sm" style={{ color: '#ffffff' }}>{title}</div>
                <div className="text-xs" style={{ color: 'rgba(255,255,255,0.6)' }}>{desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-center lg:flex-1 lg:p-6">
        <div className="w-full max-w-md">
          <Card className="shadow-lg">
            <CardHeader className="pb-4">
              <CardTitle className="text-xl">Welcome back</CardTitle>
              <CardDescription>Sign in to access your inspections</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} aria-busy={loading} className="space-y-4">
                <div>
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" data-testid="input-email" type="email" name="email" placeholder="you@company.com"
                    autoComplete="username" autoCapitalize="none" spellCheck={false} readOnly={loading} required className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="password">Password</Label>
                  <Input id="password" data-testid="input-password" type="password" name="password" placeholder="••••••••"
                    autoComplete="current-password" readOnly={loading} required className="mt-1" />
                </div>
                <label className="flex items-start gap-3 text-sm cursor-pointer">
                  <input type="checkbox" className="mt-1 w-5 h-5 shrink-0 accent-primary" name="trusted" disabled={loading} />
                  <span>Allow offline access on this private device for 8 hours
                    <span className="block text-xs text-muted-foreground mt-1">Reopen saved inspections without a connection. Sign back in to sync if you close this tab.</span>
                  </span>
                </label>
                <Button type="submit" className="w-full min-h-11" disabled={loading} data-testid="button-submit">
                  {currentUser ? "Opening inspections…" : loading ? "Signing in…" : "Sign In"}
                </Button>
                <div className="text-center text-xs text-muted-foreground border-t border-border pt-3">
                  Don't have an account? Contact{" "}
                  <a href="mailto:chris@midwest-training.com" className="inline-block text-primary font-medium hover:underline">
                    chris@midwest-training.com
                  </a>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
