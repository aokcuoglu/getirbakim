import { accountEmailEnabled } from "@/modules/auth/account-email-switch";
import { currentAccount } from "@/modules/auth/session";
import { assistantEnabled } from "@/modules/search/assistant";
import { currentVehicle, garageVehicleLabel } from "@/modules/store/garage";
import { AssistantLauncher } from "./assistant-launcher";

/** The server half of the launcher (#1931, #1934): who is signed in and, when the assistant is on, the garage vehicle, so the lazy card needs no fetch of its own. */
export async function AssistantLauncherSlot() {
  const ai = assistantEnabled();
  const [account, vehicle] = await Promise.all([currentAccount(), ai ? currentVehicle() : null]);
  return <AssistantLauncher ai={ai} signedIn={Boolean(account?.approved)} accountEmail={accountEmailEnabled()} vehicleLabel={vehicle ? garageVehicleLabel(vehicle) : null}/>;
}
