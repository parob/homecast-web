import { HOME_RELIABILITY_FIELDS } from './reliability';
import { gql } from '@apollo/client/core';

export const HEALTH_CHECK = gql`
  query Health {
    health
  }
`;

export const GET_VERSION = gql`
  query GetVersion {
    version
    deployedAt
  }
`;

/** Whether staging is running, and until when if it was woken. Staff only. */
export const GET_STAGING_ENVIRONMENT = gql`
  query GetStagingEnvironment {
    stagingEnvironment {
      available
      running
      starting
      awakeUntil
      error
    }
  }
`;

export const GET_IS_WAITLIST_MODE = gql`
  query GetIsWaitlistMode {
    isWaitlistMode
  }
`;

/**
 * What signup takes besides the account: a marker for the verification link
 * (lib/signup-verification), and an advert's click reference (lib/ad-click).
 * Asked on its own so that a server without the fields fails this and
 * nothing else.
 */
export const GET_SIGNUP_SUPPORT = gql`
  query GetSignupSupport {
    signupMarker
    adConversions
  }
`;

export const GET_BACKGROUND_PRESETS = gql`
  query GetBackgroundPresets {
    backgroundPresets {
      id
      name
      url
      category
    }
  }
`;

export const GET_USER_BACKGROUNDS = gql`
  query GetUserBackgrounds {
    userBackgrounds {
      url
      thumbnailUrl
      filename
    }
  }
`;

export const GET_ME = gql`
  query GetMe {
    me {
      id
      email
      name
      createdAt
      lastLoginAt
      isAdmin
      accountType
      stagingAccess
    }
  }
`;

export const GET_ACCOUNT = gql`
  query GetAccount {
    account {
      accountType
      accessoryLimit
      adsenseAdsEnabled
      smartDealsEnabled
      hasSubscription
      cloudSignupsAvailable
      subscriptionSource
    }
  }
`;

export const GET_ACTIVE_DEALS = gql`
  query GetActiveDeals($marketplace: String, $accessories: [AccessoryInput!]) {
    activeDeals(marketplace: $marketplace, accessories: $accessories) {
      id
      deviceId
      deviceName
      deviceManufacturer
      productName
      dealPrice
      regularPrice
      discountPercentage
      dealTitle
      dealTier
      currency
      dealUrl
      imageUrl
      expiresAt
      quantity
      listingType
      unitPrice
      allTimeLow
      isNearAtl
      atlIsMeaningful
      baselineSource
      mappings {
        manufacturer
        model
      }
    }
  }
`;

export const GET_DEAL_PRICE_HISTORY = gql`
  query GetDealPriceHistory($dealId: String!) {
    dealPriceHistory(dealId: $dealId) {
      date
      price
    }
  }
`;

export const GET_TRACKED_ACCESSORIES = gql`
  query GetTrackedAccessories($marketplace: String, $accessories: [AccessoryInput!]) {
    trackedAccessories(marketplace: $marketplace, accessories: $accessories) {
      manufacturer
      model
    }
  }
`;

export const GET_ACCESSORY_PRICE_INFO = gql`
  query GetAccessoryPriceInfo(
    $manufacturer: String!
    $model: String!
    $marketplace: String
    $days: Int
  ) {
    accessoryPriceInfo(
      manufacturer: $manufacturer
      model: $model
      marketplace: $marketplace
      days: $days
    ) {
      productName
      imageUrl
      currency
      marketplace
      dealUrl
      currentPrice
      regularPrice
      allTimeLow
      allTimeLowDate
      avg30dPrice
      trackedSince
      lastCheckedAt
      pricePointCount
      isNearAtl
      baselineSource
      priceHistory {
        date
        price
      }
      deal {
        id
        dealPrice
        regularPrice
        discountPercentage
        dealTier
        dealUrl
        currency
      }
    }
  }
`;

export const GET_SESSIONS = gql`
  query GetSessions {
    sessions {
      id
      deviceId
      name
      sessionType
      lastSeenAt
      homeIds
      subscriptions {
        id
        scopeType
        scopeId
      }
    }
  }
`;

export const GET_SESSION = gql`
  query GetSession($deviceId: String!) {
    session(deviceId: $deviceId) {
      id
      deviceId
      name
      sessionType
      lastSeenAt
    }
  }
`;

