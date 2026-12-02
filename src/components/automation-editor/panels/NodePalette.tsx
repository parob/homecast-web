// Automation Editor - Node Palette (left sidebar)
// Tab-based: Nodes | Executions | Versions
// Collapsible via toggle button

import { useState } from 'react';
import {
  ChevronRight, PanelLeftClose, Blocks, History, GitCommitVertical,
} from 'lucide-react';
import { getNodeIcon } from '../icons';
import { Button } from '@/components/ui/button';
import { NodeInfoPopover } from './NodeInfoPopover';
import { ExecutionHistoryInline, type TraceEntitySource } from './ExecutionHistoryPanel';
import { VersionHistoryInline } from './VersionHistoryPanel';
import { cn } from '@/lib/utils';
import { useAgentAvailable } from '@/lib/agent-launch';
import {
  PALETTE_CATEGORIES,
  NODE_DEFINITIONS_BY_CATEGORY,
  CATEGORY_LABELS,
  CATEGORY_STYLES,
  type NodeDefinition,
} from '../constants';

export type SidebarTab = 'nodes' | 'executions' | 'versions';

interface NodePaletteProps {
  onAddNode: (def: NodeDefinition) => void;
  /** Force visible (for mobile overlay mode) */
  forceVisible?: boolean;
  /** Existing automation ID — enables Executions/Versions tabs */
  automationId?: string | null;
  homeId?: string;
  onVersionRestored?: () => void;
  /** Sidebar collapsed state */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Entity names for humanizing execution history rows */
  entitySource?: TraceEntitySource;
  /** Row tap in the Executions tab opens the run on the canvas */
  onSelectTrace?: (parsed: unknown) => void;
  /** Live-follow toggle for the Executions tab */
  followLive?: boolean;
  onToggleFollowLive?: () => void;
  /** Which tab is showing, when the editor's header chooses it. */
  tab?: SidebarTab;
  onTabChange?: (tab: SidebarTab) => void;
  /** Said above the list while a "+" on the canvas is waiting for a choice. */
  placing?: string | null;
  onCancelPlacing?: () => void;
}

