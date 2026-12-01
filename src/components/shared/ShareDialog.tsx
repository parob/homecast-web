import { useState, useEffect } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { CREATE_ENTITY_ACCESS, UPDATE_ENTITY_ACCESS, DELETE_ENTITY_ACCESS } from '@/lib/graphql/mutations';
import { GET_ENTITY_ACCESS, GET_SHARING_INFO } from '@/lib/graphql/queries';
import { config, isCommunity } from '@/lib/config';
import type {
  EntityType,
  AccessRole,
  AccessSchedule,
  EntityAccessInfo,
  SharingInfo,
  GetEntityAccessResponse,
  GetSharingInfoResponse,
  CreateEntityAccessResponse,
  UpdateEntityAccessResponse,
  DeleteEntityAccessResponse,
  HomeRole,
} from '@/lib/graphql/types';
import { SchedulePicker, formatScheduleSummary } from '@/components/schedule';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Loader2,
  Copy,
  Check,
  Eye,
  Zap,
  Lock,
  KeyRound,
  Trash2,
  X,
  ExternalLink,
  List,
  ChevronRight,
  AlertCircle,
} from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { HomeMembers } from '@/components/home-members/HomeMembers';
import { toast } from 'sonner';
import { ShareQRCode } from './ShareQRCode';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getPrimaryServiceType } from '@/components/widgets';

interface ShareDialogProps {
  entityType: EntityType;
  entityId: string;
  entityName: string;
  homeId?: string;  // Required for room/group/accessory
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: () => void;
  onViewAllSharedItems?: () => void;  // Callback to view all shared items
  // Optional counts for home/room (since these come from live HomeKit data)
  roomCount?: number;
  accessoryCount?: number;
  // Optional: characteristics available for this accessory/service group
  // Used to show only relevant HTTP control endpoints
  availableCharacteristics?: string[];
  // Optional: all resolved accessories for multi-accessory entity types (collection, collection_group)
  // Used to check if all devices share the same type for endpoint filtering
  allAccessories?: HomeKitAccessory[];
  // Home members (only for entityType === 'home')
  callerRole?: HomeRole;  // Current user's role for this home
  ownerEmail?: string;    // Home owner's email for display
  developerMode?: boolean;  // Show state/control endpoint info
}

type PublicAccessState = 'off' | 'view' | 'control';

/** The three things "anyone with the link" can be allowed to do. */
const LINK_ACCESS_OPTIONS: { id: PublicAccessState; label: string; Icon: typeof Eye }[] = [
  { id: 'off', label: 'Off', Icon: X },
  { id: 'view', label: 'View', Icon: Eye },
  { id: 'control', label: 'Control', Icon: Zap },
];

/** How the thing being shared is named in a sentence. */
const SHARE_NOUN: Record<EntityType, string> = {
  home: 'home',
  room: 'room',
  collection: 'collection',
  collection_group: 'group',
  room_group: 'group',
  accessory_group: 'group',
  accessory: 'accessory',
};