export const GET_CONNECTION_DEBUG_INFO = gql`
  query GetConnectionDebugInfo {
    connectionDebugInfo {
      serverInstanceId
      pubsubEnabled
      pubsubSlot
      deviceConnected
      deviceId
      deviceInstanceId
      routingMode
    }
  }
`;

// HomeKit queries (require connected Mac app)

export const GET_HOMES = gql`
  query GetHomes {
    homes {
      id
      name
      isPrimary
      roomCount
      accessoryCount
      role
      isAdmin
    }
  }
`;

export const GET_CACHED_HOMES = gql`
  query GetCachedHomes {
    cachedHomes {
      id
      hcId
      name
      updatedAt
      role
      ownerEmail
      mqttEnabled
      relayConnected
      relayLastSeenAt
    }
  }
`;

// The MQTT browser needs the canonical serving identity as well as the fact.
export const GET_MQTT_HOMES = gql`
  query GetMqttHomes {
    me { id email name accountType }
    cachedHomes {
      id hcId name role ownerEmail mqttEnabled
      serving { state by kind since graceEndsAt }
    }
  }
`;

export const GET_ROOMS = gql`
  query GetRooms($homeId: String!) {
    rooms(homeId: $homeId) {
      id
      name
      accessoryCount
    }
  }
`;

export const GET_ACCESSORIES = gql`
  query GetAccessories($homeId: String, $roomId: String) {
    accessories(homeId: $homeId, roomId: $roomId) {
      id
      name
      homeId
      category
      isReachable
      roomId
      roomName
      services {
        id
        name
        serviceType
        characteristics {
          id
          characteristicType
          value
          isReadable
          isWritable
          validValues
          minValue
          maxValue
          stepValue
        }
      }
    }
  }
`;

export const GET_ACCESSORY = gql`
  query GetAccessory($accessoryId: String!) {
    accessory(accessoryId: $accessoryId) {
      id
      name
      category
      isReachable
      roomId
      roomName
      services {
        id
        name
        serviceType
        characteristics {
          id
          characteristicType
          value
          isReadable
          isWritable
          validValues
          minValue
          maxValue
          stepValue
        }
      }
    }
  }
`;

export const GET_SCENES = gql`
  query GetScenes($homeId: String!) {
    scenes(homeId: $homeId) {
      id
      name
      actionCount
      actionSetType
      automationName
      actions
    }
  }
`;

export const GET_AUTOMATIONS = gql`
  query GetAutomations($homeId: String!) {
    automations(homeId: $homeId) {
      id
      name
      isEnabled
      trigger {
        type
        fireDate
        recurrence
        timeZone
        events {
          type
          accessoryId
          accessoryName
          characteristicType
          triggerValue
          significantEvent
          offsetMinutes
          latitude
          longitude
          radius
          notifyOnEntry
          notifyOnExit
          presenceType
          presenceEvent
          calendarComponents
          durationSeconds
        }
        endEvents {
          type
          accessoryId
          accessoryName
          characteristicType
          triggerValue
          significantEvent
          offsetMinutes
        }
        conditions {
          type
          accessoryId
          accessoryName
          characteristicType
          operator
          value
          beforeTime
          afterTime
          beforeEvent
          afterEvent
          offsetMinutes
          predicateFormat
          conditions
        }
        recurrences
        executeOnce
        activationState
        conditionGroups
      }
      actions {
        accessoryId
        accessoryName
        characteristicType
        targetValue
      }
      lastFireDate
      homeId
    }
  }
`;

// A shared home's automations, read-only, for a link to a whole home. The same
// selection as GET_AUTOMATIONS, so a share answers the dashboard's own query
// with it unchanged; the server leaves a location trigger's coordinates null.
export const GET_PUBLIC_ENTITY_AUTOMATIONS = gql`
  query GetPublicEntityAutomations($shareHash: String!, $passcode: String) {
    publicEntityAutomations(shareHash: $shareHash, passcode: $passcode) {
      id
      name
      isEnabled
      trigger {
        type
        fireDate
        recurrence
        timeZone
        events {
          type
          accessoryId
          accessoryName
          characteristicType
          triggerValue
          significantEvent
          offsetMinutes
          latitude
          longitude
          radius
          notifyOnEntry
          notifyOnExit
          presenceType
          presenceEvent
          calendarComponents
          durationSeconds
        }
        endEvents {
          type
          accessoryId
          accessoryName
          characteristicType
          triggerValue
          significantEvent
          offsetMinutes
        }
        conditions {
          type
          accessoryId
          accessoryName
          characteristicType
          operator
          value
          beforeTime
          afterTime
          beforeEvent
          afterEvent
          offsetMinutes
          predicateFormat
          conditions
        }
        recurrences
        executeOnce
        activationState
        conditionGroups
      }
      actions {
        accessoryId
        accessoryName
        characteristicType
        targetValue
      }
      lastFireDate
      homeId
    }
  }
`;