export function NodePalette({ onAddNode, forceVisible, automationId, homeId, onVersionRestored, collapsed, onToggleCollapse, entitySource, onSelectTrace, followLive, onToggleFollowLive, tab, onTabChange, placing, onCancelPlacing }: NodePaletteProps) {
  const [ownTab, setOwnTab] = useState<SidebarTab>('nodes');
  const activeTab = tab ?? ownTab;
  const setActiveTab = (next: SidebarTab) => { setOwnTab(next); onTabChange?.(next); };
  // Offered only where there is an Agent to ask. An automation that already
  // has an Agent step still shows and edits it; this is just the way to add one.
  const agentAvailable = useAgentAvailable();
  const [categoryCollapsed, setCategoryCollapsed] = useState<Record<string, boolean>>({});

  const handleDragStart = (e: React.DragEvent, def: NodeDefinition) => {
    e.dataTransfer.setData('application/reactflow', `${def.category}:${def.type}`);
    e.dataTransfer.effectAllowed = 'move';
  };

  // Closed, it is not there at all: the canvas has the room, and the editor's
  // header is what opens it. It used to leave a button floating on the canvas.
  if (collapsed && !forceVisible) return null;

  const tabs: { id: SidebarTab; icon: React.ElementType; label: string; show: boolean }[] = [
    { id: 'nodes', icon: Blocks, label: 'Steps', show: true },
    { id: 'executions', icon: History, label: 'Runs', show: !!automationId },
    { id: 'versions', icon: GitCommitVertical, label: 'Versions', show: !!automationId && !!homeId },
  ];

  const visibleTabs = tabs.filter((t) => t.show);

  return (
    <div className={cn('w-72 border-r flex-col min-h-0 shrink-0 bg-background', forceVisible ? 'flex w-full border-r-0' : 'hidden sm:flex')} data-testid="node-palette">
      {/* Header: collapse button + tabs. Hidden in mobile overlay mode — the
          mobile overlay is a pure "Add Node" surface; executions and versions
          live in their own History overlay (MobileHistoryOverlay). */}
      {!forceVisible && (
        <div className="border-b shrink-0">
          <div className="flex items-center h-10">
            {onToggleCollapse && (
              <Button variant="ghost" size="icon" className="h-7 w-7 ml-1.5 shrink-0" onClick={onToggleCollapse}>
                <PanelLeftClose className="h-4 w-4" />
              </Button>
            )}
            <div className="flex-1 flex items-center justify-center gap-1 px-1">
              {visibleTabs.map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={cn(
                      'flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium transition-colors',
                      activeTab === tab.id
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
                    )}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <Icon className="w-3 h-3" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Nodes tab */}
        {activeTab === 'nodes' && (
          <>
            {placing && (
              <div className="flex items-center justify-between gap-2 border-b bg-primary/10 px-3 py-2 text-xs" data-testid="palette-placing">
                <span className="font-medium">{placing}</span>
                <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={onCancelPlacing}>Cancel</button>
              </div>
            )}
            {/* A step being placed on the canvas can only be a step: a trigger
                or a note has no place in the middle of a flow. */}
            {PALETTE_CATEGORIES.filter((category) => !placing || category === 'action' || category === 'logic').map((category) => {
              const defs = (NODE_DEFINITIONS_BY_CATEGORY[category] ?? [])
                .filter((def) => def.type !== 'agent' || agentAvailable);
              if (defs.length === 0) return null;

              const isCollapsed = categoryCollapsed[category];
              const catStyles = CATEGORY_STYLES[category];

              return (
                <div key={category} data-testid={`palette-category-${category}`}>
                  <button
                    type="button"
                    className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:bg-muted/30 transition-colors"
                    onClick={() => setCategoryCollapsed((prev) => ({ ...prev, [category]: !prev[category] }))}
                  >
                    <ChevronRight className={cn('w-3 h-3 transition-transform', !isCollapsed && 'rotate-90')} />
                    {CATEGORY_LABELS[category]}
                    <span className="text-muted-foreground/50 font-normal ml-auto">{defs.length}</span>
                  </button>

                  {!isCollapsed && (
                    <div className="px-1.5 pb-1">
                      {defs.map((def) => {
                        const Icon = getNodeIcon(def.icon);
                        return (
                          <div
                            key={`${def.category}:${def.type}`}
                            draggable
                            onDragStart={(e) => handleDragStart(e, def)}
                            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted/50 transition-colors text-left cursor-grab active:cursor-grabbing"
                            data-testid={`palette-node-${def.category}-${def.type}`}
                          >
                            <div
                              className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
                              onClick={() => onAddNode(def)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => { if (e.key === 'Enter') onAddNode(def); }}
                            >
                              <div className={cn('w-6 h-6 rounded flex items-center justify-center shrink-0', catStyles.iconBg)}>
                                <Icon className={cn("w-3.5 h-3.5", catStyles.iconColor)} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-medium truncate">{def.label}</div>
                                <div className="text-[10px] text-muted-foreground truncate leading-tight">{def.description}</div>
                              </div>
                            </div>
                            <NodeInfoPopover nodeType={def.type} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {/* Executions tab */}
        {activeTab === 'executions' && automationId && (
          <ExecutionHistoryInline
            automationId={automationId}
            entitySource={entitySource}
            onSelectTrace={onSelectTrace}
            followLive={followLive}
            onToggleFollowLive={onToggleFollowLive}
          />
        )}

        {/* Versions tab */}
        {activeTab === 'versions' && automationId && homeId && onVersionRestored && (
          <VersionHistoryInline
            automationId={automationId}
            homeId={homeId}
            onRestored={onVersionRestored}
          />
        )}
      </div>
    </div>
  );
}
