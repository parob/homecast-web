import { useMutation, useQuery } from '@apollo/client/react';
import { Switch } from '@/components/ui/switch';
import { GET_HOME_CAMERAS_ENABLED } from '@/lib/graphql/queries';
import { SET_HOME_CAMERAS_ENABLED } from '@/lib/graphql/mutations';
import type { HomeKitHome } from '@/lib/graphql/types';
import { setCameraHomeEnabled } from '@/lib/camera-snapshot-cache';
import { SettingsRow } from '../kit';

interface HomeCamerasEnabledResponse { homeCamerasEnabled: boolean | null }

interface Props {
  home: HomeKitHome;
  isAdmin: boolean;
  /**
   * `isCloudManagedHome` — cameras are captured by a relay Homecast operates
   * and by no other Mac, and the cloud refuses the toggle for every other
   * home. Those homes still get the row, so the feature is discoverable, but
   * the switch is off and says why.
   */
  cloudManaged: boolean;
}

/** The owner's per-home switch for camera stills and live view. */
export function HomeCamerasSection({ home, isAdmin, cloudManaged }: Props) {
  const { data, refetch } = useQuery<HomeCamerasEnabledResponse>(GET_HOME_CAMERAS_ENABLED, {
    variables: { homeId: home.id },
    fetchPolicy: 'network-only',
    errorPolicy: 'ignore',
    skip: !cloudManaged,
  });
  const [setEnabledMut, { loading: saving }] = useMutation(SET_HOME_CAMERAS_ENABLED);
  const enabled = cloudManaged && data?.homeCamerasEnabled === true;
  const setEnabled = async (next: boolean) => {
    await setEnabledMut({ variables: { homeId: home.id, enabled: next } });
    setCameraHomeEnabled(home.id, next);
    await refetch();
  };

  return (
    <div data-home-section="cameras">
      {/* Only a home on the cloud relay can have cameras. Anywhere else the row
          stays — so the feature can be found — but it says where it works
          instead of showing a switch that can never be turned on. */}
      {cloudManaged ? (
        <SettingsRow
          title="Show cameras"
          description="Stills and live view"
          control={(
            <Switch
              checked={enabled}
              onCheckedChange={(v) => void setEnabled(v)}
              disabled={!isAdmin || saving}
              aria-label="Cameras"
            />
          )}
        />
      ) : (
        <SettingsRow
          title="Show cameras"
          description="Stills and live view"
          info="Cameras come from Homecast Cloud, so they are available for homes on it."
          control={<span className="text-xs text-muted-foreground">Homecast Cloud only</span>}
        />
      )}
    </div>
  );
}