export const GET_SERVICE_GROUPS = gql`
  query GetServiceGroups($homeId: String!) {
    serviceGroups(homeId: $homeId) {
      id
      name
      serviceIds
      accessoryIds
    }
  }
`;

export const SET_SERVICE_GROUP = gql`
  mutation SetServiceGroup($homeId: String!, $groupId: String!, $characteristicType: String!, $value: String!) {
    setServiceGroup(homeId: $homeId, groupId: $groupId, characteristicType: $characteristicType, value: $value) {
      success
      groupId
      affectedCount
    }
  }
`;

// User Settings
export const GET_SETTINGS = gql`
  query GetSettings {
    settings {
      data
    }
  }
`;

export const UPDATE_SETTINGS = gql`
  mutation UpdateSettings($data: String!) {
    updateSettings(data: $data) {
      success
      settings {
        data
      }
    }
  }
`;

// Collections
export const GET_COLLECTIONS = gql`
  query GetCollections {
    collections {
      id
      name
      payload
      createdAt
    }
  }
`;


// --- Entity Access Queries (Unified Sharing) ---

export const GET_ENTITY_ACCESS = gql`
  query GetEntityAccess($entityType: String!, $entityId: String!) {
    entityAccess(entityType: $entityType, entityId: $entityId) {
      id
      entityType
      entityId
      accessType
      role
      name
      userId
      userEmail
      hasPasscode
      accessSchedule
      createdAt
    }
  }
`;

export const GET_SHARING_INFO = gql`
  query GetSharingInfo($entityType: String!, $entityId: String!) {
    sharingInfo(entityType: $entityType, entityId: $entityId) {
      isShared
      hasPublic
      publicRole
      passcodeCount
      userCount
      shareHash
      shareUrl
      roomCount
      accessoryCount
      groupCount
    }
  }
`;

export const GET_MY_SHARED_ENTITIES = gql`
  query GetMySharedEntities {
    mySharedEntities {
      id
      entityType
      entityId
      entityName
      homeId
      accessType
      role
      name
      userEmail
      accessSchedule
      createdAt
    }
  }
`;

// Public entity (no auth required) - for /s/:hash routes
export const GET_PUBLIC_ENTITY = gql`
  query GetPublicEntity($shareHash: String!, $passcode: String) {
    publicEntity(shareHash: $shareHash, passcode: $passcode) {
      entityType
      entityId
      entityName
      role
      requiresPasscode
      canUpgradeWithPasscode
      data
      analyticsEnabled
    }
  }
`;

// Fetch full accessory data for a shared entity (for realtime widget display)
export const GET_PUBLIC_ENTITY_ACCESSORIES = gql`
  query GetPublicEntityAccessories($shareHash: String!, $passcode: String) {
    publicEntityAccessories(shareHash: $shareHash, passcode: $passcode)
  }
`;

// --- Stored Entity Queries ---

export const GET_STORED_ENTITIES = gql`
  query GetStoredEntities($entityType: String!) {
    storedEntities(entityType: $entityType) {
      id
      entityType
      entityId
      parentId
      dataJson
      layoutJson
      updatedAt
    }
  }
`;

export const GET_STORED_ENTITY_LAYOUT = gql`
  query GetStoredEntityLayout($entityType: String!, $entityId: String!) {
    storedEntityLayout(entityType: $entityType, entityId: $entityId) {
      id
      entityType
      entityId
      parentId
      dataJson
      layoutJson
      updatedAt
    }
  }
`;

// --- Access Token Queries ---

export const GET_ACCESS_TOKENS = gql`
  query GetAccessTokens {
    accessTokens {
      id
      name
      tokenPrefix
      homePermissions
      createdAt
      lastUsedAt
      expiresAt
    }
  }
`;

