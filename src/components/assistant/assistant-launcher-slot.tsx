import { accountEmailEnabled } from "@/modules/auth/account-email-switch";
import { currentAccount } from "@/modules/auth/session";
import { currentVehicle, garageVehicleLabel } from "@/modules/store/garage";
import { AssistantLauncher } from "./assistant-launcher";

/** The server half of the launcher (#1931): who is signed in and the garage vehicle, so the lazy panel needs no fetch of its own. */
export async function AssistantLauncherSlot() {
  const [account, vehicle] = await Promise.all([currentAccount(), currentVehicle()]);
  return <AssistantLauncher signedIn={Boolean(account?.approved)} accountEmail={accountEmailEnabled()} vehicleLabel={vehicle ? garageVehicleLabel(vehicle) : null}/>;
}
