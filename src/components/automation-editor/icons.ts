// Single icon registry for the automation editor.
//
// BaseNode and the old palette each used to keep their own hand-maintained map, and
// they drifted: five node types added to the palette had no entry in either, so
// they silently fell back to the same lightning bolt and were indistinguishable
// from each other on the canvas. One registry, plus a test that every node
// definition resolves, makes that impossible to repeat.

import {
  Zap, Clock, Globe, AlertCircle, Lightbulb, Play, Timer, Bell, Send,
  GitBranch, GitMerge, Pause, Code, Workflow, StickyNote,
  Repeat, ListTree, Split, Variable, CircleStop, ToggleLeft, WifiOff, Blocks,
  Hourglass, Sunset,
} from 'lucide-react';

import { AgentIcon } from '@/components/icons/AgentIcon';

export const NODE_ICONS: Record<string, React.ElementType> = {
  Zap, Clock, Globe, AlertCircle, Lightbulb, Play, Timer, Bell, Send,
  GitBranch, GitMerge, Pause, Code, Workflow, StickyNote,
  Repeat, ListTree, Split, Variable, CircleStop, ToggleLeft, WifiOff, Blocks,
  Hourglass, Sunset,
  // Agent's own mark (see components/icons/AgentIcon).
  Agent: AgentIcon,
  // What the Agent node was drawn with before it had a mark of its own; a
  // graph saved then still names one of these, and is drawn with today's.
  Sparkle: AgentIcon,
  Sparkles: AgentIcon,
};

/** Resolve a node definition's icon name, falling back to a neutral glyph. */
export function getNodeIcon(name: string): React.ElementType {
  return NODE_ICONS[name] ?? Zap;
}