// --- Webhook Queries ---

export const GET_WEBHOOKS = gql`
  query GetWebhooks($status: String, $limit: Int, $offset: Int) {
    webhooks(status: $status, limit: $limit, offset: $offset) {
      id
      name
      url
      secretPrefix
      secret
      status
      eventTypes
      homeIds
      roomIds
      accessoryIds
      collectionIds
      maxRetries
      rateLimitPerMinute
      timeoutMs
      consecutiveFailures
      lastTriggeredAt
      lastSuccessAt
      lastFailureAt
      createdAt
    }
  }
`;

export const GET_WEBHOOK = gql`
  query GetWebhook($webhookId: String!) {
    webhook(webhookId: $webhookId) {
      id
      name
      url
      secretPrefix
      secret
      status
      eventTypes
      homeIds
      roomIds
      accessoryIds
      collectionIds
      maxRetries
      rateLimitPerMinute
      timeoutMs
      consecutiveFailures
      lastTriggeredAt
      lastSuccessAt
      lastFailureAt
      createdAt
    }
  }
`;

export const GET_WEBHOOK_EVENT_TYPES = gql`
  query GetWebhookEventTypes {
    webhookEventTypes {
      eventType
      displayName
      description
      category
    }
  }
`;

export const GET_WEBHOOK_DELIVERY_HISTORY = gql`
  query GetWebhookDeliveryHistory($webhookId: String!, $limit: Int, $offset: Int, $status: String) {
    webhookDeliveryHistory(webhookId: $webhookId, limit: $limit, offset: $offset, status: $status) {
      deliveries {
        id
        webhookId
        eventType
        eventId
        status
        attemptNumber
        maxAttempts
        responseStatusCode
        responseBody
        latencyMs
        errorMessage
        createdAt
        nextRetryAt
      }
      total
      offset
      limit
    }
  }
`;

// --- Home Member Queries ---

export const GET_HOME_MEMBERS = gql`
  query GetHomeMembers($homeId: String!) {
    homeMembers(homeId: $homeId) {
      id
      homeId
      email
      name
      role
      isPending
      status
      createdAt
    }
  }
`;

export const GET_MY_SHARED_HOMES = gql`
  query GetMySharedHomes {
    mySharedHomes {
      id
      name
      updatedAt
      role
    }
  }
`;

export const GET_PENDING_INVITATIONS = gql`
  query GetPendingInvitations {
    pendingInvitations {
      id
      homeId
      homeName
      role
      inviterName
      createdAt
    }
  }
`;

// --- Managed Relay Dashboard ---

export const GET_MY_MANAGED_RELAY_INFO = gql`
  query GetMyManagedRelayInfo {
    myManagedRelayInfo {
      email
      relayConnected
      relayConnectedSince
      relayLastSeenAt
      homeCount
      maxHomes
      totalWebClientCount
      totalSubscriptionCount
      totalWebhookCount
      totalAutomationCount
      homes {
        homeId
        homeName
        accessoryCount
        roomCount
        enrollmentId
        customerEmail
        customerName
        customerAccountType
        enrollmentStatus
        enrollmentCreatedAt
        enrollmentMatchedAt
        recentControlCommands
        recentCharacteristicUpdates
        customerHasSubscription
        webClientCount
        subscriptionCount
        webhookCount
        automationCount
        mqttEnabled
        isAdmin
      }
      pendingEnrollmentCount
      activeEnrollmentCount
    }
  }
`;

export const MY_RELAY_INVITE_BOARD = gql`
  query MyRelayInviteBoard {
    myRelayInviteBoard {
      pendingInvites {
        id
        customerAppleId
        customerEmail
        region
        status
        createdAt
        acceptWindowOpen
        acceptWindowExpiresAt
      }
      candidateHomes {
        homeId
        homeName
        firstSeenAt
        unmatched
        removedByCustomer
      }
      acceptWindowOpen
    }
  }
`;

