/**
 * Every operation the app can send has an answer on the demo.
 *
 * The demo runs the real app, so whatever a button sends, the sandbox has to
 * answer: an operation it does not know comes back empty, and the visitor sees
 * a failure. This reads the app's own GraphQL documents and holds the sandbox
 * to them. Each operation either has an answer carrying every field the
 * document asks for, or is named below as one the demo cannot reach.
 *
 * A new operation added to the app fails here until one or the other is true.
 */
import type { DocumentNode, FragmentDefinitionNode, OperationDefinitionNode, SelectionSetNode } from 'graphql';
import { describe, expect, it } from 'vitest';
import * as mutations from '@/lib/graphql/mutations';
import * as queries from '@/lib/graphql/queries';
import { demoGraphQL } from '../backend';
import { HOME_ID } from '../fixtures';

type Json = Record<string, unknown>;

/**
 * Operations with no answer, and why none is needed. Matched on the
 * operation's name, which is an identifier in the app's own code.
 */
const UNREACHABLE: [RegExp, string][] = [
  [/^(Login|Signup|SignupExtended|GetSignupSupport|VerifyEmail|ResendVerificationEmail|ResendVerificationEmailExtended|RequestPasswordReset|ResetPassword)$/, 'signing in and up: the demo is never signed out'],
  [/^(GetPublicEntity|PublicEntity)/, 'a share link page, which is not the dashboard'],
  [/^(RegisterPushToken|UnregisterPushToken|ValidateApplePurchase)$/, 'the phone and Mac apps only'],
  [/^(Relay[A-Z]|RescanRelayHomes|ReloadRelay|ResendRelayInviteEmail|MyRelayInviteBoard|GetMyManagedRelayInfo|ConfirmInviteSent|ResetInviteStatus)/, 'a relay Mac only'],
  [/^(UpdateEnrollmentAppleId|VerifyCloudManagedHome|ResolveCloudManagedHomeId|UpdateCloudManagedHomeName|GetPendingEnrollments|CreateCloudManagedCheckoutOnRelay)$/, 'cloud relay enrolment, which the demo account has none of'],
  [/^(DowngradeToStandard)$/, 'retired: nothing in the app sends it'],
  [/^(BeginAppleHome|RemoveAppleHome)$/, 'the Apple Home connection itself, which needs a real iPhone at a real home: refused'],
  [/^(HealthCheck|Health)$/, 'a connection probe, not part of any screen'],
  [/^(GetManagedRelay|GetMqttHomes$)/, 'the managed relay dashboard and the MQTT browser, which are other pages'],
  [/^(GetStagingEnvironment|WakeStaging|GetIsWaitlistMode)$/, 'staging and the waiting list, which the demo account is on neither of'],
];

function operations(module: Record<string, unknown>): { name: string; operation: OperationDefinitionNode; fragments: Map<string, FragmentDefinitionNode> }[] {
  const found = [];
  for (const value of Object.values(module)) {
    const document = value as DocumentNode;
    if (!document || document.kind !== 'Document') continue;
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of document.definitions) if (definition.kind === 'FragmentDefinition') fragments.set(definition.name.value, definition);
    for (const definition of document.definitions) {
      if (definition.kind === 'OperationDefinition' && definition.name) found.push({ name: definition.name.value, operation: definition, fragments });
    }
  }
  return found;
}

/** Something plausible for each variable, by its name: an id that exists, or an empty document. */
function variables(operation: OperationDefinitionNode): Json {
  const known: Json = {
    homeId: HOME_ID, accessoryId: 'acc-lr-ceiling', characteristicType: 'power_state', value: 'true',
    entityType: 'home', entityId: HOME_ID, collectionId: 'col-all-lights', sceneId: 'scene-morning',
    automationId: 'hk-auto-1', webhookId: 'webhook-1', tokenId: 'token-1', clientId: 'claude-client-id',
    email: 'jordan@example.com', role: 'view', accessId: 'ea-public', accessType: 'public', groupId: 'sg-all-lights',
    deviceId: 'mac_relay-1', name: 'Demo', url: 'https://example.com/hook', enabled: true, muted: true,
    scope: 'device', deviceFingerprint: 'web-demo', roomIds: [], series: [], fromTs: Date.now() - 3_600_000, toTs: Date.now(),
    data: '{"name":"Demo"}', actions: '[]', trigger: '{"type":"time"}', payload: '{"items":[]}', layoutJson: '{}', homePermissions: '{}',
    dealId: 'deal-1', manufacturer: 'Philips', model: 'Hue',
    tileId: 'tile-home',
  };
  const given: Json = {};
  for (const definition of operation.variableDefinitions ?? []) {
    const name = definition.variable.name.value;
    if (name in known) given[name] = known[name];
  }
  return given;
}

/** Every field the document selects that the answer does not carry, as paths. */
function missing(value: unknown, selections: SelectionSetNode, fragments: Map<string, FragmentDefinitionNode>, path: string): string[] {
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap((item, index) => missing(item, selections, fragments, `${path}[${index}]`));
  const gaps: string[] = [];
  for (const selection of selections.selections) {
    if (selection.kind === 'FragmentSpread') {
      const fragment = fragments.get(selection.name.value);
      if (fragment) gaps.push(...missing(value, fragment.selectionSet, fragments, path));
    } else if (selection.kind === 'InlineFragment') {
      gaps.push(...missing(value, selection.selectionSet, fragments, path));
    } else if (selection.name.value !== '__typename') {
      const key = selection.alias?.value ?? selection.name.value;
      const here = `${path}.${key}`;
      if (!(key in (value as Json))) gaps.push(here);
      else if (selection.selectionSet) gaps.push(...missing((value as Json)[key], selection.selectionSet, fragments, here));
    }
  }
  return gaps;
}

const all = [...operations(queries), ...operations(mutations)];

describe('the demo answers what the app sends', () => {
  it('finds the app\'s operations', () => {
    expect(all.length).toBeGreaterThan(100);
  });

  // Queries first: a change may remove the very thing a later read is asked for.
  const ordered = [...all].sort((a, b) => Number(a.operation.operation === 'mutation') - Number(b.operation.operation === 'mutation'));
  for (const { name, operation, fragments } of ordered) {
    const reason = UNREACHABLE.find(([pattern]) => pattern.test(name))?.[1];
    if (reason) continue;
    it(`${name}`, () => {
      const answer = demoGraphQL(name, variables(operation));
      expect(answer, `${name} has no answer on the demo`).toBeDefined();
      expect(missing(answer, operation.selectionSet, fragments, name), `${name} is missing fields the app asks for`).toEqual([]);
    });
  }

  it('lists nothing as unreachable that is in fact answered', () => {
    const stale = all.filter(({ name, operation }) => UNREACHABLE.some(([pattern]) => pattern.test(name)) && demoGraphQL(name, variables(operation)) !== undefined);
    expect(stale.map((item) => item.name)).toEqual([]);
  });
});
