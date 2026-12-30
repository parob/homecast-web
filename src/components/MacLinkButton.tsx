import { useState } from 'react';
import { Check, Loader2, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sendMacSetupLink } from '@/lib/setup-events';

/**
 * "Email me the Mac link", for someone setting up from a phone or a PC.
 *
 * The App Store button that used to be here opened a Mac app's page on a device
 * that cannot install it. The next step happens on another machine, so this
 * sends it there.
 */
export function MacLinkButton({ userEmail, className = '' }: { userEmail?: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setState('sending');
    setError(null);
    const problem = await sendMacSetupLink();
    setError(problem);
    setState(problem ? 'idle' : 'sent');
  };

  if (state === 'sent') {
    return (
      <p role="status" className={`flex items-center justify-center gap-2 text-center text-sm font-medium ${className}`}>
        <Check className="h-4 w-4 shrink-0 text-green-500" />
        <span className="min-w-0 break-words">Sent to {userEmail || 'your email'}. Open it on your Mac.</span>
      </p>
    );
  }
  return (
    <div className={`space-y-2 ${className}`}>
      <Button className="w-full gap-2" onClick={send} disabled={state === 'sending'}>
        {state === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
        Email me the Mac link
      </Button>
      {error && <p role="alert" className="text-center text-xs text-red-500">{error}</p>}
    </div>
  );
}