export const GET_MANAGED_RELAY_WEBHOOK_DELIVERIES = gql`
  query GetManagedRelayWebhookDeliveries($homeId: String, $status: String, $limit: Int, $offset: Int) {
    managedRelayWebhookDeliveries(homeId: $homeId, status: $status, limit: $limit, offset: $offset) {
      totalCount
      deliveries {
        id
        webhookId
        webhookName
        webhookUrl
        customerEmail
        homeName
        eventType
        eventId
        status
        attemptNumber
        maxAttempts
        responseStatusCode
        latencyMs
        errorMessage
        createdAt
        nextRetryAt
      }
    }
  }
`;

export const GET_MANAGED_RELAY_ACTIVITY = gql`
  query GetManagedRelayActivity($homeId: String, $days: Int) {
    managedRelayActivity(homeId: $homeId, days: $days) {
      totalCommands
      totalUpdates
      homes {
        homeId
        homeName
        customerEmail
        totalCommands
        totalUpdates
        days {
          date
          controlCommands
          characteristicUpdates
        }
      }
    }
  }
`;

export const GET_MANAGED_RELAY_SERVER_LOGS = gql`
  query GetManagedRelayServerLogs($homeId: String, $severity: String, $limit: Int) {
    managedRelayServerLogs(homeId: $homeId, severity: $severity, limit: $limit) {
      totalCount
      entries {
        timestamp
        severity
        message
        metadata
      }
    }
  }
`;

export const GET_MANAGED_RELAY_RECENT_LOGS = gql`
  query GetManagedRelayRecentLogs($homeId: String, $limit: Int) {
    managedRelayRecentLogs(homeId: $homeId, limit: $limit) {
      entries {
        timestamp
        logType
        summary
        status
        latencyMs
        homeName
      }
    }
  }
`;

// --- Cloud Managed Queries ---

/**
 * The relays a Cloud customer can put a home on. Its own document (not folded
 * into GET_MY_ENROLLMENTS) so a server without the field fails only this
 * query — the add dialog then falls back to its region dropdown.
 */
export const AVAILABLE_CLOUD_RELAYS = gql`
  query AvailableCloudRelays($region: String) {
    availableCloudRelays(region: $region) {
      id
      label
      region
      availability
      online
      recommended
    }
  }
`;

/**
 * How many cloud homes this customer may hold and holds. Separate from
 * GET_ACCOUNT for the same reason: a missing field must not break the account.
 */
export const CLOUD_HOME_ALLOWANCE = gql`
  query CloudHomeAllowance {
    account {
      cloudHomeLimit
      cloudHomesUsed
    }
  }
`;

export const GET_MY_ENROLLMENTS = gql`
  query GetMyEnrollments {
    myCloudManagedEnrollments {
      id
      homeName
      status
      inviteEmail
      matchedHomeId
      matchedHomeName
      needsHomeId
      createdAt
      matchedAt
      region
      codeEntryAvailable
      customerAppleId
    }
  }
`;

// --- Authorized Apps Queries ---

export const GET_AUTHORIZED_APPS = gql`
  query GetAuthorizedApps {
    authorizedApps {
      clientId
      clientName
      clientUri
      logoUri
      redirectDomain
      scope
      homePermissions
      createdAt
      lastUsedAt
      # Which of your homes it reaches, by the ids cachedHomes uses: the keys
      # of homePermissions are whichever of a home's ids the server stored.
      homes {
        id
        name
        role
      }
    }
  }
`;

// ============================================================
// Homecast Automation Engine
// ============================================================

export const HC_AUTOMATIONS = gql`
  query HcAutomations($homeId: String!) {
    hcAutomations(homeId: $homeId) {
      id
      entityType
      entityId
      parentId
      dataJson
      updatedAt
    }
  }
`;

// A shared home's Homecast automations, reduced by the server to what a card
// shows: name, on or off, and each trigger and action as its type alone.
export const GET_PUBLIC_ENTITY_HC_AUTOMATIONS = gql`
  query GetPublicEntityHcAutomations($shareHash: String!, $passcode: String) {
    publicEntityHcAutomations(shareHash: $shareHash, passcode: $passcode) {
      id
      entityType
      entityId
      parentId
      dataJson
      updatedAt
    }
  }
`;

