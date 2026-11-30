import authService from "../services/authService";
import {
  authErrorMessage,
  clearPendingSignupAsync,
  isAlreadyVerifiedMessage,
  savePendingSignup,
  type PendingSignup,
} from "./pendingSignup";

/**
 * An existing email should return to the code screen, not a dead-end error.
 * A fresh code is sent unless the account is already verified.
 */
export async function resumeUnverifiedSignup(
  draft: PendingSignup
): Promise<"verify" | "signin"> {
  await savePendingSignup(draft);
  try {
    const result = await authService.resendEmailVerification(draft.email);
    const message = authErrorMessage(result);
    if (isAlreadyVerifiedMessage(message)) {
      await clearPendingSignupAsync();
      return "signin";
    }
  } catch {
    // The code screen can resend if the network dropped.
  }
  return "verify";
}
