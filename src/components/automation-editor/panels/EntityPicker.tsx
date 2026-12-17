// Unified entity pickers — consistent selection UI for devices, groups, and scenes

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Lightbulb, Play, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AccessoryPicker } from '@/components/AccessoryPicker';
import { characteristicLabel } from '../entity-labels';
import type { HomeKitAccessory, HomeKitHome, HomeKitScene, HomeKitServiceGroup } from '@/lib/graphql/types';

// ============================================================
// Shared picker button style
// ============================================================

function PickerButton({
  icon: Icon,
  label,
  placeholder,
  onClick,
  className,
  testId,
}: {
  icon: React.ElementType;
  label: string | null;
  placeholder: string;
  onClick: () => void;
  className?: string;
  testId?: string;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn('w-full justify-start h-9 text-xs font-normal gap-2', className)}
      onClick={onClick}
      data-testid={testId}
    >
      <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      <span className={cn('flex-1 text-left truncate', !label && 'text-muted-foreground')}>
        {label ?? placeholder}
      </span>
      <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" />
    </Button>
  );
}


/**
 * Close a picker on the next frame.
 *
 * Radix closes on pointer-down, so the trailing `click` would otherwise land
 * on whatever is beneath the overlay — in the automation editor that's the
 * React Flow pane, whose onPaneClick clears the open config panel. Deferring
 * keeps the overlay mounted until the click has been fully dispatched.
 */
function closeAfterClick(setOpen: (v: boolean) => void): void {
  requestAnimationFrame(() => setOpen(false));
}

// ============================================================
// Device Picker (accessories only — for Set Device action)
// ============================================================

export function DevicePicker({
  value,
  accessories,
  homes,
  onChange,
}: {
  value: string | undefined;
  accessories: HomeKitAccessory[];
  homes?: HomeKitHome[];
  onChange: (id: string, name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = accessories.find((a) => a.id === value);

  return (
    <>
      <PickerButton
        icon={Lightbulb}
        label={selected?.name ?? null}
        placeholder="Choose an accessory…"
        onClick={() => setOpen(true)}
        testId="select-device-button"
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-picker-surface className="!max-w-md p-0 gap-0 !z-[10060] !max-h-[70vh] flex flex-col overflow-hidden" hideCloseButton>
          <DialogTitle className="sr-only">Choose an accessory</DialogTitle>
          <AccessoryPicker
            accessories={accessories}
            homes={homes ?? []}
            selectedIds={value ? new Set([value]) : new Set()}
            onToggle={(id) => {
              const acc = accessories.find((a) => a.id === id);
              if (acc) {
                onChange(acc.id, acc.name);
                closeAfterClick(setOpen);
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

// ============================================================
// Device or Group Picker (unified — for triggers)
// Shows both accessories and service groups in one dialog
// ============================================================

export function DeviceOrGroupPicker({
  accessoryId,
  serviceGroupId,
  accessories,
  homes,
  serviceGroups,
  onSelectAccessory,
  onSelectGroup,
}: {
  accessoryId: string | undefined;
  serviceGroupId: string | undefined;
  accessories: HomeKitAccessory[];
  homes?: HomeKitHome[];
  serviceGroups: HomeKitServiceGroup[];
  onSelectAccessory: (id: string, name: string) => void;
  onSelectGroup: (id: string, name: string) => void;
}) {
  const [open, setOpen] = useState(false);

  // Determine current label
  const selectedAcc = accessories.find((a) => a.id === accessoryId);
  const selectedGroup = serviceGroups.find((g) => g.id === serviceGroupId);
  const label = selectedGroup?.name ?? selectedAcc?.name ?? null;

  return (
    <>
      <PickerButton
        icon={Lightbulb}
        label={label}
        placeholder="Choose an accessory or group…"
        onClick={() => setOpen(true)}
        testId="select-device-button"
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-picker-surface className="!max-w-md p-0 gap-0 !z-[10060] !max-h-[70vh] flex flex-col overflow-hidden" hideCloseButton>
          <DialogTitle className="sr-only">Choose an accessory or group</DialogTitle>
          <AccessoryPicker
            accessories={accessories}
            homes={homes ?? []}
            selectedIds={accessoryId ? new Set([accessoryId]) : new Set()}
            onToggle={(id) => {
              const acc = accessories.find((a) => a.id === id);
              if (acc) {
                onSelectAccessory(acc.id, acc.name);
                closeAfterClick(setOpen);
              }
            }}
            serviceGroups={serviceGroups}
            // A trigger or action targets one thing: the group, or a device
            // inside it. Hiding grouped members made those unreachable.
            showGroupedAccessories
            selectedServiceGroupIds={serviceGroupId ? new Set([serviceGroupId]) : new Set()}
            onToggleServiceGroup={(id) => {
              const group = serviceGroups.find((g) => g.id === id);
              if (group) {
                onSelectGroup(group.id, group.name);
                closeAfterClick(setOpen);
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

// ============================================================
// Scene Picker
// ============================================================

export function ScenePicker({
  value,
  scenes,
  onChange,
}: {
  value: string | undefined;
  scenes: HomeKitScene[];
  onChange: (id: string) => void;
}) {
  return (
    <Select value={value ?? ''} onValueChange={onChange}>
      <SelectTrigger className="h-9 text-xs gap-2">
        <Play className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        <SelectValue placeholder="Select a scene..." />
      </SelectTrigger>
      <SelectContent>
        {scenes.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            <span>{s.name}</span>
            {s.actionCount != null && (
              <span className="ml-1.5 text-muted-foreground text-[10px]">{s.actionCount} action{s.actionCount !== 1 ? 's' : ''}</span>
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ============================================================
// Characteristic Picker (shared between device and group modes)
// ============================================================

export function CharacteristicPicker({
  value,
  characteristics,
  onChange,
}: {
  value: string | undefined;
  characteristics: { type: string; meta?: string }[];
  onChange: (value: string) => void;
}) {
  if (characteristics.length > 0) {
    return (
      <Select value={value ?? ''} onValueChange={onChange}>
        <SelectTrigger className="h-8 text-xs" data-testid="characteristic-select">
          <SelectValue placeholder="Select..." />
        </SelectTrigger>
        <SelectContent>
          {characteristics.map((c) => (
            // The value stays the raw HomeKit type — that's what gets saved and
            // sent to the relay. Only the label is humanised.
            <SelectItem key={c.type} value={c.type}>
              <span>{characteristicLabel(c.type)}</span>
              {c.meta && <span className="ml-1.5 text-muted-foreground text-[10px]">{c.meta}</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <input
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      placeholder="e.g., power_state"
      className="flex h-8 w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background"
    />
  );
}