// Helpers — virtual entities (modes, switches, counters, timers) the automation
// engine owns. Same StoredEntityInfo shape as automations; `dataJson` holds the
// serialized VirtualAccessoryDefinition.
//
// The operation name must stay `VirtualAccessories`: Community routes on it (the
// switch in local-graphql.ts), and a rename that misses the resolver falls
// through to `default: return {}` — which renders as "none" rather than as an
// error.
export const VIRTUAL_ACCESSORIES = gql`
  query VirtualAccessories($homeId: String!) {
    virtualAccessories(homeId: $homeId) {
      id
      entityType
      entityId
      parentId
      dataJson
      updatedAt
    }
  }
`;

// Execution History — uses hcExecutionTraces which returns StoredEntityInfo[]
// Each entity's dataJson contains the full ExecutionTrace JSON
export const GET_EXECUTION_HISTORY = gql`
  query GetExecutionHistory($automationId: String!, $limit: Int) {
    hcExecutionTraces(automationId: $automationId, limit: $limit) {
      id
      entityId
      dataJson
      updatedAt
    }
  }
`;

// Automation Versions
export const GET_AUTOMATION_VERSIONS = gql`
  query GetAutomationVersions($automationId: String!) {
    automationVersions(automationId: $automationId) {
      id
      automationId
      version
      dataJson
      savedAt
    }
  }
`;

// Credentials
export const GET_CREDENTIALS = gql`
  query GetCredentials {
    credentials {
      id
      name
      type
      createdAt
      updatedAt
    }
  }
`;

// ---- Push Notifications ----

export const GET_NOTIFICATION_MUTES = gql`
  query GetNotificationMutes {
    notificationMutes {
      id
      deviceFingerprint
      scope
      scopeId
    }
  }
`;

export const GET_HOME_CAMERAS_ENABLED = gql`
  query GetHomeCamerasEnabled($homeId: String!) {
    homeCamerasEnabled(homeId: $homeId)
  }
`;

export const GET_HOME_MQTT_ENABLED = gql`
  query GetHomeMqttEnabled($homeId: String!) {
    homeMqttEnabled(homeId: $homeId)
  }
`;

export const GET_HOME_MQTT_BROKERS = gql`
  query GetHomeMqttBrokers($homeId: String!) {
    homeMqttBrokers(homeId: $homeId)
  }
`;

export const GET_HOME_MQTT_STATUS = gql`
  query GetHomeMqttStatus($homeId: String!) {
    homeMqttStatus(homeId: $homeId)
  }
`;

export const GET_HOME_UPTIME = gql`
  ${HOME_RELIABILITY_FIELDS}
  query GetHomeUptime($homeId: String!, $days: Int) {
    homeUptime(homeId: $homeId, days: $days) {
      reliability { ...HomeReliabilityFields }
      currentStatus
      uptimePercent24h
      uptimePercent7d
      uptimePercent30d
      verifiedRatio7d
      avgLatencyMs
      statusSince
      lastProbe {
        probedAt
        status
        accessoryName
        characteristicType
        value
        reason
      }
      timeline {
        bucketStart
        verified
        connected
        degraded
        offline
        total
      }
      outages {
        startedAt
        endedAt
        durationSeconds
        severity
      }
    }
  }
`;

export const GET_NOTIFICATION_HISTORY = gql`
  query GetNotificationHistory($limit: Int, $offset: Int, $automationId: String) {
    notificationHistory(limit: $limit, offset: $offset, automationId: $automationId) {
      id
      automationId
      homeId
      title
      message
      channelsSent
      channelsFailed
      rateLimited
      createdAt
    }
  }
`;

// Characteristic History (opt-in). Timestamps on the history wire are epoch
// milliseconds (Float) — charts consume them directly, and it keeps the CE
// resolver and the cloud server trivially in agreement.
export const GET_HISTORY_SERIES = gql`
  query GetHistorySeries($homeId: String!) {
    historySeries(homeId: $homeId) {
      accessoryId
      characteristicType
      kind
      unit
      enabled
      minIntervalS
      deadband
      firstTs
      lastTs
      sampleCount
    }
  }
`;

export const GET_HISTORY = gql`
  query GetHistory($homeId: String!, $series: [HistorySeriesRefInput!]!, $fromTs: Float!, $toTs: Float!, $maxPoints: Int) {
    history(homeId: $homeId, series: $series, fromTs: $fromTs, toTs: $toTs, maxPoints: $maxPoints) {
      accessoryId
      characteristicType
      kind
      unit
      resolution
      prevValue
      prevValueText
      points {
        ts
        min
        avg
        max
        last
        count
      }
      states {
        ts
        value
        valueText
      }
      stateBuckets {
        ts
        dominant
        dominantText
        stateMsJson
        transitions
      }
      gaps {
        fromTs
        toTs
      }
    }
  }
`;

