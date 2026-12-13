import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useStore } from "@/lib/store";
import { ClipboardCheck, Droplets, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const { login } = useStore();
  const [trusted, setTrusted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ email: "", password: "" });
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login(form.email, form.password, trusted);
    } catch (err: any) {
      toast({ title: "Sign in failed", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex">
      {/* Left panel */}
      <div className="hidden lg:flex flex-col w-[420px] p-12 justify-between" style={{ background: 'linear-gradient(160deg, #1e2d5e 0%, #2a3d7a 100%)' }}>
        <div>
          {/* Logo */}
          <div className="mb-10">
            <img src="/mtcs-logo.jpeg" alt="Midwest Training and Consulting Services" className="w-56 h-20 object-cover rounded-xl" style={{ background: 'white', padding: '10px' }} />
          </div>
          <h2 className="text-3xl font-bold mb-4 leading-tight" style={{ color: '#ffffff' }}>Environmental Compliance Made Simple</h2>
          <p className="text-base leading-relaxed" style={{ color: 'rgba(255,255,255,0.75)' }}>
            Monthly SPCC and stormwater inspections, documented digitally. Yes/No questions and comments — all in one place.
          </p>
        </div>
        <div className="space-y-4">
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

      {/* Right panel */}
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <img src="/mtcs-logo.jpeg" alt="MTCS" className="w-10 h-10 rounded-lg object-contain" style={{ background: 'white', padding: '2px', border: '1px solid #e2e8f0' }} />
            <div>
              <div className="font-bold text-sm leading-tight" style={{ color: '#1e2d5e' }}>Midwest Training &</div>
              <div className="font-bold text-sm" style={{ color: '#4a90d9' }}>Consulting Services</div>
            </div>
          </div>

          <Card className="shadow-lg">
            <CardHeader className="pb-4">
              <CardTitle className="text-xl">Welcome back</CardTitle>
              <CardDescription>Sign in to access your inspections</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" data-testid="input-email" type="email" placeholder="you@company.com" value={form.email}
                    onChange={e => setForm(f => ({ ...f, email: e.target.value }))} required className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="password">Password</Label>
                  <Input id="password" data-testid="input-password" type="password" placeholder="••••••••" value={form.password}
                    onChange={e => setForm(f => ({ ...f, password: e.target.value }))} required className="mt-1" />
                </div>
                <label className="flex items-start gap-3 text-sm cursor-pointer">
                  <input type="checkbox" className="mt-1 w-5 h-5 shrink-0 accent-primary" checked={trusted} onChange={e=>setTrusted(e.target.checked)} />
                  <span>Allow offline access on this private device for 8 hours
                    <span className="block text-xs text-muted-foreground mt-1">Reopen saved inspections without a connection. Sign back in to sync if you close this tab.</span>
                  </span>
                </label>
                <Button type="submit" className="w-full min-h-11" disabled={loading} data-testid="button-submit">
                  {loading ? "Please wait..." : "Sign In"}
                </Button>
                <div className="text-center text-xs text-muted-foreground border-t border-border pt-3">
                  Don't have an account? Contact{" "}
                  <a href="mailto:chris@midwest-training.com" className="text-primary font-medium hover:underline">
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
