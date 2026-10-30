// Stand-in for "@/lib/email".
//
// The real module constructs a Gmail SMTP transport from environment
// variables and performs network I/O. Tests only need to assert that the
// right email was triggered, so both senders are spies.
import { createSpy } from "./spies.mjs";

export const send2FACode = createSpy(async () => ({ messageId: "test-2fa" }));

export const sendResetPasswordEmail = createSpy(async () => ({
  messageId: "test-reset",
}));

export const emailSpies = { send2FACode, sendResetPasswordEmail };

export function resetEmailMock() {
  send2FACode.mockReset();
  sendResetPasswordEmail.mockReset();
}

export default emailSpies;