/**
 * Analytics over a share link. Same fields as GET_HISTORY_SERIES / GET_HISTORY
 * above — deliberately identical shapes, so the hooks swap the document and
 * nothing further down knows which one answered.
 *
 * There is no public counterpart to ExportHistory, PurgeHistory or
 * SetHistorySeriesConfig, and there should never be: the first dumps a whole
 * home past the share's scope, and the other two are administration. A share
 * hash is not an admin credential.
 */
export const GET_PUBLIC_ENTITY_HISTORY_SERIES = gql`
  query GetPublicEntityHistorySeries($shareHash: String!, $passcode: String) {
    publicEntityHistorySeries(shareHash: $shareHash, passcode: $passcode) {
      accessoryId
      characteristicType
      kind
      unit
      enabled
      minIntervalS
      deadband
      firstTs
      lastTs
      sampleCount
    }
  }
`;

export const GET_PUBLIC_ENTITY_HISTORY = gql`
  query GetPublicEntityHistory($shareHash: String!, $series: [HistorySeriesRefInput!]!, $fromTs: Float!, $toTs: Float!, $passcode: String, $maxPoints: Int) {
    publicEntityHistory(shareHash: $shareHash, series: $series, fromTs: $fromTs, toTs: $toTs, passcode: $passcode, maxPoints: $maxPoints) {
      accessoryId
      characteristicType
      kind
      unit
      resolution
      prevValue
      prevValueText
      points {
        ts
        min
        avg
        max
        last
        count
      }
      states {
        ts
        value
        valueText
      }
      stateBuckets {
        ts
        dominant
        dominantText
        stateMsJson
        transitions
      }
    }
  }
`;

export const GET_HISTORY_STORAGE_STATS = gql`
  query GetHistoryStorageStats($homeId: String!) {
    historyStorageStats(homeId: $homeId) {
      enabled
      rawRetentionDays
      seriesCount
      sampleRows
      rollupRows
      estBytes
      oldestTs
      sharedAnalyticsEnabled
    }
  }
`;

export const EXPORT_HISTORY = gql`
  query ExportHistory($homeId: String!, $accessoryId: String, $characteristicType: String) {
    exportHistory(homeId: $homeId, accessoryId: $accessoryId, characteristicType: $characteristicType)
  }
`;

// Chart navigation only needs the catalogue and the recording gate. Exact
// storage statistics stay in the Settings documents above.
export const GET_ANALYTICS_SERIES = gql`
  query GetHistorySeries($homeId: String!) {
    historySeries(homeId: $homeId) {
      accessoryId characteristicType kind unit enabled minIntervalS deadband
    }
  }
`;

export const GET_PUBLIC_ENTITY_ANALYTICS_SERIES = gql`
  query GetPublicEntityHistorySeries($shareHash: String!, $passcode: String) {
    publicEntityHistorySeries(shareHash: $shareHash, passcode: $passcode) {
      accessoryId characteristicType kind unit enabled minIntervalS deadband
    }
  }
`;

export const GET_ANALYTICS_STATUS = gql`
  query GetHistoryStorageStats($homeId: String!) {
    historyStorageStats(homeId: $homeId) { enabled }
  }
`;

// A home's Apple Home connection: whether its Homecast tiles and virtual
// accessories can be shown in the Apple Home app, and how that is going.
// Read with `errorPolicy: 'ignore'`: a server that does not know the field
// answers nothing, and nothing reads as "not offered" (lib/apple-home).
export const GET_APPLE_HOME = gql`
  query GetAppleHome($homeId: String!) {
    appleHome(homeId: $homeId) {
      available
      state
      hosted
      canManage
      since
      serial
      setupCode
      announcementJson
      events {
        kind
        detail
        at
      }
    }
  }
`;

// A home's tiles: pictures Homecast draws. Stored like virtual accessories,
// as a definition in `dataJson`.
export const TILES = gql`
  query Tiles($homeId: String!) {
    tiles(homeId: $homeId) {
      id
      entityType
      entityId
      parentId
      dataJson
      updatedAt
    }
  }
`;