export function ShareDialog({
  entityType,
  entityId,
  entityName,
  homeId,
  open,
  onOpenChange,
  onUpdated,
  onViewAllSharedItems,
  roomCount: propRoomCount,
  accessoryCount: propAccessoryCount,
  availableCharacteristics,
  allAccessories,
  callerRole,
  ownerEmail,
  developerMode,
}: ShareDialogProps) {
  const [copied, setCopied] = useState(false);
  const [addingPasscode, setAddingPasscode] = useState(false);
  const [newPasscode, setNewPasscode] = useState('');
  const [newPasscodeName, setNewPasscodeName] = useState('');
  const [newPasscodeRole, setNewPasscodeRole] = useState<AccessRole>('view');
  const [newPasscodeSchedule, setNewPasscodeSchedule] = useState<AccessSchedule | null>(null);
  const [stateEndpointOpen, setStateEndpointOpen] = useState(false);
  const [endpointsOpen, setEndpointsOpen] = useState(false);
  const [endpointCopied, setEndpointCopied] = useState<string | null>(null);

  // Fetch current access configuration
  const { data: accessData, refetch: refetchAccess } = useQuery<GetEntityAccessResponse>(
    GET_ENTITY_ACCESS,
    {
      variables: { entityType, entityId },
      skip: !open,
      fetchPolicy: 'cache-and-network',
    }
  );

  const { data: sharingData, refetch: refetchSharing } = useQuery<GetSharingInfoResponse>(
    GET_SHARING_INFO,
    {
      variables: { entityType, entityId },
      skip: !open,
      fetchPolicy: 'cache-and-network',
    }
  );

  const [createAccess, { loading: creating }] = useMutation<CreateEntityAccessResponse>(CREATE_ENTITY_ACCESS);
  const [updateAccess, { loading: updating }] = useMutation<UpdateEntityAccessResponse>(UPDATE_ENTITY_ACCESS);
  const [deleteAccess, { loading: deleting }] = useMutation<DeleteEntityAccessResponse>(DELETE_ENTITY_ACCESS);

  // Home members (only for homes) — the list itself is <HomeMembers>.
  const isHome = entityType === 'home';
  const canManageSharing = !callerRole || callerRole === 'owner' || callerRole === 'admin';
  const canManageMembers = isHome && canManageSharing;

  // Parse access records
  const accessList = accessData?.entityAccess || [];
  const publicAccess = accessList.find(a => a.accessType === 'public');
  const passcodeAccess = accessList.filter(a => a.accessType === 'passcode');
  const sharingInfo = sharingData?.sharingInfo;

  // Current public access state
  const publicState: PublicAccessState = publicAccess
    ? (publicAccess.role as PublicAccessState)
    : 'off';

  const shareUrl = sharingInfo?.shareUrl || '';

  // Reset state when dialog closes
  useEffect(() => {
    if (!open) {
      setAddingPasscode(false);
      setNewPasscode('');
      setNewPasscodeName('');
      setNewPasscodeRole('view');
      setNewPasscodeSchedule(null);
      setStateEndpointOpen(false);
      setEndpointsOpen(false);
      setEndpointCopied(null);
    }
  }, [open]);

  // Base API URL for share endpoints (control + state)
  const shareApiUrl = shareUrl ? `${config.apiUrl}${new URL(shareUrl, window.location.origin).pathname}` : '';

  // Generate available HTTP control endpoints based on entity type and characteristics
  const getControlEndpoints = () => {
    if (!shareUrl) return [];

    // All possible endpoints with their matching characteristic types
    // Note: characteristic types are normalized (lowercase, underscores to hyphens)
    const allEndpoints = [
      { action: 'on', label: 'Turn On', url: `${shareApiUrl}/on`, chars: ['on', 'power-state', 'active'] },
      { action: 'off', label: 'Turn Off', url: `${shareApiUrl}/off`, chars: ['on', 'power-state', 'active'] },
      { action: 'toggle', label: 'Toggle', url: `${shareApiUrl}/toggle`, chars: ['on', 'power-state', 'active'] },
      { action: 'brightness', label: 'Set Brightness', url: `${shareApiUrl}/brightness/{0-100}`, chars: ['brightness'] },
      { action: 'color', label: 'Set Color', url: `${shareApiUrl}/color/{hue}/{saturation}`, chars: ['hue', 'saturation'] },
      { action: 'temp', label: 'Color Temperature', url: `${shareApiUrl}/temp/{mirek}`, chars: ['color-temperature'] },
      { action: 'position', label: 'Set Position', url: `${shareApiUrl}/position/{0-100}`, chars: ['target-position', 'current-position'] },
      { action: 'lock', label: 'Lock', url: `${shareApiUrl}/lock`, chars: ['lock-target-state', 'lock-current-state'] },
      { action: 'unlock', label: 'Unlock', url: `${shareApiUrl}/unlock`, chars: ['lock-target-state', 'lock-current-state'] },
    ];

    // For multi-accessory types, check if we have accessory data for filtering
    const multiAccessoryTypes = ['collection', 'collection_group', 'room', 'room_group', 'home'];
    if (multiAccessoryTypes.includes(entityType)) {
      if (allAccessories && allAccessories.length > 0) {
        // Check if all accessories share the same primary service type
        const types = new Set(allAccessories.map(a => getPrimaryServiceType(a)).filter(Boolean));
        if (types.size > 1) {
          // Mixed types — return empty to signal mixed state
          return [];
        }
        // Uniform type — filter by the union of characteristics across all accessories
        const chars = allAccessories.flatMap(a =>
          a.services?.flatMap(s => s.characteristics?.map(c => c.characteristicType) || []) || []
        );
        const normalizedChars = chars.map(c => c.toLowerCase().replace(/_/g, '-'));
        return allEndpoints
          .filter(ep => ep.chars.some(c => normalizedChars.includes(c)))
          .map(({ action, label, url }) => ({ action, label, url }));
      }
      // No accessory data provided — show all endpoints (backward compat for home/room)
      return allEndpoints.map(({ action, label, url }) => ({ action, label, url }));
    }

    // For single accessory or accessory_group, filter by available characteristics
    if (availableCharacteristics && availableCharacteristics.length > 0) {
      const normalizedChars = availableCharacteristics.map(c => c.toLowerCase().replace(/_/g, '-'));
      return allEndpoints
        .filter(ep => ep.chars.some(c => normalizedChars.includes(c)))
        .map(({ action, label, url }) => ({ action, label, url }));
    }

    // If no characteristics provided for accessory types, show common ones
    return allEndpoints.map(({ action, label, url }) => ({ action, label, url }));
  };

  const handleCopyEndpoint = async (url: string, action: string) => {
    const w = window as any;
    if (w.webkit?.messageHandlers?.homecast) {
      w.webkit.messageHandlers.homecast.postMessage({ action: 'copy', text: url });
    } else {
      await navigator.clipboard.writeText(url);
    }
    setEndpointCopied(action);
    toast.success('Endpoint copied');
    setTimeout(() => setEndpointCopied(null), 2000);
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    const w = window as any;
    // Use native bridge if running in Mac app
    if (w.webkit?.messageHandlers?.homecast) {
      w.webkit.messageHandlers.homecast.postMessage({ action: 'copy', text: shareUrl });
    } else {
      await navigator.clipboard.writeText(shareUrl);
    }
    setCopied(true);
    toast.success('Link copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenLink = () => {
    if (!shareUrl) return;
    const w = window as any;
    // Use native bridge if running in Mac app
    if (w.webkit?.messageHandlers?.homecast) {
      w.webkit.messageHandlers.homecast.postMessage({ action: 'openUrl', url: shareUrl });
    } else {
      window.open(shareUrl, '_blank');
    }
  };

  const handleRefetch = () => {
    refetchAccess();
    refetchSharing();
    onUpdated?.();
  };

  const handlePublicAccessChange = async (newState: PublicAccessState) => {
    if (newState === publicState) return;

    try {
      if (newState === 'off') {
        // Remove public access
        if (publicAccess) {
          const result = await deleteAccess({ variables: { accessId: publicAccess.id } });
          if (result.data?.deleteEntityAccess.success) {
            toast.success('Public access disabled');
            handleRefetch();
          } else {
            toast.error(result.data?.deleteEntityAccess.error || 'Failed to disable');
          }
        }
      } else if (publicAccess) {
        // Update existing public access
        const result = await updateAccess({
          variables: { accessId: publicAccess.id, role: newState },
        });
        if (result.data?.updateEntityAccess.success) {
          toast.success(`Public access set to ${newState}`);
          handleRefetch();
        } else {
          toast.error(result.data?.updateEntityAccess.error || 'Failed to update');
        }
      } else {
        // Create new public access
        const result = await createAccess({
          variables: {
            entityType,
            entityId,
            accessType: 'public',
            role: newState,
            homeId,
            entityName,
          },
        });
        if (result.data?.createEntityAccess.success) {
          toast.success(`Public access enabled (${newState})`);
          handleRefetch();
        } else {
          toast.error(result.data?.createEntityAccess.error || 'Failed to enable');
        }
      }
    } catch {
      toast.error('Failed to update public access');
    }
  };

  const handleAddPasscode = async () => {
    if (!newPasscode.trim()) {
      toast.error('Passcode is required');
      return;
    }

    try {
      const result = await createAccess({
        variables: {
          entityType,
          entityId,
          accessType: 'passcode',
          role: newPasscodeRole,
          homeId,
          passcode: newPasscode,
          name: newPasscodeName.trim() || undefined,
          entityName,
          accessSchedule: newPasscodeSchedule ? JSON.stringify(newPasscodeSchedule) : undefined,
        },
      });

      if (result.data?.createEntityAccess.success) {
        toast.success('Passcode created');
        setAddingPasscode(false);
        setNewPasscode('');
        setNewPasscodeName('');
        setNewPasscodeRole('view');
        setNewPasscodeSchedule(null);
        handleRefetch();
      } else {
        toast.error(result.data?.createEntityAccess.error || 'Failed to add passcode');
      }
    } catch {
      toast.error('Failed to add passcode');
    }
  };

  const handleDeletePasscode = async (accessId: string) => {
    try {
      const result = await deleteAccess({ variables: { accessId } });
      if (result.data?.deleteEntityAccess.success) {
        toast.success('Passcode removed');
        handleRefetch();
      } else {
        toast.error(result.data?.deleteEntityAccess.error || 'Failed to remove');
      }
    } catch {
      toast.error('Failed to remove passcode');
    }
  };

  const isLoading = creating || updating || deleting;

  // What is being shared, in a line under the title.
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const shareScopeSummary = (() => {
    const rooms = propRoomCount ?? sharingInfo?.roomCount;
    const accessories = propAccessoryCount ?? sharingInfo?.accessoryCount;
    const groups = sharingInfo?.groupCount;
    const parts: string[] = [];
    if ((entityType === 'home' || entityType === 'room_group') && rooms != null) parts.push(plural(rooms, 'room', 'rooms'));
    if (entityType === 'collection' && groups != null) parts.push(plural(groups, 'group', 'groups'));
    if (entityType !== 'accessory' && entityType !== 'room_group' && accessories != null) {
      parts.push(plural(accessories, 'accessory', 'accessories'));
    }
    if (entityType === 'accessory') return 'This one accessory.';
    return parts.length > 0 ? `${parts.join(' and ')}.` : `Everything in this ${SHARE_NOUN[entityType]}.`;
  })();

  // What the link does as things stand, in one sentence.
  const shareNoun = SHARE_NOUN[entityType];
  const linkOpensForSomeone = publicState !== 'off' || passcodeAccess.length > 0;
  const linkSummary = publicState === 'control'
    ? `Anyone who has the link can see and control this ${shareNoun}. No account needed.`
    : publicState === 'view'
      ? `Anyone who has the link can see this ${shareNoun}, but not change anything. No account needed.`
      : passcodeAccess.length > 0
        ? 'The link asks for a passcode before it opens.'
        : 'The link opens for nobody yet. Choose View or Control, or create a passcode below.';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No autofocus: it lands on "Off" and rings it as though it were chosen. */}
      <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-hidden overflow-y-auto" onOpenAutoFocus={e => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Share "{entityName}"</DialogTitle>
          <DialogDescription>{shareScopeSummary}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4 min-w-0">
          {/* Link: who it lets in, then the link itself.

              These were two blocks that never mentioned each other — a "Share
              Link" you could copy whatever it did, and further down three tall
              "Public Access" tiles that decided whether it did anything. They
              are one control now, and a sentence under it says what the link
              does as it stands. */}
          {canManageSharing && (
            <div className="space-y-2" data-testid="share-link">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Link</p>
              <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                <div className="space-y-2">
                  <p className="text-sm">Anyone with the link</p>
                  <div role="radiogroup" aria-label="Anyone with the link" className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5">
                    {LINK_ACCESS_OPTIONS.map(({ id, label, Icon }) => {
                      const selected = publicState === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={isLoading}
                          onClick={() => handlePublicAccessChange(id)}
                          className={cn(
                            'flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                            selected ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                            isLoading && 'cursor-not-allowed opacity-50',
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground" data-testid="share-link-summary">{linkSummary}</p>
                {shareUrl && (
                  // Still there when it opens for nobody — a link someone was
                  // sent must stay findable — but dimmed, and the line above
                  // says why.
                  <div className={cn('space-y-2', !linkOpensForSomeone && 'opacity-50')}>
                    {/* A row to itself: beside three buttons it was clipped to
                        "https://l" on a phone. */}
                    <Input value={shareUrl} readOnly aria-label="Share link" className="h-9 font-mono text-xs selectable" />
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" size="sm" className="h-9 flex-1" onClick={handleCopyLink}>
                        {copied ? <Check className="h-4 w-4 mr-1.5" /> : <Copy className="h-4 w-4 mr-1.5" />}
                        {copied ? 'Copied' : 'Copy link'}
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="h-9 flex-1" onClick={handleOpenLink}>
                        <ExternalLink className="h-4 w-4 mr-1.5" />
                        Open
                      </Button>
                      <ShareQRCode shareUrl={shareUrl} entityName={entityName} className="h-9 w-9 shrink-0" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Read State Endpoint */}
          {developerMode && shareUrl && canManageSharing && publicState !== 'off' && (
            <Collapsible open={stateEndpointOpen} onOpenChange={setStateEndpointOpen}>
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="w-full flex items-center justify-between text-sm font-medium hover:text-foreground transition-colors"
                >
                  <span>State Endpoint</span>
                  <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", stateEndpointOpen && "rotate-90")} />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-2 pt-3">
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono bg-muted px-2.5 py-1.5 rounded overflow-x-auto whitespace-nowrap scrollbar-thin selectable">
                    {shareApiUrl}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    onClick={() => handleCopyEndpoint(shareApiUrl, 'state')}
                    title="Copy state endpoint"
                  >
                    {endpointCopied === 'state' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Returns current state of all accessories as JSON. Works with any access level.
                </p>
              </CollapsibleContent>
            </Collapsible>
          )}

          {/* Share Control Endpoints */}
          {developerMode && shareUrl && canManageSharing && (() => {
            // Control endpoints don't apply to homes/rooms (mixed device types)
            if (entityType === 'home' || entityType === 'room') return null;

            const hasControlAccess = publicState === 'control' || passcodeAccess.some(p => p.role === 'control');
            const controlPasscodes = passcodeAccess.filter(p => p.role === 'control');
            const endpoints = getControlEndpoints();

            // Check if this is a mixed-type collection (allAccessories provided but types differ)
            const isMixedType = allAccessories && allAccessories.length > 0 &&
              new Set(allAccessories.map(a => getPrimaryServiceType(a)).filter(Boolean)).size > 1;

            // Don't show section if no endpoints available and not mixed type (e.g., sensor-only accessory)
            if (endpoints.length === 0 && !isMixedType) return null;

            return (
              <Collapsible open={endpointsOpen} onOpenChange={setEndpointsOpen}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="w-full flex items-center justify-between text-sm font-medium hover:text-foreground transition-colors"
                  >
                    <span>Control Endpoints</span>
                    <ChevronRight className={cn("h-4 w-4 text-muted-foreground transition-transform", endpointsOpen && "rotate-90")} />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-2 pt-3 max-w-md">
                  {isMixedType ? (
                    <div className="flex items-start gap-2 px-2 py-2 bg-muted/50 rounded text-xs text-muted-foreground">
                      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>
                        Control endpoints are available when all devices are the same type.
                        This {entityType === 'collection_group' ? 'group' : 'collection'} contains a mix of device types.
                      </span>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-muted-foreground px-2">
                        Control via simple URLs (GET or POST).
                        {publicState === 'control'
                          ? ' Anyone with the link can use these endpoints.'
                          : !hasControlAccess
                          ? ' Requires public control access or a passcode with control access.'
                          : ` Add ?passcode=xxx to authenticate${controlPasscodes.length === 1 ? ` (${controlPasscodes[0].name || 'passcode'})` : ''}.`
                        }
                      </p>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto">
                        {endpoints.map((ep) => (
                          <div key={ep.action} className="flex items-center gap-2 px-2">
                            <code className="flex-1 text-xs font-mono bg-muted px-2 py-1.5 rounded overflow-x-auto whitespace-nowrap scrollbar-thin selectable">
                              {ep.url}
                            </code>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 shrink-0"
                              onClick={() => handleCopyEndpoint(ep.url, ep.action)}
                              title={`Copy ${ep.label} endpoint`}
                            >
                              {endpointCopied === ep.action ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          </div>
                        ))}
                      </div>
                      {publicState !== 'control' && controlPasscodes.length > 0 && (
                        <p className="text-xs text-muted-foreground px-2 pt-1 border-t">
                          Example: <code className="bg-muted px-1 rounded selectable">{`${shareApiUrl}/on?passcode=yourcode`}</code>
                        </p>
                      )}
                    </>
                  )}
                </CollapsibleContent>
              </Collapsible>
            );
          })()}

          {/* Public Access Section */}
          {!canManageSharing && (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Sharing</p>
              <p className="text-xs text-muted-foreground">Only home owners and admins can manage sharing settings.</p>
            </div>
          )}

          {/* Passcodes Section */}
          {canManageSharing && (
          // Styled as the Members block below it is: the same small-caps
          // heading, a named button rather than a bare "+", and the rows in a
          // card. The two sit one above the other and are the same kind of
          // thing — a list of who can get in.
          <div className={`space-y-2 ${publicState === 'control' ? 'opacity-50' : ''}`} data-testid="share-passcodes">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Passcodes</p>
              {publicState !== 'control' && (
                <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setAddingPasscode(true)}>
                  <KeyRound className="h-3.5 w-3.5" /> Create passcode
                </Button>
              )}
            </div>

            {publicState === 'control' ? (
              <p className="text-xs text-muted-foreground bg-muted/50 p-2 rounded-md">
                Passcodes are not needed when public control access is enabled. Anyone with the link can already control this {entityType}.
              </p>
            ) : null}

            {/* Existing passcodes */}
            {passcodeAccess.length === 0 && publicState !== 'control' && (
              <p className="text-xs text-muted-foreground">
                No passcodes yet. A passcode opens this link for whoever you give it to, with its own
                access and schedule.
              </p>
            )}
            {passcodeAccess.length > 0 && (
              <div className="rounded-lg border bg-muted/30 p-1">
                {passcodeAccess.map((access) => {
                  const schedule = access.accessSchedule
                    ? JSON.parse(access.accessSchedule) as AccessSchedule
                    : null;
                  const scheduleSummary = formatScheduleSummary(schedule);
                  return (
                    <div
                      key={access.id}
                      className="flex items-center gap-2 px-2 py-1.5"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm truncate">{access.name || 'Passcode'}</div>
                        {schedule && (
                          <div className="text-xs text-muted-foreground truncate">
                            {scheduleSummary}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="px-2 text-xs text-muted-foreground capitalize">{access.role}</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeletePasscode(access.id)}
                          disabled={isLoading}
                          aria-label={`Delete ${access.name || 'passcode'}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add passcode dialog */}
            <Dialog open={addingPasscode} onOpenChange={setAddingPasscode}>
              <DialogContent className="sm:max-w-[450px] max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Create Passcode</DialogTitle>
                  <DialogDescription>
                    Create a passcode for access to this {entityType}.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="passcode-name">Name (optional)</Label>
                    <Input
                      id="passcode-name"
                      placeholder="e.g., Guest access"
                      value={newPasscodeName}
                      onChange={(e) => setNewPasscodeName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="passcode">Passcode</Label>
                    <Input
                      id="passcode"
                      type="text"
                      placeholder="Enter passcode"
                      value={newPasscode}
                      onChange={(e) => setNewPasscode(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Access Level</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewPasscodeRole('view')}
                        className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all ${
                          newPasscodeRole === 'view'
                            ? 'border-primary bg-primary/10'
                            : 'border-muted hover:border-muted-foreground/50'
                        }`}
                      >
                        <Eye className={`h-5 w-5 ${newPasscodeRole === 'view' ? 'text-primary' : 'text-muted-foreground'}`} />
                        <span className={`text-sm font-medium ${newPasscodeRole === 'view' ? 'text-primary' : ''}`}>View</span>
                        <span className="text-xs text-muted-foreground text-center">Can see accessories</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewPasscodeRole('control')}
                        className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all ${
                          newPasscodeRole === 'control'
                            ? 'border-primary bg-primary/10'
                            : 'border-muted hover:border-muted-foreground/50'
                        }`}
                      >
                        <Zap className={`h-5 w-5 ${newPasscodeRole === 'control' ? 'text-primary' : 'text-muted-foreground'}`} />
                        <span className={`text-sm font-medium ${newPasscodeRole === 'control' ? 'text-primary' : ''}`}>Control</span>
                        <span className="text-xs text-muted-foreground text-center">Can control accessories</span>
                      </button>
                    </div>
                  </div>

                  {/* Schedule Picker */}
                  <div className="pt-2 border-t">
                    <SchedulePicker
                      schedule={newPasscodeSchedule}
                      onChange={setNewPasscodeSchedule}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setAddingPasscode(false);
                      setNewPasscode('');
                      setNewPasscodeName('');
                      setNewPasscodeSchedule(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleAddPasscode}
                    disabled={!newPasscode.trim() || isLoading}
                  >
                    {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Create passcode
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

          </div>
          )}

          {/* Members Section (homes only, not in Community mode — roles are global) */}
          {isHome && canManageMembers && !isCommunity && (
            <HomeMembers homeId={entityId} homeName={entityName} ownerEmail={ownerEmail} />
          )}

          {/* View All Shared Items */}
          {onViewAllSharedItems && (
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                onOpenChange(false);
                onViewAllSharedItems();
              }}
            >
              <List className="h-4 w-4 mr-2" />
              View All Shared Items
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
