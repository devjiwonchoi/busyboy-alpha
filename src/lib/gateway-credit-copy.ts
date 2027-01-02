import { SHARED_CREDIT_SETTINGS_HREF, SHARED_CREDIT_SETTINGS_LABEL } from "./shared-credit-copy";

export const SHARED_GATEWAY_UNAVAILABLE_MESSAGE =
  "BusyBoy's shared credit is unavailable right now";
export const USER_GATEWAY_EMPTY_MESSAGE =
  "Your AI Gateway balance is empty. Top up to keep going.";
export const USER_GATEWAY_TOPUP_HREF = "https://vercel.com/dashboard";
export const USER_GATEWAY_TOPUP_LABEL = "Top up AI Gateway";
export const SHARED_GATEWAY_OWNER_NOTICE =
  "BusyBoy's shared Gateway balance is empty.";

export type GatewayCreditRecovery = {
  message: string;
  href: string;
  label: string;
  creditSource: "shared" | "user";
};

export function gatewayCreditRecovery(
  hasOwnKey: boolean,
  isOwner = false,
): GatewayCreditRecovery {
  if (hasOwnKey) {
    return {
      message: USER_GATEWAY_EMPTY_MESSAGE,
      href: USER_GATEWAY_TOPUP_HREF,
      label: USER_GATEWAY_TOPUP_LABEL,
      creditSource: "user",
    };
  }
  if (isOwner) {
    return {
      message: SHARED_GATEWAY_UNAVAILABLE_MESSAGE,
      href: USER_GATEWAY_TOPUP_HREF,
      label: USER_GATEWAY_TOPUP_LABEL,
      creditSource: "shared",
    };
  }
  return {
    message: SHARED_GATEWAY_UNAVAILABLE_MESSAGE,
    href: SHARED_CREDIT_SETTINGS_HREF,
    label: SHARED_CREDIT_SETTINGS_LABEL,
    creditSource: "shared",
  };
}
