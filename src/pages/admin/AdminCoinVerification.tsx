import React, { useEffect, useState } from 'react';
import AdminLayout from '@/components/layouts/AdminLayout';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BadgeCheck, Check, Coins, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { getAllCoinVerificationRequests, reviewCoinVerification, type CoinVerificationRequest } from '@/services/games';

// Coins (5000) se aayi Blue Tick requests. Likh kar aayi requests alag page (Verification Requests) me hain.
const AdminCoinVerification: React.FC = () => {
  const [requests, setRequests] = useState<CoinVerificationRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');

  const load = async () => {
    setLoading(true);
    setRequests(await getAllCoinVerificationRequests(filter === 'all' ? undefined : filter));
    setLoading(false);
  };
  useEffect(() => { load(); }, [filter]);

  const review = async (req: CoinVerificationRequest, approve: boolean) => {
    setBusyId(req.id);
    try {
      await reviewCoinVerification(req, approve);
      toast.success(approve ? `${req.profile?.username || 'User'} ko Blue Tick mil gaya` : 'Reject kiya, 5000 coins wapas kiye');
      load();
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusyId(null); }
  };

  return (
    <AdminLayout>
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-foreground">Coins Blue Tick Requests</h2>
          <p className="text-sm text-muted-foreground mt-1">Games ke 5000 coins se aayi requests. Reject karne par coins user ko wapas mil jaate hain.</p>
        </div>

        <div className="flex gap-2 flex-wrap">
          {(['pending', 'approved', 'rejected', 'all'] as const).map(v => (
            <button key={v} onClick={() => setFilter(v)}
              className={cn('px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition-colors',
                filter === v ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground hover:bg-secondary/80')}>
              {v}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-20 bg-card border border-border rounded-xl animate-pulse" />)}
          </div>
        ) : requests.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 bg-card border border-border rounded-xl">
            <Coins className="w-12 h-12 text-muted-foreground mb-3" />
            <p className="text-muted-foreground">Koi {filter === 'all' ? '' : filter} coins request nahi</p>
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map(req => (
              <div key={req.id} className="bg-card border border-border rounded-xl p-4 flex items-start gap-3">
                {req.profile?.avatar_url ? (
                  <img src={req.profile.avatar_url} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-primary/20 flex items-center justify-center shrink-0 text-primary font-bold">
                    {req.profile?.username?.[0]?.toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="flex items-center gap-1.5 min-w-0 font-semibold text-sm truncate">
                      {req.profile?.username || req.user_id.slice(0, 8)}
                      {req.profile?.is_verified && <BadgeCheck className="w-4 h-4 text-primary shrink-0" />}
                    </span>
                    <Badge className={cn('text-xs border-0 shrink-0',
                      req.status === 'pending' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' :
                      req.status === 'approved' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                      'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400')}>
                      {req.status}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground flex items-center gap-1"><Coins className="w-3.5 h-3.5 text-amber-500" />{req.coins_spent.toLocaleString('en-IN')} coins diye</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {new Date(req.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </p>
                  {req.status === 'pending' && (
                    <div className="flex gap-2 mt-3">
                      <Button size="sm" disabled={busyId === req.id} className="h-8 text-xs px-3 gap-1" onClick={() => review(req, true)}>
                        <Check className="w-3 h-3" />Approve
                      </Button>
                      <Button size="sm" disabled={busyId === req.id} variant="secondary" className="h-8 text-xs px-3 gap-1" onClick={() => review(req, false)}>
                        <X className="w-3 h-3" />Reject (coins wapas)
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

export default AdminCoinVerification;
