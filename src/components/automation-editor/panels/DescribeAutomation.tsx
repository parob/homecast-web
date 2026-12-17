/**
 * "Describe what you want", on the empty canvas of a new automation.
 *
 * A blank canvas asks someone to know the node vocabulary before they can
 * start. This lets them say it instead: the description goes to Agent, which
 * builds the automation and waits for a tap on its confirm card before saving
 * anything. Agent's pane lives on the dashboard under this dialog, so handing
 * over closes the editor.
 *
 * Rendered only where there is an Agent to hand to.
 */
import { useState } from 'react';
import { AgentIcon } from '@/components/icons/AgentIcon';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { InfoButton } from '@/components/settings/kit';
import { launchAgent } from '@/lib/agent-launch';
import { describeAutomationPrompt } from '../agent-prompts';

export function DescribeAutomation({
  homeName,
  onHandedOver,
  onStartEmpty,
}: {
  homeName: string | undefined;
  /** The description has gone to Agent; the editor should get out of the way. */
  onHandedOver: () => void;
  onStartEmpty: () => void;
}) {
  const [description, setDescription] = useState('');
  const ready = description.trim().length > 0;

  const draft = () => {
    if (!ready) return;
    if (launchAgent({ text: describeAutomationPrompt(homeName, description), send: true })) onHandedOver();
  };

  return (
    <div className="pointer-events-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl border bg-background p-4 shadow-lg space-y-3 text-left">
      <div className="flex items-center gap-1.5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <AgentIcon className="h-4 w-4 text-primary" aria-hidden />
          Describe what you want
        </h3>
        <InfoButton label="About describing an automation">
          <p>Agent builds it and asks before saving. You can open it here afterwards to change anything.</p>
        </InfoButton>
      </div>
      <Textarea
        aria-label="Describe the automation"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="When the garage has been open for 15 minutes after dark, tell me"
        className="min-h-[84px] text-sm"
      />
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="h-11 flex-1" onClick={onStartEmpty}>
          Start empty
        </Button>
        <Button type="button" className="h-11 flex-1" disabled={!ready} onClick={draft}>
          Draft it
        </Button>
      </div>
    </div>
  );
}
